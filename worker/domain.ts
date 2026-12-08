import { z } from 'zod';

export const categories = [
  'Food & Dining',
  'Groceries',
  'Transportation',
  'Petrol / Diesel',
  'Shopping',
  'Entertainment',
  'Education',
  'Health',
  'Bills & Electricity',
  'Rent',
  'Travel',
  'Mobile Recharge',
  'Subscriptions',
  'Personal Care',
  'Others',
] as const;
export const payments = [
  'Cash',
  'UPI',
  'Google Pay',
  'PhonePe',
  'Paytm',
  'Debit Card',
  'Credit Card',
  'Bank Transfer',
] as const;
export const sources = ['Salary', 'Internship', 'Freelancing', 'Business', 'Other income'] as const;
export type Row = Record<string, any>;
export function cents(value: string | number): bigint {
  const text = String(value);
  if (!/^-?\d+(\.\d{1,2})?$/.test(text)) throw new Error('Invalid money value');
  const [whole, fraction = ''] = text.replace('-', '').split('.');
  return (
    (BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'))) * (text.startsWith('-') ? -1n : 1n)
  );
}
export function decimal(n: bigint): string {
  const a = n < 0n ? -n : n;
  return `${n < 0n ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
}
export const total = (rows: Row[]) => rows.reduce((n, r) => n + cents(r.amount), 0n);
export function rounded(n: bigint, d: bigint): bigint {
  if (!d) return 0n;
  const sign = n < 0n ? -1n : 1n,
    a = n < 0n ? -n : n,
    q = a / d,
    r = a % d;
  return (q + (r * 2n > d || (r * 2n === d && q % 2n === 1n) ? 1n : 0n)) * sign;
}
export const dateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/)
  .refine((s) => {
    const d = new Date(s + 'T00:00:00Z');
    return (
      Number.isFinite(d.getTime()) &&
      d.toISOString().slice(0, 10) === s &&
      s >= '1900-01-01' &&
      s <= '9998-12-31'
    );
  }, 'Invalid calendar date');
export const moneySchema = z
  .union([z.string(), z.number()])
  .transform(String)
  .refine(
    (s) => /^\d{1,12}(\.\d{1,2})?$/.test(s) && cents(s) > 0n && cents(s) <= 99999999999999n,
    'Amount must be positive with at most two decimal places',
  )
  .transform((s) => decimal(cents(s)));
const title = z.string().trim().min(1).max(150),
  notes = z.string().trim().max(2000).default('');
const time = z
  .string()
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,6})?)?$/)
  .default('12:00');
export const expense = z
  .object({
    title,
    amount: moneySchema,
    category: z.enum(categories),
    payment_method: z.enum(payments),
    date: dateSchema,
    time,
    notes,
    receipt_path: z.string().max(300).nullable().default(null),
    split: z
      .object({
        mode: z.enum(['equal', 'custom']),
        people: z
          .array(
            z
              .object({
                name: z.string().trim().min(1).max(80),
                amount: z.string().regex(/^\d{1,12}(\.\d{1,2})?$/),
              })
              .strict(),
          )
          .min(2)
          .max(20),
      })
      .strict()
      .nullable()
      .default(null),
  })
  .strict();
export const income = z
  .object({ title, amount: moneySchema, source: z.enum(sources), date: dateSchema, notes })
  .strict();
export const budget = z
  .object({
    amount: moneySchema,
    period: z.enum(['daily', 'weekly', 'monthly']),
    category: z.enum(['All', ...categories]).default('All'),
  })
  .strict();
export const recurring = z
  .object({
    title,
    amount: moneySchema,
    category: z.enum(categories),
    payment_method: z.enum(payments),
    frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']),
    next_date: dateSchema,
    anchor_day: z.number().int().min(1).max(31),
    active: z.boolean().default(true),
  })
  .strict();
export const settings = z
  .object({
    timezone: z
      .string()
      .max(100)
      .refine((s) => {
        try {
          new Intl.DateTimeFormat('en', { timeZone: s });
          return true;
        } catch {
          return false;
        }
      }, 'Invalid timezone')
      .default('Asia/Kolkata'),
    theme: z.enum(['light', 'dark']).default('light'),
  })
  .strict();
export const profile = z.object({ display_name: z.string().trim().max(100) }).strict();
export const schemas = {
  expenses: expense,
  income,
  budgets: budget,
  recurring_transactions: recurring,
};
export const savedExpense = expense
  .extend({
    id: z.uuid(),
    recurring_id: z.uuid().nullable().default(null),
    occurrence_date: dateSchema.nullable().default(null),
  })
  .refine(
    (r) => Boolean(r.recurring_id) === Boolean(r.occurrence_date),
    'Invalid recurring occurrence',
  );
export const savedIncome = income.extend({ id: z.uuid() });
export const savedRecurring = recurring.extend({ id: z.uuid() });
export const backup = z
  .object({
    version: z.literal(1),
    owner_id: z.uuid(),
    expenses: z.array(savedExpense).max(100000),
    income: z.array(savedIncome).max(100000),
    budgets: z.array(budget).max(1000),
    recurring_transactions: z.array(savedRecurring).max(10000),
    settings,
  })
  .strict();
export function clean(row: Row, schema: z.ZodObject<any>) {
  return Object.fromEntries(
    Object.keys(schema.shape)
      .filter((k) => k in row)
      .map((k) => [k, row[k]]),
  );
}
export function localDate(timezone: string, now = new Date()): string {
  const p = new Intl.DateTimeFormat('en-US', {
    timeZone: timezone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (key: string) => p.find((v) => v.type === key)!.value;
  return `${get('year')}-${get('month')}-${get('day')}`;
}
export function shift(date: string, days: number) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}
export function analyze(expenses: Row[], incomes: Row[], today: string, month: string) {
  const start = dateSchema.parse(month + '-01'),
    next = new Date(start + 'T00:00:00Z');
  next.setUTCMonth(next.getUTCMonth() + 1);
  const end = next.toISOString().slice(0, 10),
    prior = shift(start, -1).slice(0, 7);
  const monthly = expenses.filter((r) => r.date >= start && r.date < end),
    previous = expenses.filter((r) => r.date.startsWith(prior));
  const elapsed =
    today < start
      ? 0
      : today >= end
        ? (Date.parse(end) - Date.parse(start)) / 86400000
        : (Date.parse(today) - Date.parse(start)) / 86400000 + 1;
  const week = shift(today, -((new Date(today + 'T00:00:00Z').getUTCDay() + 6) % 7));
  const cats = new Map<string, bigint>(),
    days = new Map<string, bigint>();
  for (const r of monthly) {
    cats.set(r.category, (cats.get(r.category) || 0n) + cents(r.amount));
    days.set(r.date, (days.get(r.date) || 0n) + cents(r.amount));
  }
  const ranked = [...cats].sort((a, b) => (a[1] > b[1] ? -1 : a[1] < b[1] ? 1 : 0)),
    insights: string[] = [];
  const current = total(monthly),
    before = total(previous),
    earned = total(incomes.filter((r) => r.date >= start && r.date < end));
  if (ranked.length)
    insights.push(
      `${ranked[0][0]} is your largest category this month: INR ${decimal(ranked[0][1])}.`,
    );
  if (before) {
    const delta = Number(rounded((current - before) * 1000n, before)) / 10;
    insights.push(
      `Selected-month spending is ${Math.abs(delta).toFixed(1)}% ${delta >= 0 ? 'higher' : 'lower'} than the previous full month. Partial months are not like-for-like comparisons.`,
    );
  }
  for (const category of ['Transportation', 'Food & Dining']) {
    const b = total(previous.filter((r) => r.category === category));
    if (b && cats.has(category)) {
      const delta = Number(rounded((cats.get(category)! - b) * 1000n, b)) / 10;
      insights.push(
        `${category}: ${delta > 0 ? '+' : ''}${delta.toFixed(1)}% versus the previous full month.`,
      );
    }
  }
  if (days.size) {
    const peak = [...days].sort((a, b) => (a[1] > b[1] ? -1 : 1))[0];
    insights.push(`Your highest-spending day was ${peak[0]}: INR ${decimal(peak[1])}.`);
  }
  const discretionary = ['Shopping', 'Entertainment', 'Subscriptions'].reduce(
    (n, c) => n + (cats.get(c) || 0n),
    0n,
  );
  if (discretionary)
    insights.push(
      `What-if: spending 10% less on shopping, entertainment and subscriptions would retain INR ${decimal(rounded(discretionary, 10n))}, based on this month's records.`,
    );
  return {
    today: decimal(total(expenses.filter((r) => r.date === today))),
    week: decimal(total(expenses.filter((r) => r.date >= week && r.date <= shift(week, 6)))),
    year: decimal(total(expenses.filter((r) => r.date.startsWith(today.slice(0, 4))))),
    overall: decimal(total(expenses)),
    month: decimal(current),
    previous_month: decimal(before),
    income: decimal(earned),
    savings: decimal(earned - current),
    total_savings: decimal(total(incomes) - total(expenses)),
    daily_average: decimal(elapsed ? rounded(current, BigInt(elapsed)) : 0n),
    count: monthly.length,
    highest: monthly.reduce<Row | null>(
      (max, r) => (!max || cents(r.amount) > cents(max.amount) ? r : max),
      null,
    ),
    categories: ranked.map(([name, n]) => ({ name, amount: decimal(n) })),
    daily: Array.from({ length: (Date.parse(end) - Date.parse(start)) / 86400000 }, (_, i) => {
      const date = shift(start, i);
      return { date, amount: decimal(days.get(date) || 0n) };
    }),
    insights,
  };
}
