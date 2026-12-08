import { z } from 'zod';
import {
  analyze,
  backup,
  clean,
  dateSchema,
  localDate,
  profile,
  savedExpense,
  savedIncome,
  savedRecurring,
  schemas,
  settings,
  type Row,
} from './domain.js';
import { report } from './reports.js';
export const PROJECT_URL = 'https://ufoyokwbjiscetyjuozn.supabase.co';
export type Env = { SUPABASE_URL?: string; SUPABASE_PUBLISHABLE_KEY?: string };
class Failure extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
  ) {
    super(message);
  }
}
const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
const bounded = async (request: Request, max: number) => {
  const reader = request.body?.getReader();
  if (!reader) return new Uint8Array();
  let size = 0;
  const parts: Uint8Array[] = [];
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > max) {
      await reader.cancel();
      throw new Failure(413, 'Request is too large.');
    }
    parts.push(value);
  }
  const body = new Uint8Array(size);
  let offset = 0;
  for (const part of parts) {
    body.set(part, offset);
    offset += part.length;
  }
  return body;
};
const readJSON = async (request: Request) => {
  try {
    return JSON.parse(new TextDecoder().decode(await bounded(request, 25 * 1024 * 1024)));
  } catch (e) {
    if (e instanceof Failure) throw e;
    throw new Failure(422, 'Invalid JSON request.');
  }
};
function ownReceipt(path: unknown, uid: string) {
  if (
    path !== null &&
    path !== undefined &&
    (typeof path !== 'string' ||
      !new RegExp('^' + uid + '/[a-zA-Z0-9-]+\\.(jpg|jpeg|png|webp)$').test(path))
  )
    throw new Failure(422, 'Invalid receipt path.');
}
function publicKey(key: string) {
  if (key.startsWith('sb_publishable_')) return true;
  if (!key.startsWith('eyJ')) return false;
  try {
    return (
      JSON.parse(atob(key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))).role === 'anon'
    );
  } catch {
    return false;
  }
}
export class Database {
  constructor(
    public url: string,
    public key: string,
    public token: string,
    public user: string,
    private net: typeof fetch,
  ) {}
  async raw(path: string, options: RequestInit = {}) {
    try {
      // Worker fetch requires the global receiver, not this Database instance.
      const response = await this.net.call(globalThis, this.url + path, {
        ...options,
        redirect: 'manual',
        headers: { apikey: this.key, Authorization: this.token, ...options.headers },
        signal: AbortSignal.timeout(30000),
      });
      if (response.status >= 300 && response.status < 400)
        throw new Failure(502, 'Supabase returned an unexpected redirect. Check the project URL.');
      return response;
    } catch (error) {
      if (error instanceof Failure) throw error;
      throw new Failure(503, 'Supabase is temporarily unavailable. Please try again.');
    }
  }
  async rest(
    table: string,
    method = 'GET',
    body?: unknown,
    params: Record<string, string> = {},
    prefer = 'return=representation',
  ) {
    const r = await this.raw('/rest/v1/' + table + '?' + new URLSearchParams(params), {
      method,
      headers: { 'Content-Type': 'application/json', Prefer: prefer },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const text = await r.text();
    const data = text ? JSON.parse(text) : null;
    if (!r.ok) {
      if (['PGRST205', '42P01', 'PGRST202'].includes(data?.code))
        throw new Failure(
          503,
          'Supabase is connected, but the SmartSpend database setup is missing. Run the supplied database migration in your project SQL Editor.',
          'database_setup_required',
        );
      if (r.status === 401) throw new Failure(401, 'Your session expired. Sign in again.');
      if (r.status === 403) throw new Failure(403, 'Access denied by your database policies.');
      if (r.status === 409)
        throw new Failure(409, 'This change conflicts with an existing record.');
      throw new Failure(
        400,
        'The database rejected this change. Check the fields and database setup.',
      );
    }
    // Each record's maximum numeric(14,2) value round-trips to two decimals safely;
    // all aggregate arithmetic below uses BigInt paise.
    if (Array.isArray(data))
      for (const row of data) if (row.amount !== undefined) row.amount = String(row.amount);
    return data;
  }
  async all(table: string, params: Record<string, string> = {}) {
    const rows: Row[] = [];
    let offset = 0;
    while (true) {
      const chunk = await this.rest(table, 'GET', undefined, {
        select: '*',
        user_id: `eq.${this.user}`,
        order: 'id.asc',
        limit: '1000',
        offset: String(offset),
        ...params,
      });
      if (!chunk.length) return rows;
      rows.push(...chunk);
      offset += chunk.length;
    }
  }
}
export async function handleApi(
  request: Request,
  env: Env = {},
  net: typeof fetch = fetch,
): Promise<Response> {
  try {
    const url = new URL(request.url),
      path = url.pathname.replace(/^\/api/, '');
    if (request.method === 'GET' && path === '/health')
      return json({
        status: 'ok',
        backend: 'hosted',
        supabase_url: env.SUPABASE_URL || PROJECT_URL,
      });
    const token = request.headers.get('Authorization') || '';
    if (!/^Bearer \S+$/.test(token)) throw new Failure(401, 'Sign in to continue.');
    const key = env.SUPABASE_PUBLISHABLE_KEY || request.headers.get('X-Supabase-Key') || '';
    if (!publicKey(key))
      throw new Failure(
        422,
        'Connect your Supabase publishable key. Never use a secret or service-role key.',
      );
    const base = (env.SUPABASE_URL || PROJECT_URL).replace(/\/$/, '');
    if (!/^https:\/\/[a-z0-9-]+\.supabase\.co$/.test(base))
      throw new Failure(503, 'Invalid server Supabase configuration.');
    const d = new Database(base, key, token, '', net),
      auth = await d.raw('/auth/v1/user');
    if (!auth.ok) throw new Failure(401, 'Your session has expired. Sign in again.');
    const user = (await auth.json()) as Row;
    d.user = z.uuid().parse(user.id);
    if (request.method === 'GET' && path === '/snapshot') {
      const month = z
        .string()
        .regex(/^\d{4}-(0[1-9]|1[0-2])$/)
        .parse(url.searchParams.get('month'));
      dateSchema.parse(month + '-01');
      const [expenses, income, budgets, rules, prefs, profiles] = await Promise.all([
        d.all('expenses'),
        d.all('income'),
        d.all('budgets'),
        d.all('recurring_transactions'),
        d.rest('user_settings', 'GET', undefined, { user_id: `eq.${d.user}` }),
        d.rest('users', 'GET', undefined, { id: `eq.${d.user}` }),
      ]);
      const preferences = settings.parse(prefs[0] ? clean(prefs[0], settings) : {}),
        today = localDate(preferences.timezone);
      return json({
        expenses,
        income,
        budgets,
        recurring_transactions: rules,
        settings: preferences,
        profile: profiles[0] || { display_name: '' },
        today,
        summary: analyze(expenses, income, today, month),
      });
    }
    if (path === '/expenses/save' && request.method === 'POST') {
      const payload = z
        .object({
          id: z.uuid(),
          editing: z.boolean(),
          expense: schemas.expenses,
          frequency: z.enum(['daily', 'weekly', 'monthly', 'yearly']).nullable(),
        })
        .strict()
        .parse(await readJSON(request));
      ownReceipt(payload.expense.receipt_path, d.user);
      return json(await d.rest('rpc/save_expense', 'POST', { payload }));
    }
    const record = path.match(
      /^\/records\/(expenses|income|budgets|recurring_transactions)(?:\/([^/]+))?$/,
    );
    if (record) {
      const table = record[1] as keyof typeof schemas,
        id = record[2] ? z.uuid().parse(record[2]) : undefined;
      const filter = { id: `eq.${id}`, user_id: `eq.${d.user}` };
      if (request.method === 'POST' && !id) {
        const data = schemas[table].parse(await readJSON(request));
        ownReceipt((data as Row).receipt_path, d.user);
        return json(await d.rest(table, 'POST', { ...data, user_id: d.user }), 201);
      }
      if (request.method === 'PUT' && id) {
        const data = schemas[table].parse(await readJSON(request));
        ownReceipt((data as Row).receipt_path, d.user);
        const rows = await d.rest(table, 'PATCH', data, filter);
        if (!rows.length) throw new Failure(404, 'Record not found.');
        return json(rows);
      }
      if (request.method === 'DELETE' && id) {
        const rows = await d.rest(table, 'DELETE', undefined, filter);
        if (!rows.length) throw new Failure(404, 'Record not found.');
        return json({ deleted: true });
      }
    }
    const due = path.match(/^\/recurring\/([^/]+)\/pay$/);
    if (due && request.method === 'POST') {
      const id = z.uuid().parse(due[1]),
        data = z
          .object({ expected_date: dateSchema })
          .strict()
          .parse(await readJSON(request));
      return json(await d.rest('rpc/pay_recurring', 'POST', { rule_id: id, ...data }));
    }
    if (path === '/settings' && request.method === 'PUT')
      return json(
        await d.rest(
          'user_settings',
          'POST',
          { ...settings.parse(await readJSON(request)), user_id: d.user },
          {},
          'resolution=merge-duplicates,return=representation',
        ),
      );
    if (path === '/profile' && request.method === 'PUT')
      return json(
        await d.rest(
          'users',
          'POST',
          { ...profile.parse(await readJSON(request)), id: d.user },
          {},
          'resolution=merge-duplicates,return=representation',
        ),
      );
    if (path === '/receipts' && request.method === 'POST') {
      const bytes = await bounded(request, 6 * 1024 * 1024),
        form = await new Request(request.url, {
          method: 'POST',
          headers: request.headers,
          body: bytes,
        }).formData(),
        file = form.get('file');
      if (!file || typeof file === 'string') throw new Failure(422, 'Choose a receipt image.');
      if (file.size > 5242880) throw new Failure(413, 'Receipt images must be smaller than 5 MB.');
      const data = new Uint8Array(await file.arrayBuffer()),
        head = Array.from(data.slice(0, 12));
      const valid =
        file.type === 'image/jpeg'
          ? head[0] === 255 && head[1] === 216 && head[2] === 255
          : file.type === 'image/png'
            ? [137, 80, 78, 71, 13, 10, 26, 10].every((v, i) => head[i] === v)
            : file.type === 'image/webp'
              ? new TextDecoder().decode(data.slice(0, 4)) === 'RIFF' &&
                new TextDecoder().decode(data.slice(8, 12)) === 'WEBP'
              : false;
      if (!valid) throw new Failure(422, 'Upload a JPEG, PNG or WebP image.');
      const ext = file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp',
        path = `${d.user}/${crypto.randomUUID()}.${ext}`;
      const r = await d.raw('/storage/v1/object/receipts/' + path, {
        method: 'POST',
        headers: { 'Content-Type': file.type },
        body: data,
      });
      if (!r.ok)
        throw new Failure(400, 'Receipt upload failed. Check your private receipts bucket.');
      return json({ path });
    }
    if (path === '/receipts' && request.method === 'GET') {
      const path = url.searchParams.get('path');
      if (!path) throw new Failure(422, 'Receipt path is required.');
      ownReceipt(path, d.user);
      const r = await d.raw('/storage/v1/object/authenticated/receipts/' + path);
      if (!r.ok) throw new Failure(404, 'Receipt not found.');
      return new Response(r.body, {
        headers: {
          'Content-Type': r.headers.get('Content-Type') || 'application/octet-stream',
          'Cache-Control': 'no-store',
          'X-Content-Type-Options': 'nosniff',
        },
      });
    }
    const format = path.match(/^\/reports\/(csv|xlsx|pdf)$/)?.[1];
    if (format && request.method === 'GET') {
      const start = dateSchema.parse(url.searchParams.get('start')),
        end = dateSchema.parse(url.searchParams.get('end'));
      if (end < start) throw new Failure(422, 'End date must follow start date.');
      const category = url.searchParams.get('category'),
        rows = await d.all('expenses', {
          and: `(date.gte.${start},date.lte.${end})`,
          order: 'date.desc,id.asc',
          ...(category
            ? { category: `eq.${z.enum([...categoriesForReport]).parse(category)}` }
            : {}),
        });
      return report(rows, format, `${start} to ${end}`);
    }
    if (path === '/backup' && request.method === 'GET') {
      const [expenses, income, rules, budgets, prefs] = await Promise.all([
        d.all('expenses'),
        d.all('income'),
        d.all('recurring_transactions'),
        d.all('budgets'),
        d.rest('user_settings', 'GET', undefined, { user_id: `eq.${d.user}` }),
      ]);
      return json(
        backup.parse({
          version: 1,
          owner_id: d.user,
          expenses: expenses.map((r) => ({
            ...clean(r, schemas.expenses),
            id: r.id,
            recurring_id: r.recurring_id,
            occurrence_date: r.occurrence_date,
          })),
          income: income.map((r) => clean(r, savedIncome)),
          recurring_transactions: rules.map((r) => clean(r, savedRecurring)),
          budgets: budgets.map((r) => clean(r, schemas.budgets)),
          settings: prefs[0] ? clean(prefs[0], settings) : {},
        }),
      );
    }
    if (path === '/restore' && request.method === 'POST') {
      const payload = backup.parse(await readJSON(request));
      if (payload.owner_id !== d.user)
        throw new Failure(403, 'Restore a backup belonging to this account.');
      for (const row of payload.expenses) ownReceipt(row.receipt_path, d.user);
      await d.rest('rpc/restore_backup', 'POST', { payload });
      return json({ restored: true });
    }
    throw new Failure(404, 'API route not found.');
  } catch (e) {
    if (e instanceof Failure)
      return json({ detail: e.message, ...(e.code ? { code: e.code } : {}) }, e.status);
    if (e instanceof z.ZodError)
      return json(
        { detail: e.issues.map((i) => `${i.path.join('.') || 'Record'}: ${i.message}`).join('; ') },
        422,
      );
    return json({ detail: 'Unable to complete this request. Please retry.' }, 500);
  }
}
import { categories as categoriesForReport } from './domain.js';
