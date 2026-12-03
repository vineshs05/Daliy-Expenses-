-- Run once in the Supabase SQL editor, or with supabase db push.
begin;
create table public.users (
 id uuid primary key references auth.users(id) on delete cascade,
 display_name text not null default '' check(length(display_name)<=100), created_at timestamptz not null default now()
);
create table public.categories (name text primary key);
insert into public.categories values ('Food & Dining'),('Groceries'),('Transportation'),('Petrol / Diesel'),('Shopping'),('Entertainment'),('Education'),('Health'),('Bills & Electricity'),('Rent'),('Travel'),('Mobile Recharge'),('Subscriptions'),('Personal Care'),('Others');
create table public.payment_methods (name text primary key);
insert into public.payment_methods values ('Cash'),('UPI'),('Google Pay'),('PhonePe'),('Paytm'),('Debit Card'),('Credit Card'),('Bank Transfer');
create table public.user_settings (
 user_id uuid primary key references auth.users on delete cascade default auth.uid(),
 timezone text not null default 'Asia/Kolkata', theme text not null default 'light' check(theme in ('light','dark'))
);
create function public.valid_timezone(value text) returns boolean language sql stable set search_path='' as $$
 select exists(select 1 from pg_catalog.pg_timezone_names where name=value)
$$;
alter table public.user_settings add constraint valid_user_timezone check(public.valid_timezone(timezone));
create table public.recurring_transactions (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users on delete cascade,
 title text not null check(length(trim(title)) between 1 and 150), amount numeric(14,2) not null check(amount>0 and amount<=999999999999.99),
 category text not null references public.categories, payment_method text not null references public.payment_methods,
 frequency text not null check(frequency in ('daily','weekly','monthly')), next_date date not null,
 anchor_day integer not null check(anchor_day between 1 and 31), active boolean not null default true,
 created_at timestamptz not null default now(), unique(id,user_id)
);
create table public.expenses (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users on delete cascade,
 title text not null check(length(trim(title)) between 1 and 150), amount numeric(14,2) not null check(amount>0 and amount<=999999999999.99),
 category text not null references public.categories, payment_method text not null references public.payment_methods,
 date date not null, time time not null default '12:00', notes text not null default '' check(length(notes)<=2000),
 receipt_path text check(receipt_path is null or split_part(receipt_path,'/',1)=user_id::text),
 recurring_id uuid, occurrence_date date, created_at timestamptz not null default now(),
 foreign key(recurring_id,user_id) references public.recurring_transactions(id,user_id),
 unique(recurring_id,occurrence_date), check((recurring_id is null)=(occurrence_date is null))
);
create table public.income (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users on delete cascade,
 title text not null check(length(trim(title)) between 1 and 150), amount numeric(14,2) not null check(amount>0 and amount<=999999999999.99),
 source text not null check(source in ('Salary','Internship','Freelancing','Business','Other income')),
 date date not null, notes text not null default '' check(length(notes)<=2000), created_at timestamptz not null default now()
);
create table public.budgets (
 id uuid primary key default gen_random_uuid(), user_id uuid not null default auth.uid() references auth.users on delete cascade,
 period text not null check(period in ('daily','weekly','monthly')), category text not null default 'All',
 amount numeric(14,2) not null check(amount>0 and amount<=999999999999.99),
 unique(user_id,period,category), check(category in ('All','Food & Dining','Groceries','Transportation','Petrol / Diesel','Shopping','Entertainment','Education','Health','Bills & Electricity','Rent','Travel','Mobile Recharge','Subscriptions','Personal Care','Others'))
);
create index expenses_user_date on public.expenses(user_id,date desc,time desc);
create index income_user_date on public.income(user_id,date desc);
create index recurring_user_date on public.recurring_transactions(user_id,next_date);

alter table public.users enable row level security;
create policy own_profile on public.users for all to authenticated using(id=(select auth.uid())) with check(id=(select auth.uid()));
do $$ declare t text; begin
 foreach t in array array['expenses','income','budgets','recurring_transactions','user_settings'] loop
 execute format('alter table public.%I enable row level security',t);
 execute format('create policy own_rows on public.%I for all to authenticated using(user_id=(select auth.uid())) with check(user_id=(select auth.uid()))',t);
 end loop;
end $$;
alter table public.categories enable row level security;
alter table public.payment_methods enable row level security;
create policy read_categories on public.categories for select to authenticated using(true);
create policy read_payment_methods on public.payment_methods for select to authenticated using(true);
grant select on public.categories,public.payment_methods to authenticated;
grant select,insert,update,delete on public.users,public.expenses,public.income,public.budgets,public.recurring_transactions,public.user_settings to authenticated;
revoke all on public.users,public.expenses,public.income,public.budgets,public.recurring_transactions,public.user_settings,public.categories,public.payment_methods from anon;

create function public.handle_new_user() returns trigger language plpgsql security definer set search_path='' as $$
begin
 insert into public.users(id,display_name) values(new.id,left(coalesce(new.raw_user_meta_data->>'display_name',''),100));
 insert into public.user_settings(user_id) values(new.id);
 return new;
end $$;
create trigger on_auth_user_created after insert on auth.users for each row execute procedure public.handle_new_user();
insert into public.users(id) select id from auth.users on conflict do nothing;
insert into public.user_settings(user_id) select id from auth.users on conflict do nothing;

-- Invoker security retains RLS. Row locking makes payment recording atomic.
create function public.pay_recurring(rule_id uuid, expected_date date) returns uuid language plpgsql security invoker set search_path=public as $$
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
 next_month:=(date_trunc('month',r.next_date)+interval '1 month')::date;
 r.next_date:=next_month+(least(r.anchor_day,extract(day from next_month+interval '1 month - 1 day')::integer)-1);
 end if;
 update public.recurring_transactions set next_date=r.next_date where id=r.id;
 return result;
end $$;
revoke all on function public.pay_recurring(uuid,date) from public;
grant execute on function public.pay_recurring(uuid,date) to authenticated;

-- Restore is a single transaction; conflict with someone else's UUID fails under RLS.
create function public.restore_backup(payload jsonb) returns void language plpgsql security invoker set search_path=public as $$
declare item jsonb;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 for item in select * from jsonb_array_elements(payload->'recurring_transactions') loop
 insert into public.recurring_transactions(id,user_id,title,amount,category,payment_method,frequency,next_date,anchor_day,active)
 values((item->>'id')::uuid,auth.uid(),item->>'title',(item->>'amount')::numeric,item->>'category',item->>'payment_method',item->>'frequency',(item->>'next_date')::date,(item->>'anchor_day')::integer,(item->>'active')::boolean)
 on conflict(id) do update set title=excluded.title,amount=excluded.amount,category=excluded.category,payment_method=excluded.payment_method,frequency=excluded.frequency,next_date=excluded.next_date,anchor_day=excluded.anchor_day,active=excluded.active;
 end loop;
 for item in select * from jsonb_array_elements(payload->'expenses') loop
 insert into public.expenses(id,user_id,title,amount,category,payment_method,date,time,notes,receipt_path,recurring_id,occurrence_date)
 values((item->>'id')::uuid,auth.uid(),item->>'title',(item->>'amount')::numeric,item->>'category',item->>'payment_method',(item->>'date')::date,(item->>'time')::time,coalesce(item->>'notes',''),item->>'receipt_path',(item->>'recurring_id')::uuid,(item->>'occurrence_date')::date)
 on conflict(id) do update set title=excluded.title,amount=excluded.amount,category=excluded.category,payment_method=excluded.payment_method,date=excluded.date,time=excluded.time,notes=excluded.notes,receipt_path=excluded.receipt_path;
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

insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('receipts','receipts',false,5242880,array['image/jpeg','image/png','image/webp']);
create policy own_receipts on storage.objects for all to authenticated
 using(bucket_id='receipts' and (storage.foldername(name))[1]=(select auth.uid())::text)
 with check(bucket_id='receipts' and (storage.foldername(name))[1]=(select auth.uid())::text);
commit;
