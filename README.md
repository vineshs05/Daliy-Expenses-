# SmartSpend — Smart Daily Expense Tracker

A React/Vite personal finance application with a Python FastAPI backend, Supabase Auth, private receipt storage and PostgreSQL row-level security. Currency is INR. There are no seeded production transactions or fabricated insights.

## Hosted backend

The Sites deployment includes the React frontend and an authenticated Worker API at `/api`. It does not require a server running on your laptop. The original Python FastAPI implementation remains available for independent hosting.

The hosted API verifies the Supabase session, forwards the user's JWT to PostgREST, and retains PostgreSQL row-level security. It handles expense/income/budget CRUD, private receipts, recurring payments, reports and backups. The API never uses a service-role key. Database amounts use `numeric(14,2)`; hosted calculations use integer paise with `BigInt`, and Python uses `Decimal`.

Old browser settings pointing to localhost automatically change to `/api` when opened on the hosted HTTPS site. The Supabase URL and public key are retained. A missing schema produces a database setup message and SQL download link.

## Local preview of the hosted backend

With Node.js 22.12+:

```powershell
npm.cmd ci
npm.cmd run build
npm.cmd run preview:hosted
```

Open `http://127.0.0.1:8787`, configure the Supabase URL and publishable key, and leave Backend address as `/api`. For frontend hot reload, keep this preview running and launch `npm.cmd run dev` in a second terminal; Vite proxies `/api` to port 8787. Rebuild/restart the preview after backend changes.

## 1. Create and configure Supabase

1. Create a project at [Supabase](https://supabase.com/dashboard).
2. In **SQL Editor**, run `supabase/migrations/001_initial.sql` once in a new project. It creates the eight requested tables, indexes, policies, auth signup trigger, private `receipts` bucket and atomic recurring-payment/restore functions. Alternatively use Supabase CLI migrations with `supabase db push`.
   Then run `supabase/migrations/002_expense_details.sql`. For an existing installation, run **only 002** before deploying the updated application. This adds private split metadata, yearly reminders, and the atomic retry-safe expense save function; it does not create duplicate tables or change ownership policies.
3. In **Project Settings → API**, copy your project URL and **publishable key** (or legacy `anon` key). Do not use a `service_role` or `sb_secret_` key.
4. In **Authentication → URL Configuration**, set your Site URL and add the exact frontend origins to the redirect allowlist. For local development use `http://127.0.0.1:5173` and/or `http://localhost:5173`. For the hosted frontend use `https://smartspend-daily-finance.crispcardinal16.chatgpt.site`.
5. Enable email/password auth. Keep email confirmation enabled for production, and configure your SMTP provider for reliable confirmation/reset emails.

The migration includes all fifteen expense categories and eight payment methods as reference data. It does not create any expenses, income, or budgets.

## 2. Optional: run the original Python API

Prerequisites: Python 3.11+ and Node.js 22.12+.

In PowerShell, from this project directory:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `backend/.env` with the same Supabase URL and publishable key:

```dotenv
SUPABASE_URL=https://YOUR_PROJECT.supabase.co
SUPABASE_PUBLISHABLE_KEY=YOUR_PUBLISHABLE_KEY
CORS_ORIGINS=["http://127.0.0.1:5173","http://localhost:5173","https://smartspend-daily-finance.crispcardinal16.chatgpt.site"]
```

Then run, keeping this terminal open:

```powershell
.\.venv\Scripts\python.exe -m uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

On macOS/Linux use `.venv/bin/python` in place of `.venv\Scripts\python.exe`. Run the server from `backend/` so it loads `backend/.env`.

API health: `http://127.0.0.1:8000/health`. Interactive API docs: `http://127.0.0.1:8000/docs`. `configured: true` indicates environment values are present; it is not a database-connectivity test.

## 3. Start and connect the frontend

In a second terminal, from the project root:

```powershell
npm.cmd ci
npm.cmd run dev
```

Open `http://127.0.0.1:5173`. Choose **Set up workspace**, enter the Supabase URL, publishable key, and `http://127.0.0.1:8000`, then create an account. Confirm your email and sign in.

Alternatively copy the root `.env.example` to `.env`, populate the three `VITE_` variables and restart Vite. Browser-saved connection settings take precedence over build-time values. Only public configuration belongs in `VITE_` variables.

Record your income, set a budget, and add your first expense. Every screen reads actual records from the authenticated API. If an API request fails, a visible error is shown; data is not silently replaced by a demo.

## 4. Hosting options

The Sites build outputs a Worker at `dist/server/index.js` with embedded frontend assets. Publish the complete Worker artifact using the Sites workflow. Keep the backend address `/api`.

For independent Python hosting, build the container from `backend/`:

```sh
docker build -t smartspend-api .
docker run --env-file .env -p 8000:8000 smartspend-api
```

Deploy this image on your chosen container host with HTTPS. Set `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, and a JSON `CORS_ORIGINS` list containing the exact frontend origin. Use the platform's secret/environment settings; do not bake `.env` into the image. For hosts that assign a port dynamically, override the command to use their assigned port.

On the hosted frontend, use **Settings → Edit connection** and enter the HTTPS API URL. Hosted HTTPS pages should use an HTTPS API; local HTTP development is intended for the local frontend. The private Sites audience and Supabase sign-in are separate access layers.

For independent frontend hosting, run `npm run build` and deploy `dist/client/` to a static host, with the separate Python API configured. A SPA fallback to `index.html` is appropriate. No server-side rendering is required.

## Features and behavior

- Dashboard totals for today, Monday–Sunday week, selected calendar month, current year and all time; budget balance, net savings and daily average.
- Expense CRUD, optional private receipt upload/download, full details, duplication, title search, category/payment/date/amount filters, sorting and 15-row pagination.
- Monthly comparisons, daily area chart, category donut/bar charts, category drill-down, frequent categories and data-derived insights.
- Overall and category budgets for daily, weekly and monthly periods; status thresholds at 50%, 75%, 90% and exceeded.
- Income CRUD and net savings. Transfers between your own accounts must be excluded from both ledgers; no transfer is auto-classified as income or expense.
- Calendar day totals and drill-down, low/medium/high indicators relative to average spend.
- Daily/weekly/monthly/yearly and category-filtered CSV, Excel and paginated PDF expense reports. Spreadsheet text cells are protected against formula injection.
- Daily/weekly/monthly recurring reminders, pause/resume, and explicit **Mark paid**. Records are created atomically only after confirmation. Repeating the same request cannot record an occurrence twice. A monthly rule anchored on the 31st uses the last day of shorter months and returns to the 31st afterward.
- Quick text entry opens an editable confirmation form; it never saves on its own. The parser is a deterministic convenience for simple English text, not an AI service.
- Light/dark theme, mobile menu, profile, IANA timezone, auth recovery, JSON backup and transactional merge restore.

### Calculation and operational details

- Dates/times represent the user's entered local calendar values, not UTC-shifted timestamps. The profile timezone determines “today”, budget periods and reminder eligibility. Changing timezone does not reinterpret old ledger dates.
- Current-month daily average divides by elapsed calendar days; completed months use every calendar day. Future months use zero elapsed days. Full-month comparisons are labeled because partial months are not like-for-like.
- Income minus expenses is a recorded net balance, not a verified bank balance. Unrecorded opening balances are not invented.
- Recurring reminders are **in-app only**. The app does not send email/push notifications or charge a bank account. On reopening it displays overdue and next-seven-day payments. Each overdue occurrence must be confirmed separately.
- Backup/restore is for the same authenticated account. Restore merges UUID-matched records; it never deletes records missing from the backup. Receipt paths are preserved, but the JSON file does not contain image bytes. Export receipt storage separately through Supabase for disaster recovery.
- Snapshot reads paginate through PostgREST to avoid its default 1,000-row truncation, then compute an account-wide snapshot. The UI paginates history locally. For very large multi-year datasets, move aggregation and transaction filtering to indexed server-side queries/RPCs before scaling beyond personal use.
- Receipt replacement retains the old stored file. This avoids accidentally deleting a referenced image; use a deliberate orphan-file cleanup process if storage volume warrants it.
- PDF reports use standard PDF fonts. Latin text is supported; full shaping for every Indian script would require bundling an appropriate Unicode font and shaping support.

## Verification

```powershell
npm.cmd run build
npm.cmd test
cd backend
.\.venv\Scripts\python.exe -m pytest -q
```

The TypeScript tests exercise hosted API authentication, expense CRUD, owner validation, missing-schema errors, receipts, backups, reports, money arithmetic, dates and quick entry. The database tests run the exact migration against PGlite PostgreSQL with test-only Supabase auth/storage scaffolding. They check signup provisioning, two-user RLS, forged ownership, receipt isolation, recurring idempotency, month-end anchoring and all-or-nothing restore. Python tests cover decimal calculations, validation, unauthenticated requests, API CRUD with an isolated database double, and generated CSV/XLSX/PDF files.

Before using a new live Supabase deployment, verify: sign up/confirm/sign in; add/edit/delete/duplicate an expense; upload/download a receipt; save income and budgets; export each format; backup and restore; mark a due reminder paid twice and confirm one ledger entry; then sign in as a second account and verify isolation. Those cloud-dependent checks require your own configured project.

## Source layout

```text
frontend/src/App.tsx         Navigation, dashboard and connected views
frontend/src/forms.tsx       Entry/auth/connection forms, reports and settings
frontend/src/components.tsx  Shared accessible UI components
frontend/src/lib.ts          Exact money utilities, dates and quick parser
frontend/src/styles.css      Responsive visual system and themes
worker/api.ts               Hosted authenticated API routes
worker/domain.ts            Validation and exact financial calculations
worker/reports.ts           Hosted CSV, Excel and PDF export
scripts/build-worker.mjs     Embeds client assets and bundles the Worker
backend/app/main.py         Optional Python API routes
backend/app/models.py       Validated request and backup schemas
backend/app/db.py           User-scoped Supabase REST access
backend/app/analytics.py    Exact financial calculations and insights
backend/app/reports.py      CSV, Excel and PDF export
supabase/migrations/        Schema, RLS, storage and atomic functions
tests/                     Client and PostgreSQL integration tests
backend/tests/             API, finance and export tests
```

Security references: [Supabase API keys](https://supabase.com/docs/guides/getting-started/api-keys), [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security), [private storage policies](https://supabase.com/docs/guides/storage/security/access-control), and [FastAPI CORS](https://fastapi.tiangolo.com/tutorial/cors/).

## Expense modal upgrade

The expense form uses the existing authenticated API and private `receipts` bucket. Uploads go directly to Supabase Storage under the signed-in user's UUID, avoiding Vercel's request-body limit. JPEG, PNG and WebP receipts are limited to 5 MB and checked for file signatures.

Split shares are private metadata on the original expense; the full bill counts toward spending. Equal shares distribute remaining paise from the first person onward. Recurrence saves today's entry and creates the next reminder. Future entries are recorded through the existing confirmation flow, not automatically charged. Editing a past occurrence does not alter its recurring schedule. Backups include split metadata.

Validation: `npm test` covers exact split math, invalid receipts, the authenticated save endpoint, SQL rollback/retries, yearly dates, editing/deletion and cross-account RLS. `npm run build` checks types and production bundles.
