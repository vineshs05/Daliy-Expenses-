import { useState, useEffect, type FormEvent } from 'react';
import dayjs from 'dayjs';
import {
  Check,
  LoaderCircle,
  ShieldCheck,
  FileText,
  CalendarDays,
  Download,
  Sun,
  Moon,
  LogOut,
  Link as LinkIcon,
} from 'lucide-react';
import {
  categories,
  payments,
  sources,
  paise,
  periodStart,
  periodEnd,
  normalizeConfig,
  type RecordRow,
  type Config,
} from './lib';
import { Modal, Field, Select, Panel } from './components';
import type { Editor } from './App';

export function RecordEditor({
  editor,
  today,
  busy,
  close,
  save,
}: {
  editor: Editor;
  today: string;
  busy: boolean;
  close: () => void;
  save: (fields: Record<string, unknown>, file: File | null) => Promise<void>;
}) {
  const r = editor.row,
    table = editor.table;
  const [values, setValues] = useState<Record<string, string>>({
    title: r?.title || '',
    amount: r?.amount || '',
    category: r?.category || (table === 'budgets' ? 'All' : 'Food & Dining'),
    date: r?.date || today,
    time: r?.time?.slice(0, 5) || dayjs().format('HH:mm'),
    payment_method: r?.payment_method || 'UPI',
    notes: r?.notes || '',
    source: r?.source || 'Salary',
    period: r?.period || 'monthly',
    frequency: r?.frequency || 'monthly',
    next_date: r?.next_date || today,
  });
  const [file, setFile] = useState<File | null>(null),
    [error, setError] = useState('');
  const change = (key: string, value: string) => setValues((v) => ({ ...v, [key]: value }));
  const input = (key: string, type = 'text', required = true) => (
    <input
      type={type}
      value={values[key]}
      onChange={(e) => change(key, e.target.value)}
      required={required}
      {...(type === 'number' ? { min: '0.01', max: '999999999999.99', step: '0.01' } : {})}
      maxLength={key === 'title' ? 150 : undefined}
    />
  );
  const select = (key: string, options: string[]) => (
    <Select label={key} value={values[key]} onChange={(v) => change(key, v)} options={options} />
  );
  async function submit(e: FormEvent) {
    e.preventDefault();
    setError('');
    try {
      paise(values.amount);
      let fields: Record<string, unknown>;
      if (table === 'budgets')
        fields = { amount: values.amount, period: values.period, category: values.category };
      else if (table === 'income')
        fields = {
          title: values.title,
          amount: values.amount,
          date: values.date,
          source: values.source,
          notes: values.notes,
        };
      else if (table === 'recurring_transactions')
        fields = {
          title: values.title,
          amount: values.amount,
          category: values.category,
          payment_method: values.payment_method,
          frequency: values.frequency,
          next_date: values.next_date,
          anchor_day:
            r?.next_date === values.next_date
              ? r.anchor_day || dayjs(values.next_date).date()
              : dayjs(values.next_date).date(),
          active: r?.active ?? true,
        };
      else
        fields = {
          title: values.title,
          amount: values.amount,
          category: values.category,
          payment_method: values.payment_method,
          date: values.date,
          time: values.time,
          notes: values.notes,
          receipt_path: r?.receipt_path || null,
        };
      await save(fields, file);
    } catch (e) {
      setError((e as Error).message);
    }
  }
  return (
    <Modal
      title={
        (editor.editing ? 'Edit ' : 'Add ') +
        {
          expenses: 'expense',
          income: 'income',
          budgets: 'budget',
          recurring_transactions: 'recurring payment',
        }[table]
      }
      close={() => !busy && close()}
    >
      <form onSubmit={submit}>
        <p className="muted form-intro">
          {table === 'expenses'
            ? 'Capture the details. Keep the bigger picture clear.'
            : table === 'income'
              ? 'Record new income. Exclude transfers between your accounts.'
              : table === 'budgets'
                ? 'A recurring limit for each calendar period.'
                : 'A reminder to record a payment after you have paid it.'}
        </p>
        <div className="form-grid">
          <Field label="Amount (₹)" wide>
            {input('amount', 'number')}
          </Field>
          {table !== 'budgets' && (
            <Field label="Title" wide>
              {input('title')}
            </Field>
          )}
          {table === 'income' ? (
            <Field label="Income source">{select('source', sources)}</Field>
          ) : (
            <Field label="Category">
              {select('category', table === 'budgets' ? ['All', ...categories] : categories)}
            </Field>
          )}
          {table === 'budgets' ? (
            <Field label="Budget period">{select('period', ['daily', 'weekly', 'monthly'])}</Field>
          ) : table === 'recurring_transactions' ? (
            <>
              <Field label="Frequency">{select('frequency', ['daily', 'weekly', 'monthly', 'yearly'])}</Field>
              <Field label="Next due date">{input('next_date', 'date')}</Field>
              <Field label="Payment method">{select('payment_method', payments)}</Field>
            </>
          ) : (
            <>
              <Field label="Date">{input('date', 'date')}</Field>
              {table === 'expenses' && (
                <>
                  <Field label="Time">{input('time', 'time')}</Field>
                  <Field label="Payment method">{select('payment_method', payments)}</Field>
                </>
              )}
              <Field label="Notes (optional)" wide>
                <textarea
                  value={values.notes}
                  onChange={(e) => change('notes', e.target.value)}
                  maxLength={2000}
                  rows={3}
                />
              </Field>
              {table === 'expenses' && (
                <Field label="Receipt (JPEG, PNG or WebP · up to 5 MB)" wide>
                  <input
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f && f.size > 5 * 1024 * 1024) {
                        setError('Receipt must be smaller than 5 MB.');
                        e.target.value = '';
                        setFile(null);
                      } else {
                        setError('');
                        setFile(f || null);
                      }
                    }}
                  />
                  {r?.receipt_path && (
                    <small>Existing receipt is kept unless you upload a replacement.</small>
                  )}
                </Field>
              )}
            </>
          )}
        </div>
        {error && (
          <p className="form-error" role="alert">
            {error}
          </p>
        )}
        <div className="modal-actions">
          <button type="button" className="button" disabled={busy} onClick={close}>
            Cancel
          </button>
          <button className="button primary" disabled={busy}>
            {busy ? <LoaderCircle size={17} className="spin" /> : <Check size={17} />}Confirm & save
          </button>
        </div>
      </form>
    </Modal>
  );
}

export function ConnectModal({
  config,
  close,
  save,
}: {
  config: Config;
  close: () => void;
  save: (c: Config) => void;
}) {
  const [c, setC] = useState(config),
    [error, setError] = useState('');
  return (
    <Modal title="Connect your workspace" close={close}>
      <p className="muted form-intro">
        Connect your Supabase project and publishable key. The hosted backend is included at /api;
        you do not need to run a server on your computer. Connection settings are saved in this
        browser.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          try {
            for (const url of [c.url, ...(c.api === '/api' ? [] : [c.api])]) {
              const u = new URL(url);
              if (
                u.protocol !== 'https:' &&
                !(u.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(u.hostname))
              )
                throw new Error('Use HTTPS, or HTTP on localhost for development.');
            }
            if (c.key.startsWith('sb_secret_'))
              throw new Error('Use a publishable key, never a secret key.');
            if (c.key.startsWith('eyJ')) {
              try {
                const claims = JSON.parse(
                  atob(c.key.split('.')[1].replace(/-/g, '+').replace(/_/g, '/')),
                );
                if (claims.role === 'service_role') throw new Error('secret');
              } catch {
                throw new Error('Use a valid anon or publishable key, never a service-role key.');
              }
            }
            save(normalizeConfig(c, window.location.origin));
          } catch (e) {
            setError((e as Error).message);
          }
        }}
      >
        <div className="form-grid">
          <Field label="Supabase project URL" wide>
            <input
              type="url"
              required
              placeholder="https://your-project.supabase.co"
              value={c.url}
              onChange={(e) => setC({ ...c, url: e.target.value.trim() })}
            />
          </Field>
          <Field label="Supabase publishable / anon key" wide>
            <input
              required
              placeholder="sb_publishable_…"
              value={c.key}
              onChange={(e) => setC({ ...c, key: e.target.value.trim() })}
            />
          </Field>
          <Field label="Backend address" wide>
            <input
              type="text"
              required
              placeholder="/api"
              value={c.api}
              onChange={(e) => setC({ ...c, api: e.target.value.trim() })}
            />
            <small>Keep /api to use the included online backend.</small>
          </Field>
        </div>
        <div className="info-note">
          <ShieldCheck size={20} />
          <span>
            Only use the public publishable key. Your service-role key does not belong in a browser.
          </span>
        </div>
        {error && <p className="form-error">{error}</p>}
        <div className="modal-actions">
          <button className="button primary">Save connection</button>
        </div>
      </form>
    </Modal>
  );
}

export function AuthModal({
  recovery = false,
  close,
  authenticate,
  signInWithGoogle,
}: {
  close: () => void;
  recovery?: boolean;
  signInWithGoogle?: () => Promise<void>;
  authenticate: (email: string, password: string, mode: string) => Promise<string>;
}) {
  const [mode, setMode] = useState(recovery ? 'new-password' : 'signin'),
    [email, setEmail] = useState(''),
    [password, setPassword] = useState(''),
    [confirmation, setConfirmation] = useState(''),
    [busy, setBusy] = useState(false),
    [message, setMessage] = useState('');
  useEffect(() => {
    if (recovery) {
      setMode('new-password');
      setPassword('');
      setConfirmation('');
      setMessage('Recovery link verified. Choose and confirm your new SmartSpend password below.');
    }
  }, [recovery]);
  return (
    <Modal
      title={
        mode === 'signup'
          ? 'Create your account'
          : mode === 'reset'
            ? 'Reset your password'
            : mode === 'new-password'
              ? 'Choose a new password'
              : 'Welcome to SmartSpend'
      }
      close={close}
    >
      {(mode === 'signin' || mode === 'signup') && signInWithGoogle && (
        <div className="google-auth">
          <p>Use your Google account or sign in with email.</p>
          <button type="button" className="google-signin" disabled={busy} onClick={async () => {
            setBusy(true);
            setMessage('');
            try { await signInWithGoogle(); }
            catch (error) { setMessage((error as Error).message); }
            finally { setBusy(false); }
          }}>
            <svg width="20" height="20" viewBox="0 0 24 24" aria-hidden="true">
              <path fill="#4285F4" d="M21.6 12.23c0-.71-.06-1.39-.18-2.05H12v3.88h5.38a4.6 4.6 0 0 1-1.99 3.02v2.51h3.23c1.89-1.74 2.98-4.3 2.98-7.36Z"/>
              <path fill="#34A853" d="M12 22c2.7 0 4.96-.9 6.62-2.41l-3.23-2.51c-.9.6-2.05.97-3.39.97-2.6 0-4.81-1.76-5.6-4.12H3.06v2.59A10 10 0 0 0 12 22Z"/>
              <path fill="#FBBC05" d="M6.4 13.93a6 6 0 0 1 0-3.86V7.48H3.06a10 10 0 0 0 0 9.04l3.34-2.59Z"/>
              <path fill="#EA4335" d="M12 5.95c1.47 0 2.79.5 3.83 1.5l2.87-2.87A9.6 9.6 0 0 0 12 2a10 10 0 0 0-8.94 5.48l3.34 2.59A5.99 5.99 0 0 1 12 5.95Z"/>
            </svg>
            Continue with Google
          </button>
          <div className="auth-divider"><span>or use email</span></div>
        </div>
      )}
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          setBusy(true);
          setMessage('');
          try {
            if (mode === 'new-password' && password !== confirmation)
              throw new Error('The passwords do not match.');
            setMessage(await authenticate(email, password, mode));
          } catch (e) {
            setMessage((e as Error).message);
          } finally {
            setBusy(false);
          }
        }}
      >
        <div className="form-grid">
          {mode !== 'new-password' && (
            <Field label="Email address" wide>
              <input
                type="email"
                autoComplete="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </Field>
          )}
          {mode !== 'reset' && (
            <Field label="Password (at least 8 characters)" wide>
              <input
                type="password"
                autoComplete={mode === 'signin' ? 'current-password' : 'new-password'}
                minLength={8}
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
            </Field>
          )}
          {mode === 'new-password' && (
            <Field label="Confirm new password" wide>
              <input
                type="password"
                autoComplete="new-password"
                minLength={8}
                required
                value={confirmation}
                onChange={(e) => setConfirmation(e.target.value)}
              />
            </Field>
          )}
        </div>
        {message && (
          <p role="status" className="info-note">
            {message}
          </p>
        )}
        <div className="modal-actions">
          <button disabled={busy} className="button primary">
            {busy
              ? 'Please wait…'
              : mode === 'signup'
                ? 'Create account'
                : mode === 'reset'
                  ? 'Send reset email'
                  : mode === 'new-password'
                    ? 'Update password'
                    : 'Sign in'}
          </button>
        </div>
        <div className="auth-links">
          {['signin', 'signup', 'reset', 'new-password']
            .filter((m) => m !== mode)
            .map((m) => (
              <button
                key={m}
                type="button"
                className="text-button"
                onClick={() => {
                  setMode(m);
                  setPassword('');
                  setConfirmation('');
                  setMessage('');
                }}
              >
                {
                  {
                    signin: 'Sign in',
                    signup: 'Create account',
                    reset: 'Forgot password?',
                    'new-password': 'I followed a reset link',
                  }[m]
                }
              </button>
            ))}
        </div>
      </form>
    </Modal>
  );
}

export function Reports({
  today,
  busy,
  onExport,
}: {
  today: string;
  busy: boolean;
  onExport: (format: string, start: string, end: string, category: string) => Promise<void>;
}) {
  const [period, setPeriod] = useState('Monthly'),
    [date, setDate] = useState(today),
    [cat, setCat] = useState('');
  const from =
    period === 'Daily'
      ? date
      : period === 'Weekly'
        ? periodStart(date, 'weekly')
        : period === 'Yearly'
          ? dayjs(date).startOf('year').format('YYYY-MM-DD')
          : dayjs(date).startOf('month').format('YYYY-MM-DD');
  const to =
    period === 'Daily'
      ? date
      : period === 'Weekly'
        ? periodEnd(date, 'weekly')
        : period === 'Yearly'
          ? dayjs(date).endOf('year').format('YYYY-MM-DD')
          : dayjs(date).endOf('month').format('YYYY-MM-DD');
  return (
    <>
      <Panel
        title="Create an expense report"
        subtitle="Export the records you need, in the format that works for you"
      >
        <div className="report-controls">
          <Field label="Report period">
            <Select
              label="Report period"
              value={period}
              onChange={setPeriod}
              options={['Daily', 'Weekly', 'Monthly', 'Yearly']}
            />
          </Field>
          <Field label="Date within the period">
            <input
              type="date"
              required
              value={date}
              onChange={(e) => e.target.value && setDate(e.target.value)}
            />
          </Field>
          <Field label="Category">
            <Select value={cat} onChange={setCat} options={categories} all label="Categories" />
          </Field>
        </div>
        <div className="report-range">
          <CalendarDays size={24} />
          <div>
            <strong>
              {dayjs(from).format('DD MMM YYYY')} – {dayjs(to).format('DD MMM YYYY')}
            </strong>
            <p>{cat || 'All categories'} · Actual expense records from your database</p>
          </div>
        </div>
        <div className="export-cards">
          {[
            ['csv', 'CSV', 'A simple table for spreadsheet apps.'],
            ['xlsx', 'Excel', 'Open and organise your records in Excel.'],
            ['pdf', 'PDF', 'Easy to read, print or keep on your phone.'],
          ].map(([format, name, text]) => (
            <div key={format}>
              <span className="export-icon">
                <FileText size={28} />
              </span>
              <h3>{name}</h3>
              <p>{text}</p>
              <button
                className="button"
                disabled={busy}
                onClick={() => void onExport(format, from, to, cat)}
              >
                <Download size={17} />
                Download {name}
              </button>
            </div>
          ))}
        </div>
      </Panel>
      <div className="info-note">
        <ShieldCheck size={20} />
        <span>
          Exports include expense records only. Use Settings → Backup to preserve income, budgets
          and recurring rules too.
        </span>
      </div>
    </>
  );
}

export function SettingsPage({
  config,
  connected,
  name,
  email,
  timezone,
  dark,
  busy,
  onConnect,
  onLogin,
  onLogout,
  onSave,
  onTheme,
  onBackup,
  onRestore,
}: {
  config: Config;
  connected: boolean;
  name: string;
  email: string;
  timezone: string;
  dark: boolean;
  busy: boolean;
  onConnect: () => void;
  onLogin: () => void;
  onLogout: () => void;
  onSave: (name: string, tz: string) => Promise<void>;
  onTheme: () => void;
  onBackup: () => void;
  onRestore: (file: File) => Promise<void>;
}) {
  const [n, setN] = useState(name),
    [tz, setTz] = useState(timezone);
  useEffect(() => {
    setN(name);
    setTz(timezone);
  }, [name, timezone]);
  return (
    <div className="settings-grid">
      <Panel title="Your profile" subtitle="Your name and local time">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void onSave(n, tz).catch(() => {});
          }}
        >
          <div className="form-grid">
            <Field label="Display name" wide>
              <input value={n} maxLength={100} onChange={(e) => setN(e.target.value)} />
            </Field>
            <Field label="Email" wide>
              <input value={email || 'Not signed in'} disabled />
            </Field>
            <Field label="Timezone" wide>
              <input
                required
                value={tz}
                onChange={(e) => setTz(e.target.value)}
                placeholder="Asia/Kolkata"
              />
              <small>
                For India, keep Asia/Kolkata. This setting controls dates and bill reminders.
              </small>
            </Field>
          </div>
          <div className="modal-actions">
            <button className="button primary" disabled={busy}>
              Save preferences
            </button>
          </div>
        </form>
      </Panel>
      <div>
        <Panel title="Appearance">
          <div className="flex-between">
            <div>
              <strong>{dark ? 'Dark mode' : 'Light mode'}</strong>
              <p className="muted">Choose your everyday view.</p>
            </div>
            <button className="button" onClick={onTheme}>
              {dark ? <Sun size={18} /> : <Moon size={18} />}Switch theme
            </button>
          </div>
          <p className="footnote">Save preferences to sync your current theme to your account.</p>
        </Panel>
        <details className="advanced-settings"><summary>Advanced connection settings</summary><Panel title="Connection">
          <dl className="details-grid">
            <div>
              <dt>Supabase</dt>
              <dd>{config.url || 'Not connected'}</dd>
            </div>
            <div>
              <dt>API</dt>
              <dd>{config.api || 'Not configured'}</dd>
            </div>
          </dl>
          <div className="button-row">
            <button className="button" onClick={onConnect}>
              Edit connection
            </button>
            <button className="button" onClick={connected ? onLogout : onLogin}>
              {connected ? <LogOut size={16} /> : <LinkIcon size={16} />}{' '}
              {connected ? 'Sign out' : 'Sign in'}
            </button>
          </div>
        </Panel></details>
      </div>
      <Panel
        title="Backup & restore"
        subtitle="Keep a copy of your financial records"
        className="wide"
      >
        <p className="muted">
          Save a backup file containing your expenses, money received, limits and reminders. Keep it in a safe place. You can restore it to this same account. Receipt photos stay in your online storage and are not inside the backup file.
        </p>
        <div className="button-row">
          <button className="button" disabled={busy} onClick={onBackup}>
            <Download size={17} />
            Download backup
          </button>
          <label className="button file-button">
            Restore backup
            <input
              aria-label="Restore backup file"
              type="file"
              accept="application/json,.json"
              disabled={busy}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) void onRestore(f);
                e.target.value = '';
              }}
            />
          </label>
        </div>
      </Panel>
    </div>
  );
}
