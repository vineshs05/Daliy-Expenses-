import { beforeAll, afterAll, describe, it, expect } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import { readFileSync } from 'node:fs';
const a = '11111111-1111-4111-8111-111111111111',
  b = '22222222-2222-4222-8222-222222222222';
let pg: PGlite;
async function user(id: string) {
  await pg.exec('reset role');
  await pg.query("select set_config('request.jwt.claim.sub',$1,false)", [id]);
  await pg.exec('set role authenticated');
}
beforeAll(async () => {
  pg = new PGlite();
  // Supabase-owned auth/storage objects are emulated; the application migration is unchanged.
  await pg.exec(`create role anon nologin; create role authenticated nologin;
 create schema auth; create schema storage;
 create table auth.users(id uuid primary key, raw_user_meta_data jsonb default '{}');
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
 create table storage.objects(id uuid default gen_random_uuid(),bucket_id text,name text);
 alter table storage.objects enable row level security;
 create function storage.foldername(text) returns text[] language sql immutable as $$select string_to_array($1,'/')$$;
 grant usage on schema public,auth,storage to anon,authenticated;
 grant all on storage.objects to authenticated;`);
  await pg.exec(readFileSync('supabase/migrations/001_initial.sql', 'utf8'));
  await pg.exec(readFileSync('supabase/migrations/002_expense_details.sql', 'utf8'));
  await pg.query('insert into auth.users(id) values($1),($2)', [a, b]);
}, 60000);
afterAll(async () => {
  await pg?.close();
});
describe('PostgreSQL migration, RLS and atomic operations', () => {
  it('creates per-user profiles and settings automatically', async () => {
    await user(a);
    expect((await pg.query('select * from public.users')).rows).toHaveLength(1);
    expect((await pg.query('select * from public.user_settings')).rows).toHaveLength(1);
  });
  it('denies forged ownership and cross-user reads, updates and deletes', async () => {
    await user(a);
    await pg.query(
      "insert into public.expenses(title,amount,category,payment_method,date) values('Lunch',0.10,'Food & Dining','UPI','2026-01-01')",
    );
    await expect(
      pg.query(
        "insert into public.expenses(user_id,title,amount,category,payment_method,date) values($1,'Forged',1,'Others','Cash','2026-01-01')",
        [b],
      ),
    ).rejects.toThrow(/row-level security/);
    await user(b);
    expect((await pg.query('select * from public.expenses')).rows).toHaveLength(0);
    expect((await pg.query('update public.expenses set amount=99 returning id')).rows).toHaveLength(
      0,
    );
    expect((await pg.query('delete from public.expenses returning id')).rows).toHaveLength(0);
  });
  it('protects receipt ownership even through direct SQL', async () => {
    await user(a);
    await pg.query("insert into storage.objects(bucket_id,name) values('receipts',$1)", [
      a + '/receipt.png',
    ]);
    await expect(
      pg.query("insert into storage.objects(bucket_id,name) values('receipts',$1)", [
        b + '/receipt.png',
      ]),
    ).rejects.toThrow(/row-level security/);
    await user(b);
    expect((await pg.query('select * from storage.objects')).rows).toHaveLength(0);
  });
  it('records each recurring occurrence once and preserves a 31st-of-month anchor', async () => {
    await user(a);
    const r = await pg.query<{ id: string }>(
      "insert into public.recurring_transactions(title,amount,category,payment_method,frequency,next_date,anchor_day) values('Rent',5000,'Rent','UPI','monthly','2024-01-31',31) returning id",
    );
    const id = r.rows[0].id;
    const one = await pg.query('select public.pay_recurring($1,$2)', [id, '2024-01-31']);
    const duplicate = await pg.query('select public.pay_recurring($1,$2)', [id, '2024-01-31']);
    expect(one.rows).toEqual(duplicate.rows);
    expect(
      (
        await pg.query<{ next: string }>(
          'select next_date::text as next from public.recurring_transactions where id=$1',
          [id],
        )
      ).rows[0].next,
    ).toBe('2024-02-29');
    await pg.query('select public.pay_recurring($1,$2)', [id, '2024-02-29']);
    expect(
      (
        await pg.query<{ next: string }>(
          'select next_date::text as next from public.recurring_transactions where id=$1',
          [id],
        )
      ).rows[0].next,
    ).toBe('2024-03-31');
    expect(
      (await pg.query('select * from public.expenses where recurring_id=$1', [id])).rows,
    ).toHaveLength(2);
    await user(b);
    await expect(
      pg.query('select public.pay_recurring($1,$2)', [id, '2024-03-31']),
    ).rejects.toThrow(/not found/);
  });
  it('rolls back the whole restore when any record is invalid', async () => {
    await user(a);
    const before = (await pg.query('select * from income')).rows.length;
    const payload = {
      recurring_transactions: [],
      expenses: [],
      budgets: [],
      income: [
        {
          id: '33333333-3333-4333-8333-333333333333',
          title: 'Salary',
          amount: '100.01',
          source: 'Salary',
          date: '2026-01-01',
          notes: '',
        },
        {
          id: '44444444-4444-4444-8444-444444444444',
          title: 'Bad',
          amount: '-1',
          source: 'Salary',
          date: '2026-01-01',
          notes: '',
        },
      ],
    };
    await expect(
      pg.query('select public.restore_backup($1::jsonb)', [JSON.stringify(payload)]),
    ).rejects.toThrow();
    expect((await pg.query('select * from income')).rows).toHaveLength(before);
  });
  it('atomically saves a split and yearly reminder, safely retries, edits and deletes', async () => {
    await user(a);
    const id = '55555555-5555-4555-8555-555555555555';
    const payload = {
      id,
      editing: false,
      frequency: 'yearly',
      expense: {
        title: 'Disposable workflow test',
        amount: '100.00',
        category: 'Others',
        payment_method: 'Cash',
        date: '2024-02-29',
        time: '16:30',
        notes: '',
        receipt_path: null,
        split: {
          mode: 'equal',
          people: [
            { name: 'A', amount: '50.00' },
            { name: 'B', amount: '50.00' },
          ],
        },
      },
    };
    const save = () => pg.query('select public.save_expense($1::jsonb)', [JSON.stringify(payload)]);
    await save();
    await save();
    const rows = await pg.query<any>('select * from expenses where id=$1', [id]);
    expect(rows.rows).toHaveLength(1);
    expect(rows.rows[0].split.people[1].amount).toBe('50.00');
    const rid = rows.rows[0].recurring_id;
    expect(
      (await pg.query<any>('select next_date::text from recurring_transactions where id=$1', [rid]))
        .rows[0].next_date,
    ).toBe('2025-02-28');
    await pg.query('select public.pay_recurring($1,$2)', [rid, '2025-02-28']);
    expect(
      (await pg.query<any>('select next_date::text from recurring_transactions where id=$1', [rid]))
        .rows[0].next_date,
    ).toBe('2026-02-28');
    await user(b);
    payload.editing = true;
    await expect(save()).rejects.toThrow('not found');
    payload.editing = false;
    await expect(save()).rejects.toThrow();
    await user(a);
    payload.editing = true;
    payload.expense.title = 'Updated test';
    await save();
    expect(
      (await pg.query<any>('select title from expenses where id=$1', [id])).rows[0].title,
    ).toBe('Updated test');
    const stored = (await pg.query<any>('select * from expenses where id=$1', [id])).rows[0];
    await pg.query('select public.restore_backup($1::jsonb)', [
      JSON.stringify({ expenses: [stored], recurring_transactions: [], income: [], budgets: [] }),
    ]);
    expect(
      (await pg.query<any>('select split from expenses where id=$1', [id])).rows[0].split,
    ).toEqual(stored.split);
    await pg.query('delete from expenses where recurring_id=$1', [rid]);
    await pg.query('delete from recurring_transactions where id=$1', [rid]);
    expect((await pg.query('select * from expenses where id=$1', [id])).rows).toHaveLength(0);
  });
  it('rolls back the reminder when split validation fails', async () => {
    await user(a);
    const before = (await pg.query('select * from recurring_transactions')).rows.length;
    const payload = {
      id: '66666666-6666-4666-8666-666666666666',
      editing: false,
      frequency: 'monthly',
      expense: {
        title: 'Invalid split',
        amount: '100',
        category: 'Others',
        payment_method: 'Cash',
        date: '2026-01-31',
        time: '12:00',
        split: {
          mode: 'custom',
          people: [
            { name: 'A', amount: '20' },
            { name: 'B', amount: '20' },
          ],
        },
      },
    };
    await expect(
      pg.query('select public.save_expense($1::jsonb)', [JSON.stringify(payload)]),
    ).rejects.toThrow('Shares must equal');
    expect((await pg.query('select * from recurring_transactions')).rows).toHaveLength(before);
    expect((await pg.query('select * from expenses where id=$1', [payload.id])).rows).toHaveLength(
      0,
    );
  });
  it('denies unauthenticated financial access', async () => {
    await pg.exec('reset role; set role anon');
    await expect(pg.query('select * from expenses')).rejects.toThrow(/permission denied/);
  });
});
