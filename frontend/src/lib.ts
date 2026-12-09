import dayjs from 'dayjs';
import { createClient } from '@supabase/supabase-js';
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
];
export const payments = [
  'Cash',
  'UPI',
  'Google Pay',
  'PhonePe',
  'Paytm',
  'Debit Card',
  'Credit Card',
  'Bank Transfer',
];
export const sources = ['Salary', 'Internship', 'Freelancing', 'Business', 'Other income'];
export const colors = [
  '#8b4dff',
  '#a5d98b',
  '#f2ad55',
  '#b998ed',
  '#4a9ac6',
  '#e78196',
  '#89a857',
  '#bd8c59',
];
export type RecordRow = {
  id: string;
  title: string;
  amount: string;
  date: string;
  time?: string;
  category?: string;
  payment_method?: string;
  notes?: string;
  receipt_path?: string | null;
  split?: import('./expense-utils').Split | null;
  source?: string;
  period?: string;
  frequency?: string;
  next_date?: string;
  anchor_day?: number;
  active?: boolean;
  recurring_id?: string | null;
  occurrence_date?: string | null;
};
export type Summary = {
  today: string;
  week: string;
  year: string;
  overall: string;
  month: string;
  previous_month: string;
  income: string;
  savings: string;
  total_savings: string;
  daily_average: string;
  count: number;
  highest: RecordRow | null;
  categories: { name: string; amount: string }[];
  daily: { date: string; amount: string }[];
  insights: string[];
};
export type Snapshot = {
  expenses: RecordRow[];
  income: RecordRow[];
  budgets: RecordRow[];
  recurring_transactions: RecordRow[];
  settings: { timezone: string; theme: 'light' | 'dark' };
  profile: { display_name: string };
  today: string;
  summary: Summary;
};
export type Config = { url: string; key: string; api: string };
const env = (import.meta as unknown as { env: Record<string, string> }).env;
export function normalizeConfig(config: Config, origin = ''): Config {
  let url = config.url.trim().replace(/\/+$/, '');
  try {
    url = new URL(url).origin;
  } catch {
    /* Form validation handles invalid URLs. */
  }
  let api = config.api?.trim().replace(/\/+$/, '') || '/api';
  // Upgrade the original broken localhost setting on the hosted website.
  if (
    origin.startsWith('https:') &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?(\/.*)?$/.test(api)
  )
    api = '/api';
  return { ...config, url, api };
}
export function getConfig(): Config {
  try {
    return normalizeConfig(
      JSON.parse(localStorage.getItem('smartspend-config') || 'null') || {
        url: env.VITE_SUPABASE_URL || 'https://ufoyokwbjiscetyjuozn.supabase.co',
        key: env.VITE_SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_QccZU220w4M-h6v62yZM9A_8xaWuMcw',
        api: env.VITE_API_URL || '/api',
      },
      window.location.origin,
    );
  } catch {
    return { url: 'https://ufoyokwbjiscetyjuozn.supabase.co', key: '', api: '/api' };
  }
}
export function authClient(c: Config) {
  return c.url && c.key ? createClient(c.url, c.key) : null;
}
// Exact integer paise. BigInt keeps aggregates exact even for large histories.
export function paise(value: string | number | undefined): bigint {
  const s = String(value || '0');
  if (!/^-?\d+(\.\d{1,2})?$/.test(s)) throw new Error('Invalid monetary value');
  const neg = s.startsWith('-');
  const [whole, fraction = ''] = s.replace('-', '').split('.');
  const v = BigInt(whole) * 100n + BigInt(fraction.padEnd(2, '0'));
  return neg ? -v : v;
}
export function decimal(value: bigint): string {
  const a = value < 0n ? -value : value;
  return `${value < 0n ? '-' : ''}${a / 100n}.${String(a % 100n).padStart(2, '0')}`;
}
export const sum = (rows: RecordRow[]) => rows.reduce((s, r) => s + paise(r.amount), 0n);
export function money(value: string | number | bigint | undefined): string {
  const v = typeof value === 'bigint' ? value : paise(value);
  const a = v < 0n ? -v : v;
  const integer = (a / 100n).toLocaleString('en-IN');
  return `${v < 0n ? '−' : ''}₹${integer}${a % 100n ? '.' + String(a % 100n).padStart(2, '0') : ''}`;
}
export function percent(spent: bigint, budget: bigint): number {
  return budget > 0n ? Number((spent * 10000n + budget / 2n) / budget) / 100 : 0;
}
export function periodStart(today: string, period: string): string {
  const d = dayjs(today);
  return period === 'daily'
    ? today
    : period === 'weekly'
      ? d.subtract((d.day() + 6) % 7, 'day').format('YYYY-MM-DD')
      : d.startOf('month').format('YYYY-MM-DD');
}
export function periodEnd(today: string, period: string): string {
  const start = dayjs(periodStart(today, period));
  return (
    period === 'daily' ? start : period === 'weekly' ? start.add(6, 'day') : start.endOf('month')
  ).format('YYYY-MM-DD');
}
export function quickParse(text: string, today: string) {
  const amount = text.match(/(?:₹|rs\.?\s*)?(\d+(?:\.\d{1,2})?)/i)?.[1];
  if (!amount || paise(amount) <= 0n)
    throw new Error('Include an amount, such as “Spent 150 on lunch using UPI today”.');
  const lower = text.toLowerCase();
  const payment = payments.find((p) => lower.includes(p.toLowerCase())) || 'Cash';
  let category = 'Others';
  if (/lunch|dinner|breakfast|food|coffee/.test(lower)) category = 'Food & Dining';
  else if (/petrol|diesel|fuel/.test(lower)) category = 'Petrol / Diesel';
  else if (/taxi|uber|bus|train/.test(lower)) category = 'Transportation';
  else if (/grocer/.test(lower)) category = 'Groceries';
  const explicit = text.match(/\b\d{4}-\d{2}-\d{2}\b/)?.[0];
  const date =
    explicit ||
    (lower.includes('yesterday') ? dayjs(today).subtract(1, 'day').format('YYYY-MM-DD') : today);
  return {
    amount,
    title:
      text
        .replace(/^(spent|paid)\s*/i, '')
        .replace(/(?:₹|rs\.?\s*)?\d+(?:\.\d{1,2})?\s*(on\s*)?/i, '')
        .replace(/\s*(using|via)\s*.+$/i, '')
        .replace(/\s*(today|yesterday)\.?$/i, '')
        .trim() || 'Expense',
    category,
    payment_method: payment,
    date,
  };
}
export function saveBlob(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
