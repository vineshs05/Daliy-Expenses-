import { describe, it, expect } from 'vitest';
import { Database, handleApi, PROJECT_URL } from '../worker/api';
import { analyze, decimal, cents, localDate } from '../worker/domain';
import { report } from '../worker/reports';
import { normalizeConfig } from '../frontend/src/lib';
import { unzipSync, strFromU8 } from 'fflate';
import { PDFDocument } from 'pdf-lib';
const uid = '11111111-1111-4111-8111-111111111111',
  other = '22222222-2222-4222-8222-222222222222',
  id = '33333333-3333-4333-8333-333333333333';
const key = 'sb_publishable_test_only';
const example = {
  title: 'Test lunch',
  amount: '150.25',
  category: 'Food & Dining',
  payment_method: 'UPI',
  date: '2026-12-02',
  time: '12:00',
  notes: '',
  receipt_path: null,
};
function req(path: string, method = 'GET', body?: unknown, auth = true) {
  return new Request('https://example.test/api' + path, {
    method,
    headers: {
      ...(auth ? { Authorization: 'Bearer test-session', 'X-Supabase-Key': key } : {}),
      'Content-Type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
}
function upstream() {
  const rows: any[] = [];
  const requests: { path: string; method: string; body: any; headers: Headers }[] = [];
  const net = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const u = new URL(String(input)),
      headers = new Headers(init?.headers),
      method = init?.method || 'GET',
      body = typeof init?.body === 'string' ? JSON.parse(init.body) : undefined;
    requests.push({ path: u.pathname + u.search, method, body, headers });
    expect(u.origin).toBe(PROJECT_URL);
    expect(headers.get('Authorization')).toBe('Bearer test-session');
    if (u.pathname === '/auth/v1/user') return Response.json({ id: uid });
    const table = u.pathname.split('/').pop();
    if (table === 'expenses') {
      if (method === 'POST') {
        rows.push({ id, ...body });
        return Response.json([rows.at(-1)], { status: 201 });
      }
      const selected = rows.filter(
        (r) =>
          r.user_id === u.searchParams.get('user_id')?.slice(3) &&
          (!u.searchParams.get('id') || r.id === u.searchParams.get('id')?.slice(3)),
      );
      if (method === 'PATCH') selected.forEach((r) => Object.assign(r, body));
      if (method === 'DELETE') selected.forEach((r) => rows.splice(rows.indexOf(r), 1));
      if (method === 'GET' && Number(u.searchParams.get('offset')) > 0) return Response.json([]);
      return Response.json(selected);
    }
    if (table === 'user_settings')
      return Response.json([{ user_id: uid, timezone: 'Asia/Kolkata', theme: 'light' }]);
    if (table === 'users') return Response.json([{ id: uid, display_name: 'Test' }]);
    if (table === 'pay_recurring') return Response.json(id);
    if (table === 'restore_backup') return Response.json(null);
    return Response.json([]);
  }) as typeof fetch;
  return { net, rows, requests };
}
describe('Hosted API', () => {
  it('authenticates and forwards the atomic expense payload, rejecting foreign receipts', async () => {
    const u = upstream();
    const payload = {
      id,
      editing: false,
      expense: { ...example, split: null },
      frequency: 'yearly',
    };
    const response = await handleApi(req('/expenses/save', 'POST', payload), {}, u.net);
    expect(response.status).toBe(200);
    expect(
      u.requests.find((r) => r.path.startsWith('/rest/v1/rpc/save_expense'))?.body.payload
        .frequency,
    ).toBe('yearly');
    expect((await handleApi(req('/expenses/save', 'POST', payload, false), {}, u.net)).status).toBe(
      401,
    );
    expect(
      (
        await handleApi(
          req('/expenses/save', 'POST', {
            ...payload,
            expense: { ...example, receipt_path: other + '/x.png' },
          }),
          {},
          u.net,
        )
      ).status,
    ).toBe(422);
  });
  it('preserves the Worker fetch receiver for outbound Supabase calls', async () => {
    const workerFetch = async function (
      this: unknown,
      input: RequestInfo | URL,
      init?: RequestInit,
    ) {
      if (this !== globalThis) throw new TypeError('Illegal invocation');
      expect(String(input)).toBe(PROJECT_URL + '/auth/v1/user');
      expect(init?.redirect).toBe('manual');
      expect(new Headers(init?.headers).get('Authorization')).toBe('Bearer test-session');
      return Response.json({ id: uid });
    };
    const db = new Database(
      PROJECT_URL,
      key,
      'Bearer test-session',
      uid,
      workerFetch as typeof fetch,
    );
    const response = await db.raw('/auth/v1/user');
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: uid });
  });
  it('rejects upstream redirects without forwarding credentials to another destination', async () => {
    let calls = 0;
    const db = new Database(PROJECT_URL, key, 'Bearer test-session', uid, (async (_input, init) => {
      calls++;
      expect(init?.redirect).toBe('manual');
      return new Response(null, { status: 302, headers: { Location: 'https://unrelated.test/' } });
    }) as typeof fetch);
    await expect(db.raw('/auth/v1/user')).rejects.toThrow('unexpected redirect');
    expect(calls).toBe(1);
  });
  it('migrates localhost on HTTPS without losing the Supabase key', () => {
    expect(
      normalizeConfig(
        { url: PROJECT_URL + '/rest/v1/', key: 'keep-key', api: 'http://127.0.0.1:8000' },
        'https://example.test',
      ),
    ).toEqual({ url: PROJECT_URL, key: 'keep-key', api: '/api' });
    expect(
      normalizeConfig(
        { url: PROJECT_URL, key, api: 'https://api.example.com' },
        'https://example.test',
      ).api,
    ).toBe('https://api.example.com');
  });
  it('exposes health while denying unauthenticated data requests', async () => {
    const net = async () => {
      throw new Error('Must not call upstream');
    };
    expect((await handleApi(req('/health', 'GET', undefined, false), {}, net as any)).status).toBe(
      200,
    );
    for (const path of [
      '/snapshot?month=2026-12',
      '/backup',
      '/reports/csv?start=2026-12-01&end=2026-12-31',
    ])
      expect((await handleApi(req(path, 'GET', undefined, false), {}, net as any)).status).toBe(
        401,
      );
  });
  it('rejects privileged keys and invalid sessions', async () => {
    const r = req('/snapshot?month=2026-12');
    r.headers.set('X-Supabase-Key', 'sb_secret_do_not_use');
    expect((await handleApi(r, {}, upstream().net)).status).toBe(422);
    expect(
      (
        await handleApi(req('/snapshot?month=2026-12'), {}, async () =>
          Response.json({}, { status: 401 }),
        )
      ).status,
    ).toBe(401);
  });
  it('saves, reloads, edits and deletes an exact expense through authenticated API requests', async () => {
    const db = upstream();
    let r = await handleApi(req('/records/expenses', 'POST', example), {}, db.net);
    expect(r.status).toBe(201);
    expect(db.rows[0]).toMatchObject({ ...example, user_id: uid });
    db.rows.push({ ...example, id: other, user_id: other, amount: '999.99' });
    r = await handleApi(req('/snapshot?month=2026-12'), {}, db.net);
    expect(r.status).toBe(200);
    const snap = await r.json();
    expect(snap.expenses).toHaveLength(1);
    expect(snap.summary.month).toBe('150.25');
    r = await handleApi(
      req('/records/expenses/' + id, 'PUT', { ...example, amount: '0.30' }),
      {},
      db.net,
    );
    expect(r.status).toBe(200);
    expect(db.rows[0].amount).toBe('0.30');
    r = await handleApi(req('/records/expenses/' + id, 'DELETE'), {}, db.net);
    expect(r.status).toBe(200);
    expect(db.rows).toHaveLength(1);
    expect(db.rows[0].user_id).toBe(other);
    expect(
      db.requests
        .filter((r) => r.path.startsWith('/rest/v1/expenses?') && r.method !== 'POST')
        .every((r) => r.path.includes('user_id=eq.')),
    ).toBe(true);
  });
  it('rejects forged owners, invalid money, calendar dates, categories and receipt paths', async () => {
    for (const change of [
      { user_id: other },
      { amount: '1.001' },
      { amount: '-1' },
      { amount: 'NaN' },
      { date: '2026-02-30' },
      { category: 'Forged' },
      { receipt_path: other + '/file.png' },
    ])
      expect(
        (
          await handleApi(
            req('/records/expenses', 'POST', { ...example, ...change }),
            {},
            upstream().net,
          )
        ).status,
      ).toBe(422);
  });
  it('recognizes a missing schema instead of pretending the account is empty', async () => {
    const net = (async (input: RequestInfo | URL) =>
      String(input).endsWith('/auth/v1/user')
        ? Response.json({ id: uid })
        : Response.json({ code: 'PGRST205' }, { status: 404 })) as typeof fetch;
    const r = await handleApi(req('/snapshot?month=2026-12'), {}, net);
    expect(r.status).toBe(503);
    expect((await r.json()).code).toBe('database_setup_required');
  });
  it('uses the atomic recurrence function and scopes backup restore to the verified owner', async () => {
    const db = upstream();
    expect(
      (
        await handleApi(
          req(`/recurring/${id}/pay`, 'POST', { expected_date: '2026-12-02' }),
          {},
          db.net,
        )
      ).status,
    ).toBe(200);
    expect(db.requests.at(-1)?.body).toEqual({ rule_id: id, expected_date: '2026-12-02' });
    const b = {
      version: 1,
      owner_id: other,
      expenses: [],
      income: [],
      budgets: [],
      recurring_transactions: [],
      settings: { timezone: 'Asia/Kolkata', theme: 'light' },
    };
    expect((await handleApi(req('/restore', 'POST', b), {}, db.net)).status).toBe(403);
    b.owner_id = uid;
    expect((await handleApi(req('/restore', 'POST', b), {}, db.net)).status).toBe(200);
  });
  it('exports and restores a valid backup while stripping database-only fields', async () => {
    const db = upstream();
    db.rows.push({ ...example, id, user_id: uid, created_at: '2026-12-02T00:00:00Z' });
    const r = await handleApi(req('/backup'), {}, db.net);
    expect(r.status).toBe(200);
    const b = await r.json();
    expect(b.owner_id).toBe(uid);
    expect(b.expenses[0].user_id).toBeUndefined();
    expect(b.expenses[0].amount).toBe('150.25');
    expect((await handleApi(req('/restore', 'POST', b), {}, db.net)).status).toBe(200);
  });
  it('rejects receipt traversal and disguised files', async () => {
    const db = upstream();
    expect(
      (await handleApi(req('/receipts?path=' + uid + '/../private.png'), {}, db.net)).status,
    ).toBe(422);
    const body = new FormData();
    body.set('file', new Blob(['not an image'], { type: 'image/png' }), 'receipt.png');
    const r = new Request('https://example.test/api/receipts', {
      method: 'POST',
      headers: { Authorization: 'Bearer test-session', 'X-Supabase-Key': key },
      body,
    });
    expect((await handleApi(r, {}, db.net)).status).toBe(422);
  });
  it('preserves exact calculations, leap months and local midnight', () => {
    expect(decimal(cents('0.10') + cents('0.20'))).toBe('0.30');
    expect(localDate('Asia/Kolkata', new Date('2026-12-01T19:00:00Z'))).toBe('2026-12-02');
    const a = analyze(
      [{ ...example, date: '2024-02-01', amount: '29.00' }],
      [],
      '2024-03-01',
      '2024-02',
    );
    expect(a.daily_average).toBe('1.00');
    expect(a.daily).toHaveLength(29);
    expect(analyze([], [], '2026-12-02', '2026-12').insights).toEqual([]);
  });
  it('produces usable CSV, XLSX and multipage PDF exports from actual rows', async () => {
    const row = { ...example, title: '=HYPERLINK("bad")' };
    expect(await (await report([row], 'csv', 'Test')).text()).toContain("'=HYPERLINK");
    const xlsx = new Uint8Array(await (await report([row], 'xlsx', 'Test')).arrayBuffer()),
      files = unzipSync(xlsx);
    expect(strFromU8(files['xl/worksheets/sheet1.xml'])).toContain('<v>150.25</v>');
    expect(strFromU8(files['xl/worksheets/sheet1.xml'])).not.toContain('<f>');
    const pdf = await PDFDocument.load(
      await (await report(Array(100).fill(row), 'pdf', 'Test')).arrayBuffer(),
    );
    expect(pdf.getPageCount()).toBeGreaterThan(1);
  });
});
