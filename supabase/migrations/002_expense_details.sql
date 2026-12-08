-- Additive upgrade; existing records and RLS policies are preserved.
begin;
alter table public.expenses add column if not exists split jsonb;
alter table public.recurring_transactions drop constraint if exists recurring_transactions_frequency_check;
alter table public.recurring_transactions add constraint recurring_transactions_frequency_check check(frequency in ('daily','weekly','monthly','yearly'));
create or replace function public.validate_expense_split() returns trigger language plpgsql security invoker set search_path=public as $$
declare person jsonb; total numeric:=0; value numeric;
begin
 if new.split is null then return new; end if;
 if jsonb_typeof(new.split)<>'object' or coalesce(new.split->>'mode','') not in ('equal','custom') or jsonb_typeof(new.split->'people') is distinct from 'array' then raise exception 'Invalid split'; end if;
 if jsonb_array_length(new.split->'people') not between 2 and 20 then raise exception 'Split needs 2 to 20 people'; end if;
 for person in select * from jsonb_array_elements(new.split->'people') loop
  if length(trim(coalesce(person->>'name',''))) not between 1 and 80 or coalesce(person->>'amount','') !~ '^\d{1,12}(\.\d{1,2})?$' then raise exception 'Invalid share'; end if;
  value:=(person->>'amount')::numeric;
  if new.split->>'mode'='equal' and value not in (floor(new.amount*100/jsonb_array_length(new.split->'people'))/100,ceil(new.amount*100/jsonb_array_length(new.split->'people'))/100) then raise exception 'Invalid equal share'; end if;
  total:=total+value;
 end loop;
 if total<>new.amount then raise exception 'Shares must equal expense amount'; end if;
 return new;
end $$;
drop trigger if exists validate_split on public.expenses;
create trigger validate_split before insert or update on public.expenses for each row execute function public.validate_expense_split();

-- Retry-safe create, with expense and optional reminder in the same transaction.
create or replace function public.save_expense(payload jsonb) returns uuid language plpgsql security invoker set search_path=public as $$
declare e jsonb:=payload->'expense'; eid uuid:=(payload->>'id')::uuid; rid uuid; due date; first_month date; frequency text:=payload->>'frequency'; existing public.expenses;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 perform pg_advisory_xact_lock(hashtextextended(auth.uid()::text||eid::text,0));
 select * into existing from public.expenses where id=eid and user_id=auth.uid() for update;
 if coalesce((payload->>'editing')::boolean,false) then
  if existing.id is null then raise exception 'Expense not found'; end if;
  update public.expenses set title=e->>'title',amount=(e->>'amount')::numeric,category=e->>'category',payment_method=e->>'payment_method',date=(e->>'date')::date,time=(e->>'time')::time,notes=coalesce(e->>'notes',''),receipt_path=e->>'receipt_path',split=nullif(e->'split','null'::jsonb) where id=eid and user_id=auth.uid();
  return eid;
 end if;
 if existing.id is not null then return eid; end if;
 if frequency is not null then
  due:=(e->>'date')::date;
  if frequency='daily' then due:=due+1;
  elsif frequency='weekly' then due:=due+7;
  elsif frequency in ('monthly','yearly') then
   first_month:=(date_trunc('month',due)+case when frequency='yearly' then interval '1 year' else interval '1 month' end)::date;
   due:=first_month+(least(extract(day from due)::int,extract(day from first_month+interval '1 month - 1 day')::int)-1);
  else raise exception 'Invalid frequency'; end if;
  insert into public.recurring_transactions(user_id,title,amount,category,payment_method,frequency,next_date,anchor_day,active)
   values(auth.uid(),e->>'title',(e->>'amount')::numeric,e->>'category',e->>'payment_method',frequency,due,extract(day from (e->>'date')::date)::int,true) returning id into rid;
 end if;
 insert into public.expenses(id,user_id,title,amount,category,payment_method,date,time,notes,receipt_path,split,recurring_id,occurrence_date)
 values(eid,auth.uid(),e->>'title',(e->>'amount')::numeric,e->>'category',e->>'payment_method',(e->>'date')::date,(e->>'time')::time,coalesce(e->>'notes',''),e->>'receipt_path',nullif(e->'split','null'::jsonb),rid,case when rid is not null then (e->>'date')::date end);
 return eid;
end $$;
revoke all on function public.save_expense(jsonb) from public;
grant execute on function public.save_expense(jsonb) to authenticated;

create or replace function public.pay_recurring(rule_id uuid, expected_date date) returns uuid language plpgsql security invoker set search_path=public as $$
declare r public.recurring_transactions; result uuid; next_month date; tz text;
begin
 select * into r from public.recurring_transactions where id=rule_id and user_id=auth.uid() for update;
 if not found then raise exception 'Recurring payment not found'; end if;
 select id into result from public.expenses where recurring_id=rule_id and occurrence_date=expected_date;
 if found then return result; end if;
 select timezone into tz from public.user_settings where user_id=auth.uid();
 if not r.active or r.next_date<>expected_date or expected_date>(now() at time zone coalesce(tz,'Asia/Kolkata'))::date then raise exception 'Payment is not due'; end if;
 insert into public.expenses(user_id,title,amount,category,payment_method,date,recurring_id,occurrence_date)
 values(auth.uid(),r.title,r.amount,r.category,r.payment_method,expected_date,r.id,expected_date) returning id into result;
 if r.frequency='daily' then r.next_date:=r.next_date+1;
 elsif r.frequency='weekly' then r.next_date:=r.next_date+7;
 else
 next_month:=(date_trunc('month',r.next_date)+case when r.frequency='yearly' then interval '1 year' else interval '1 month' end)::date;
 r.next_date:=next_month+(least(r.anchor_day,extract(day from next_month+interval '1 month - 1 day')::integer)-1);
 end if;
 update public.recurring_transactions set next_date=r.next_date where id=r.id;
 return result;
end $$;
revoke all on function public.pay_recurring(uuid,date) from public;
grant execute on function public.pay_recurring(uuid,date) to authenticated;

create or replace function public.restore_backup(payload jsonb) returns void language plpgsql security invoker set search_path=public as $$
declare item jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 for item in select * from jsonb_array_elements(payload->'recurring_transactions') loop
 insert into public.recurring_transactions(id,user_id,title,amount,category,payment_method,frequency,next_date,anchor_day,active)
 values((item->>'id')::uuid,auth.uid(),item->>'title',(item->>'amount')::numeric,item->>'category',item->>'payment_method',item->>'frequency',(item->>'next_date')::date,(item->>'anchor_day')::integer,(item->>'active')::boolean)
 on conflict(id) do update set title=excluded.title,amount=excluded.amount,category=excluded.category,payment_method=excluded.payment_method,frequency=excluded.frequency,next_date=excluded.next_date,anchor_day=excluded.anchor_day,active=excluded.active;
 end loop;
 for item in select * from jsonb_array_elements(payload->'expenses') loop
 insert into public.expenses(id,user_id,title,amount,category,payment_method,date,time,notes,receipt_path,recurring_id,occurrence_date,split)
 values((item->>'id')::uuid,auth.uid(),item->>'title',(item->>'amount')::numeric,item->>'category',item->>'payment_method',(item->>'date')::date,(item->>'time')::time,coalesce(item->>'notes',''),item->>'receipt_path',(item->>'recurring_id')::uuid,(item->>'occurrence_date')::date,nullif(item->'split','null'::jsonb))
 on conflict(id) do update set title=excluded.title,amount=excluded.amount,category=excluded.category,payment_method=excluded.payment_method,date=excluded.date,time=excluded.time,notes=excluded.notes,receipt_path=excluded.receipt_path,split=excluded.split;
 end loop;
 for item in select * from jsonb_array_elements(payload->'income') loop
 insert into public.income(id,user_id,title,amount,source,date,notes)
 values((item->>'id')::uuid,auth.uid(),item->>'title',(item->>'amount')::numeric,item->>'source',(item->>'date')::date,coalesce(item->>'notes',''))
 on conflict(id) do update set title=excluded.title,amount=excluded.amount,source=excluded.source,date=excluded.date,notes=excluded.notes;
 end loop;
 for item in select * from jsonb_array_elements(payload->'budgets') loop
 insert into public.budgets(user_id,period,category,amount) values(auth.uid(),item->>'period',item->>'category',(item->>'amount')::numeric)
 on conflict(user_id,period,category) do update set amount=excluded.amount;
 end loop;
 if payload ? 'settings' then
 insert into public.user_settings(user_id,timezone,theme) values(auth.uid(),payload->'settings'->>'timezone',payload->'settings'->>'theme')
 on conflict(user_id) do update set timezone=excluded.timezone,theme=excluded.theme;
 end if;
end $$;
revoke all on function public.restore_backup(jsonb) from public;
grant execute on function public.restore_backup(jsonb) to authenticated;


commit;
