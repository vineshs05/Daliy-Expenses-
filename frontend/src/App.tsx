import { EverydayHelp, SpendingDetails, pageNames } from './Everyday';
import { ExpenseEditor } from './ExpenseEditor';
import { InstallApp } from './InstallApp';
import { useEffect, useMemo, useState, useCallback, useRef, type FormEvent } from 'react';
import type { Session } from '@supabase/supabase-js';
import dayjs from 'dayjs';
import {
  LayoutDashboard,
  Plus,
  ArrowDownLeft,
  ArrowUpRight,
  Search,
  Wallet,
  TrendingUp,
  CalendarDays,
  ChartNoAxesCombined,
  PieChart as PieIcon,
  SlidersHorizontal,
  FileText,
  Settings,
  Sun,
  Moon,
  LogOut,
  Menu,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  Download,
  Repeat2,
  Pencil,
  Trash2,
  Copy,
  Eye,
  Check,
  ReceiptText,
  IndianRupee,
  Utensils,
  Car,
  ShoppingBag,
  Heart,
  House,
  Lightbulb,
  ShieldCheck,
  LoaderCircle,
  Link as LinkIcon,
  X,
  Bell,
  CheckCircle2,
  ArrowRightLeft,
} from 'lucide-react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  BarChart,
  Bar,
  Legend,
} from 'recharts';
import {
  authClient,
  getConfig,
  categories,
  payments,
  sources,
  colors,
  paise,
  sum,
  money,
  percent,
  periodStart,
  periodEnd,
  quickParse,
  saveBlob,
  decimal,
  type RecordRow,
  type Snapshot,
  type Config,
} from './lib';
import { Modal, Field, Select, Empty, Panel } from './components';
import { RecordEditor, ConnectModal, AuthModal, Reports, SettingsPage } from './forms';

const navigation = [
  ['Dashboard', LayoutDashboard],
  ['Add Expense', Plus],
  ['Transactions', ReceiptText],
  ['Monthly Overview', ChartNoAxesCombined],
  ['Analytics', PieIcon],
  ['Budgets', Wallet],
  ['Income & Savings', TrendingUp],
  ['Calendar', CalendarDays],
  ['Reports', FileText],
  ['Settings', Settings],
] as const;
const pageSub: Record<string, string> = {
  Dashboard: 'See what you spent, received and have left.',
  Transactions: 'Find, check and correct your saved expenses.',
  'Monthly Overview': 'Your spending and money received for the selected month.',
  Analytics: 'See where you spend the most money.',
  Budgets: 'Set a spending limit and keep track of regular bills.',
  'Income & Savings': 'Record wages, salary, farming, shop or other income.',
  Calendar: 'Choose a day to see what you spent.',
  Reports: 'Download your expenses to read, print or keep.',
  Settings: 'Manage your name, account and saved records.',
};
const categoryIcon = (c?: string) =>
  c === 'Food & Dining'
    ? Utensils
    : c === 'Transportation' || c === 'Petrol / Diesel'
      ? Car
      : c === 'Shopping'
        ? ShoppingBag
        : c === 'Health'
          ? Heart
          : c === 'Rent'
            ? House
            : ReceiptText;
export type Editor = {
  table: 'expenses' | 'income' | 'budgets' | 'recurring_transactions';
  row?: Partial<RecordRow>;
  editing?: boolean;
};

export default function App() {
  const [recovery, setRecovery] = useState(
    () => sessionStorage.getItem('smartspend-recovery') === '1',
  );
  const [config, setConfig] = useState<Config>(getConfig);
  const generation = useRef(0);
  const receiptUploads = useRef(new WeakMap<File, string>());
  const supabase = useMemo(() => {
    try {
      return authClient(config);
    } catch {
      return null;
    }
  }, [config]);
  const [session, setSession] = useState<Session | null>(null),
    [data, setData] = useState<Snapshot | null>(null);
  const [page, setPage] = useState('Dashboard'),
    [month, setMonth] = useState(dayjs().format('YYYY-MM'));
  const [loading, setLoading] = useState(false),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(''),
    [toast, setToast] = useState('');
  const [editor, setEditor] = useState<Editor | null>(null),
    [detail, setDetail] = useState<RecordRow | null>(null),
    [connect, setConnect] = useState(false),
    [login, setLogin] = useState(() => sessionStorage.getItem('smartspend-recovery') === '1'),
    [mobile, setMobile] = useState(false);
  const [dark, setDark] = useState(localStorage.getItem('smartspend-theme') === 'dark');
  const [search, setSearch] = useState(''),
    [category, setCategory] = useState(''),
    [payment, setPayment] = useState(''),
    [start, setStart] = useState(''),
    [end, setEnd] = useState(''),
    [min, setMin] = useState(''),
    [max, setMax] = useState(''),
    [pageno, setPageno] = useState(1),
    [sort, setSort] = useState('Newest first');
  const [selectedDay, setSelectedDay] = useState(''),
    [quick, setQuick] = useState('');
  const accountEmail = session?.user.email?.trim() || '';
  const accountInitial = accountEmail ? Array.from(accountEmail)[0].toUpperCase() : '?';
  const today = data?.today || dayjs().format('YYYY-MM-DD');
  const s = data?.summary;
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    localStorage.setItem('smartspend-theme', dark ? 'dark' : 'light');
  }, [dark]);
  useEffect(() => {
    generation.current++;
    setData(null);
    setSession(null);
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data: listener } = supabase.auth.onAuthStateChange((event, s) => {
      generation.current++;
      setSession(s);
      if (!s) setLoading(false);
      if (event === 'PASSWORD_RECOVERY') {
        sessionStorage.setItem('smartspend-recovery', '1');
        setRecovery(true);
        setLogin(true);
      }
      if (event === 'SIGNED_OUT') {
        sessionStorage.removeItem('smartspend-recovery');
        setRecovery(false);
      }
      if (!s) setData(null);
    });
    return () => listener.subscription.unsubscribe();
  }, [supabase]);
  useEffect(() => {
    if (!toast) return;
    const id = setTimeout(() => setToast(''), 5000);
    return () => clearTimeout(id);
  }, [toast]);
  const request = useCallback(
    async (path: string, options: RequestInit = {}, blob = false) => {
      if (!supabase) throw new Error('Connect your Supabase project first.');
      const {
        data: { session: active },
      } = await supabase.auth.getSession();
      if (!active) throw new Error('Sign in to your account first.');
      let res: Response;
      try {
        res = await fetch(config.api.replace(/\/$/, '') + path, {
          ...options,
          headers: {
            ...(options.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
            Authorization: `Bearer ${active.access_token}`,
            ...(config.api === '/api' ? { 'X-Supabase-Key': config.key } : {}),
            ...options.headers,
          },
        });
      } catch {
        throw new Error(
          'Cannot reach the API. Check its URL, server status and allowed origins in Settings.',
        );
      }
      if (!res.ok) {
        const body = await res.json().catch(() => ({ detail: 'Request failed.' }));
        throw new Error(
          typeof body.detail === 'string' ? body.detail : 'Please check the form values.',
        );
      }
      return blob ? res.blob() : res.json();
    },
    [supabase, config.api, config.key],
  );
  const refresh = useCallback(async () => {
    if (!session) return;
    const g = ++generation.current;
    setLoading(true);
    setError('');
    try {
      const result = await request('/snapshot?month=' + month);
      if (g !== generation.current) return;
      setData(result);
      setDark(result.settings.theme === 'dark');
    } catch (e) {
      if (g === generation.current) setError((e as Error).message);
    } finally {
      if (g === generation.current) setLoading(false);
    }
  }, [session, month, request]);
  useEffect(() => {
    void refresh();
  }, [refresh]);
  useEffect(() => setPageno(1), [search, category, payment, start, end, min, max, sort]);
  const [signingOut, setSigningOut] = useState(false);
  async function signOut() {
    if (!supabase || signingOut) return;
    setSigningOut(true);
    setError('');
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });
      if (error) throw error;
      generation.current++;
      setSession(null);
      setData(null);
      setEditor(null);
      setDetail(null);
      setQuick('');
      setSearch('');
      setMobile(false);
      setPage('Dashboard');
      setToast('Signed out. Sign in to switch accounts.');
      setLogin(true);
    } catch (e) {
      setError((e as Error).message || 'Could not sign out. Please try again.');
    } finally {
      setSigningOut(false);
    }
  }
  function requireAccount() {
    if (!supabase) {
      setConnect(true);
      return false;
    }
    if (!session) {
      setLogin(true);
      return false;
    }
    return true;
  }
  function openEditor(ed: Editor) {
    if (requireAccount()) {
      if (ed.table === 'expenses' && !ed.row?.time)
        ed = {
          ...ed,
          row: {
            ...ed.row,
            time: new Intl.DateTimeFormat('en-GB', {
              timeZone: data?.settings.timezone || 'Asia/Kolkata',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            }).format(new Date()),
          },
        };
      setEditor(ed);
    }
  }
  useEffect(() => {
    if (!session || !data) return;
    const url = new URL(window.location.href);
    if (url.searchParams.get('action') !== 'add-expense') return;
    url.searchParams.delete('action');
    window.history.replaceState(null, '', url.pathname + url.search + url.hash);
    openEditor({ table: 'expenses' });
  }, [session, data]);
  function navigate(p: string) {
    setMobile(false);
    if (p === 'Add Expense') {
      openEditor({ table: 'expenses' });
      return;
    }
    setPage(p);
    setSelectedDay('');
  }
  async function act(work: () => Promise<void>, message: string) {
    setBusy(true);
    setError('');
    try {
      await work();
      setToast(message);
      await refresh();
    } catch (e) {
      setError((e as Error).message);
      throw e;
    } finally {
      setBusy(false);
    }
  }
  async function remove(table: Editor['table'], row: RecordRow) {
    if (
      !confirm(
        `Delete “${row.title || row.category + ' ' + row.period + ' budget'}”? This cannot be undone.`,
      )
    )
      return;
    await act(async () => {
      await request(`/records/${table}/${row.id}`, { method: 'DELETE' });
    }, 'Record deleted').catch(() => {});
  }
  function drill(cat: string) {
    setCategory(cat);
    setStart(month + '-01');
    setEnd(
      dayjs(month + '-01')
        .endOf('month')
        .format('YYYY-MM-DD'),
    );
    setSearch('');
    setPage('Transactions');
  }
  const expenses = data?.expenses || [];
  const monthRows = expenses.filter((r) => r.date.startsWith(month));
  const filtered = expenses
    .filter(
      (r) =>
        (!search || r.title.toLowerCase().includes(search.toLowerCase())) &&
        (!category || r.category === category) &&
        (!payment || r.payment_method === payment) &&
        (!start || r.date >= start) &&
        (!end || r.date <= end) &&
        (!min || paise(r.amount) >= paise(min.endsWith('.') ? min + '0' : min)) &&
        (!max || paise(r.amount) <= paise(max.endsWith('.') ? max + '0' : max)),
    )
    .sort((a, b) =>
      sort === 'Highest amount'
        ? paise(a.amount) < paise(b.amount)
          ? 1
          : -1
        : sort === 'Lowest amount'
          ? paise(a.amount) > paise(b.amount)
            ? 1
            : -1
          : (b.date + (b.time || '')).localeCompare(a.date + (a.time || '')),
    );
  const monthlyBudget = data?.budgets.find((b) => b.period === 'monthly' && b.category === 'All');
  const spent = paise(s?.month),
    limit = paise(monthlyBudget?.amount),
    usage = percent(spent, limit);
  const due =
    data?.recurring_transactions
      .filter((r) => r.active && r.next_date! <= dayjs(today).add(7, 'day').format('YYYY-MM-DD'))
      .sort((a, b) => a.next_date!.localeCompare(b.next_date!)) || [];
  const chartData =
    s?.daily.map((d) => ({ day: dayjs(d.date).format('DD'), amount: Number(d.amount) })) || [];
  const chartCategories = s?.categories.map((c) => ({ ...c, value: Number(c.amount) })) || [];
  const comparison = Array.from({ length: 6 }, (_, i) => {
    const d = dayjs(month + '-01').subtract(5 - i, 'month');
    const key = d.format('YYYY-MM');
    return {
      name: d.format('MMM'),
      Expenses: Number(decimal(sum(expenses.filter((r) => r.date.startsWith(key))))),
      Income: Number(decimal(sum((data?.income || []).filter((r) => r.date.startsWith(key))))),
    };
  });
  async function exportFile(format: string, from: string, to: string, cat: string) {
    if (!requireAccount()) return;
    setBusy(true);
    try {
      const q = new URLSearchParams({ start: from, end: to, ...(cat ? { category: cat } : {}) });
      saveBlob(
        await request(`/reports/${format}?${q}`, {}, true),
        `smartspend-${from}-${to}.${format}`,
      );
      setToast('Report downloaded');
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  function metrics() {
    return (
      <div className="metrics">
        <Metric
          label="Spent this month"
          value={money(s?.month)}
          icon={Wallet}
          note={s?.count ? `${s.count} expenses recorded` : 'Your monthly spending'}
          primary
        />
        <Metric
          label="Left to spend within your limit"
          value={monthlyBudget ? money(limit - spent) : 'Not set'}
          icon={ShieldCheck}
          note={
            monthlyBudget ? `${usage.toFixed(1)}% of budget used` : 'Tap to choose your spending limit'
          }
          onClick={() => navigate('Budgets')}
        />
        <Metric
          label="Money left this month"
          value={money(s?.savings)}
          icon={TrendingUp}
          note={
            s?.income && paise(s.income) > 0n
              ? 'Money received minus money spent'
              : 'Add money received to track your balance'
          }
          onClick={() => navigate('Income & Savings')}
        />
        <Metric
          label="Average spent per day"
          value={money(s?.daily_average)}
          icon={CalendarDays}
          note="This month’s spending divided by days so far"
        />
      </div>
    );
  }
  function spendingChart() {
    return (
      <Panel
        title="Spending over time"
        subtitle={dayjs(month + '-01').format('MMMM YYYY')}
        action={
          <span className="chart-key">
            <i />
            Expenses
          </span>
        }
      >
        <div className="chart">
          {monthRows.length ? (
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart data={chartData} margin={{ top: 16, right: 15, left: 0, bottom: 0 }}>
                <defs>
                  <linearGradient id="spendFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor="#8b4dff" stopOpacity={0.25} />
                    <stop offset="100%" stopColor="#8b4dff" stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid strokeDasharray="4 5" vertical={false} stroke="var(--line)" />
                <XAxis dataKey="day" tickLine={false} axisLine={false} minTickGap={25} />
                <YAxis
                  tickLine={false}
                  axisLine={false}
                  width={65}
                  tickFormatter={(v) => '₹' + (v >= 1000 ? v / 1000 + 'k' : v)}
                />
                <Tooltip
                  formatter={(v) => ['₹' + Number(v).toLocaleString('en-IN'), 'Expenses']}
                  contentStyle={{
                    background: 'var(--panel)',
                    border: '1px solid var(--line)',
                    borderRadius: 12,
                  }}
                />
                <Area
                  type="monotone"
                  dataKey="amount"
                  stroke="#8b4dff"
                  strokeWidth={3}
                  fill="url(#spendFill)"
                />
              </AreaChart>
            </ResponsiveContainer>
          ) : (
            <Empty
              title="No expenses for this month yet"
              text="Your daily totals will appear as you record expenses."
            />
          )}
        </div>
      </Panel>
    );
  }
  function categoryChart() {
    return (
      <Panel
        title="Where your money goes"
        subtitle="Expenses by category"
        action={
          <button className="text-button" onClick={() => navigate('Analytics')}>
            View all
          </button>
        }
      >
        {chartCategories.length ? (
          <>
            <div className="donut">
              <ResponsiveContainer width="100%" height={215}>
                <PieChart>
                  <Pie
                    data={chartCategories}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={65}
                    outerRadius={88}
                    paddingAngle={3}
                    onClick={(r) => drill(String(r.name))}
                  >
                    {chartCategories.map((_, i) => (
                      <Cell key={i} fill={colors[i % colors.length]} />
                    ))}
                  </Pie>
                  <Tooltip formatter={(v) => '₹' + Number(v).toLocaleString('en-IN')} />
                </PieChart>
              </ResponsiveContainer>
              <div className="donut-center">
                <span>Total spent</span>
                <strong>{money(s?.month)}</strong>
              </div>
            </div>
            <div className="legend-list">
              {chartCategories.slice(0, 4).map((c, i) => (
                <button key={c.name} onClick={() => drill(c.name)}>
                  <span>
                    <i style={{ background: colors[i % colors.length] }} />
                    {c.name}
                  </span>
                  <strong>{money(c.amount)}</strong>
                </button>
              ))}
            </div>
          </>
        ) : (
          <Empty
            title="See what you spend on"
            text="Add an expense to see your category breakdown."
          />
        )}
      </Panel>
    );
  }
  function transactions(rows: RecordRow[], compact = false) {
    return rows.length ? (
      <div className="table-scroll">
        <table>
          <thead>
            <tr>
              <th>Transaction</th>
              <th>Category</th>
              <th>Date</th>
              {!compact && <th>Payment</th>}
              <th className="amount-cell">Amount</th>
              <th>
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const Icon = categoryIcon(r.category);
              return (
                <tr key={r.id}>
                  <td>
                    <button className="transaction-title" onClick={() => setDetail(r)}>
                      <span
                        className={
                          'category-icon color-' + (categories.indexOf(r.category || '') % 5)
                        }
                      >
                        <Icon size={18} />
                      </span>
                      <span>
                        <strong>{r.title}</strong>
                        <small>
                          {r.time?.slice(0, 5) || 'Expense'}
                          {r.recurring_id ? ' · Recurring' : ''}
                        </small>
                      </span>
                    </button>
                  </td>
                  <td>
                    <span className="tag">{r.category}</span>
                  </td>
                  <td>{dayjs(r.date).format('DD MMM YYYY')}</td>
                  {!compact && <td>{r.payment_method}</td>}
                  <td className="amount-cell">
                    <strong>−{money(r.amount)}</strong>
                  </td>
                  <td>
                    <div className="row-actions">
                      <button
                        aria-label={'View ' + r.title}
                        className="icon-button"
                        onClick={() => setDetail(r)}
                      >
                        <Eye size={16} />
                      </button>
                      {!compact && (
                        <>
                          <button
                            aria-label={'Edit ' + r.title}
                            className="icon-button"
                            onClick={() => openEditor({ table: 'expenses', row: r, editing: true })}
                          >
                            <Pencil size={16} />
                          </button>
                          <button
                            aria-label={'Duplicate ' + r.title}
                            className="icon-button"
                            onClick={() =>
                              openEditor({
                                table: 'expenses',
                                row: {
                                  ...r,
                                  id: undefined,
                                  date: today,
                                  recurring_id: null,
                                  occurrence_date: null,
                                  receipt_path: null,
                                },
                              })
                            }
                          >
                            <Copy size={16} />
                          </button>
                          <button
                            disabled={busy}
                            aria-label={'Delete ' + r.title}
                            className="icon-button danger"
                            onClick={() => void remove('expenses', r)}
                          >
                            <Trash2 size={16} />
                          </button>
                        </>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    ) : (
      <Empty
        title="No expenses found"
        text="Add an expense, or adjust your filters to find a record."
        action="Add expense"
        onAction={() => openEditor({ table: 'expenses' })}
      />
    );
  }
  function reminders() {
    return (
      <Panel
        title="Upcoming payments"
        subtitle="Due or coming up in the next 7 days"
        action={
          <button
            className="text-button"
            onClick={() => openEditor({ table: 'recurring_transactions' })}
          >
            <Plus size={15} />
            Add bill reminder
          </button>
        }
      >
        {due.length ? (
          <div className="reminder-list">
            {due.map((r) => (
              <div key={r.id}>
                <span className="category-icon color-1">
                  <Repeat2 size={20} />
                </span>
                <div className="grow">
                  <strong>{r.title}</strong>
                  <small>
                    {dayjs(r.next_date).format('DD MMM')} · {r.frequency}
                    {r.next_date! < today ? ' · Overdue' : ''}
                  </small>
                </div>
                <strong>{money(r.amount)}</strong>
                {r.next_date! <= today && (
                  <button
                    disabled={busy}
                    className="button small"
                    onClick={() => {
                      if (confirm(`Record ${money(r.amount)} for “${r.title}” on ${r.next_date}?`))
                        void act(async () => {
                          await request(`/recurring/${r.id}/pay`, {
                            method: 'POST',
                            body: JSON.stringify({ expected_date: r.next_date }),
                          });
                        }, 'Payment recorded once').catch(() => {});
                    }}
                  >
                    Mark paid
                  </button>
                )}
              </div>
            ))}
          </div>
        ) : (
          <div className="small-empty">
            <CheckCircle2 size={21} />
            <div>
              <strong>Nothing coming due</strong>
              <p>Add reminders for bills you pay regularly.</p>
            </div>
          </div>
        )}
        <p className="footnote">
          Reminders appear in the app. Mark a payment paid only after you have paid it.
        </p>
      </Panel>
    );
  }
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">Skip to main content</a>
      <aside className={'sidebar ' + (mobile ? 'open' : '')}>
        <a
          className="brand"
          href="#"
          onClick={(e) => {
            e.preventDefault();
            navigate('Dashboard');
          }}
        >
          <span className="brand-symbol">
            <Wallet size={23} />
          </span>
          <span>
            SmartSpend<span className="brand-dot">.</span>
            <small>MAKE EVERY RUPEE COUNT</small>
          </span>
        </a>
        <div className="workspace-chip">
          <span>₹</span>
          <div>
            My money book<small>For daily and household spending</small>
          </div>
        </div>
        <p className="nav-label">MY MONEY</p>
        <nav>
          {navigation.map(([label, Icon]) => (
            <button
              key={label}
              className={page === label ? 'active' : ''}
              aria-current={page === label ? 'page' : undefined}
              onClick={() => navigate(label)}
            >
              <Icon size={19} />
              <span>{pageNames[label] || label}</span>
              {label === 'Add Expense' && <span className="nav-plus">+</span>}
            </button>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="sidebar-tip">
            <ShieldCheck size={23} />
            <strong>
              A little today.
              <br />A better tomorrow.
            </strong>
            <p>Small habits make a big difference to your money.</p>
          </div>
          <button
            className="profile-button"
            onClick={() => (session ? navigate('Settings') : requireAccount())}
          >
            <span className="avatar">
              {accountInitial}
            </span>
            <span>
              <strong>{data?.profile.display_name || 'Your workspace'}</strong>
              <small>{session ? 'Personal account' : 'Connect your account'}</small>
            </span>
            <ChevronDown size={16} />
          </button>
        </div>
      </aside>
      {mobile && (
        <button
          className="nav-backdrop"
          aria-label="Close navigation"
          onClick={() => setMobile(false)}
        />
      )}
      <div className="main-shell">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-toggle"
              aria-label="Open navigation"
              onClick={() => setMobile(true)}
            >
              <Menu />
            </button>
            <span>My money</span>
            <ChevronRight size={14} />
            <strong>{pageNames[page] || page}</strong>
          </div>
          <div className="top-actions">
            <button
              className="top-search"
              onClick={() => {
                navigate('Transactions');
                document.getElementById('transaction-search')?.focus();
              }}
            >
              <Search size={17} />
              <span>Find an expense</span>
            </button>
            <button
              className="icon-button"
              aria-label={dark ? 'Use light mode' : 'Use dark mode'}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <button
              className="icon-button notification"
              aria-label="Upcoming payments"
              onClick={() => navigate('Budgets')}
            >
              <Bell size={19} />
              {due.length > 0 && <i />}
            </button>
            <span className="avatar small-avatar" title={accountEmail || 'Not signed in'} aria-label={accountEmail ? `Signed in as ${accountEmail}` : 'Not signed in'}>
              {accountInitial}
            </span>
          </div>
        </header>
        <main className={page === 'Dashboard' ? 'reference-home' : undefined} id="main-content" tabIndex={-1}>
          <div className="install-row account-actions">
            <InstallApp />
            {session ? (
              <button className="button account-signout" onClick={() => void signOut()} disabled={signingOut || busy}>
                <LogOut size={17} />{signingOut ? 'Signing out...' : 'Sign out'}
              </button>
            ) : (
              <button className="button account-signout" onClick={() => requireAccount()}>
                <LinkIcon size={17} />Sign in
              </button>
            )}
          </div>
          <EverydayHelp page={page} />
          <div className={`page-heading ${page === 'Dashboard' ? 'dashboard-heading' : ''}`}>
            <div>
              <div className="eyebrow">{page === 'Dashboard' ? 'YOUR DAILY MONEY BOOK' : 'YOUR SAVED RECORDS'}</div>
              <h1>
                {page === 'Dashboard'
                  ? data?.profile.display_name
                    ? `Welcome back, ${data.profile.display_name.split(' ')[0]}`
                    : 'Your money, made simple'
                  : pageNames[page] || page}
              </h1>
              <p>{pageSub[page]}</p>
            </div>
            <div className="heading-actions">
              {['Dashboard', 'Monthly Overview', 'Analytics', 'Calendar'].includes(page) && (
                <label className="month-picker">
                  <CalendarDays size={17} />
                  <input
                    aria-label="Select month"
                    type="month"
                    min="1900-01"
                    max="9998-12"
                    value={month}
                    onChange={(e) => {
                      if (e.target.value) {
                        setMonth(e.target.value);
                        setSelectedDay('');
                      }
                    }}
                  />
                </label>
              )}
              <button className="button primary" onClick={() => openEditor({ table: 'expenses' })}>
                <Plus size={18} />
                Add expense
              </button>
            </div>
          </div>
          {!session && (
            <div className="setup-banner">
              <div className="setup-icon">
                <LinkIcon size={21} />
              </div>
              <div>
                <strong>
                  {supabase
                    ? 'Sign in to see your money records'
                    : 'Your next chapter starts with a clear picture'}
                </strong>
                <p>
                  {supabase
                    ? 'Your saved expenses and spending limits will appear here.'
                    : 'Connect Supabase and your API to start tracking. No sample transactions are shown.'}
                </p>
              </div>
              <button
                className="button"
                onClick={() => (supabase ? setLogin(true) : setConnect(true))}
              >
                {supabase ? 'Sign in' : 'Set up workspace'}
              </button>
            </div>
          )}
          {error && (
            <div className="error-banner" role="alert">
              <span>{error}</span>
              {error.includes('database setup is missing') && (
                <a className="text-button" href="/smartspend-setup.sql" download>
                  Download database setup
                </a>
              )}
              <button className="text-button" onClick={() => void refresh()}>
                Retry
              </button>
              <button
                className="icon-button"
                aria-label="Dismiss error"
                onClick={() => setError('')}
              >
                <X size={17} />
              </button>
            </div>
          )}
          {loading && (
            <div className="loading" role="status">
              <LoaderCircle size={18} className="spin" />
              Updating your workspace…
            </div>
          )}
          {page === 'Dashboard' && (
            <div className="home-dashboard">
              <section className="home-overview" aria-label="Monthly money overview">
                <div className="home-spent">
                  <span className="home-kicker"><Wallet size={19} /> {dayjs(month + '-01').format('MMMM YYYY')}</span>
                  <h2>This month spent</h2>
                  <strong>{money(s?.month)}</strong>
                  <p>{s?.count || 0} expenses recorded this month</p>
                </div>
                <div className="home-balance">
                  <div><span>Money received</span><strong>{money(s?.income)}</strong><button className="text-button" onClick={() => openEditor({ table: 'income' })}>Add money received <Plus size={16} /></button></div>
                  <div><span>Money left</span><strong>{money(s?.savings)}</strong><p>Money received minus expenses. This is not your bank balance.</p></div>
                </div>
              </section>
              <div className="home-limit">
                <div><ShieldCheck size={23}/><span><strong>{monthlyBudget ? (limit < spent ? 'Above your spending limit' : 'Left within your spending limit') : 'Plan your monthly spending'}</strong><small>{monthlyBudget ? `${money(limit)} limit · ${money(spent)} spent` : 'Choose a limit to help keep your spending on track.'}</small></span></div>
                <div>{monthlyBudget && <strong>{money(limit < spent ? spent - limit : limit - spent)}</strong>}<button className="button secondary" onClick={() => navigate('Budgets')}>{monthlyBudget ? 'Manage limit' : 'Set a limit'}</button></div>
              </div>
              <nav className="home-actions" aria-label="Everyday actions">
                <button onClick={() => navigate('Transactions')}><ReceiptText size={22}/><span>My expenses<small>Find or edit a record</small></span><ChevronRight size={18}/></button>
                <button onClick={() => navigate('Analytics')}><ChartNoAxesCombined size={22}/><span>Spending details<small>See where money goes</small></span><ChevronRight size={18}/></button>
                <button onClick={() => navigate('Reports')}><Download size={22}/><span>Download records<small>Keep a copy to share or print</small></span><ChevronRight size={18}/></button>
              </nav>
              <div className="mini-stats">
                {[
                  ['Today', s?.today],
                  ['This week', s?.week],
                  ['This year', s?.year],
                  ['All-time expenses', s?.overall],
                ].map(([label, value]) => (
                  <div key={label}>
                    <span>{label}</span>
                    <strong>{money(value)}</strong>
                  </div>
                ))}
              </div>
              <div className="grid-main home-recent-section">
                <Panel
                  title="Recent expenses"
                  subtitle="Your latest saved expenses"
                  action={
                    <button className="text-button" onClick={() => navigate('Transactions')}>
                      See all expenses
                    </button>
                  }
                >
                  {expenses.length ? <div className="home-recent">{[...expenses].sort((a,b)=>(b.date+(b.time||'')).localeCompare(a.date+(a.time||''))).slice(0,5).map(r=><button key={r.id} onClick={()=>setDetail(r)}><span className="home-receipt-icon"><ReceiptText size={20}/></span><span className="home-recent-name"><strong>{r.title}</strong><small>{r.category} · {dayjs(r.date).format('DD MMM YYYY')}</small></span><span className="home-recent-amount">−{money(r.amount)}<ChevronRight size={16}/></span></button>)}</div> : <div className="home-first"><ReceiptText size={32}/><h3>Your money book starts here</h3><p>Add your first expense, such as groceries or a bus fare.</p><button className="button" onClick={()=>openEditor({table:'expenses'})}><Plus size={18}/>Add expense</button></div>}

                </Panel>
                <div className="insight-card">
                  <div className="insight-icon">
                    <Lightbulb size={24} />
                  </div>
                  <span className="eyebrow">ABOUT YOUR SPENDING</span>
                  <h2>
                    {s?.insights.length
                      ? 'Your largest expense category'
                      : 'Start with your first expense'}
                  </h2>
                  <p>
                    {s?.insights[0] ||
                      'Record daily purchases such as food, transport and household bills to see where your money goes.'}
                  </p>
                  <button className="button" onClick={() => navigate('Analytics')}>
                    See spending details
                  </button>
                  <div className="insight-decoration">
                    <span />
                    <span />
                    <span />
                    <span />
                    <span />
                  </div>
                </div>
              </div>
              <div className="grid-main">
                {spendingChart()}
                {categoryChart()}
              </div>
              <div className="grid-main">
                {reminders()}
                <Panel title="Write an expense in one line" subtitle="Example: Spent 150 on lunch using cash today">
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (!requireAccount()) return;
                      try {
                        setEditor({ table: 'expenses', row: quickParse(quick, today) });
                        setQuick('');
                      } catch (e) {
                        setError((e as Error).message);
                      }
                    }}
                  >
                    <textarea
                      aria-label="Quick expense entry"
                      placeholder="Spent 150 on lunch using UPI today"
                      value={quick}
                      onChange={(e) => setQuick(e.target.value)}
                      required
                    />
                    <div className="quick-footer">
                      <span>Review the details before saving.</span>
                      <button className="button small" type="submit">
                        Review entry
                      </button>
                    </div>
                  </form>
                </Panel>
              </div>
            </div>
          )}
          {page === 'Transactions' && (
            <>
              <Panel
                title="Transaction history"
                subtitle={`${filtered.length} matching transactions · ${money(sum(filtered))}`}
                action={<SlidersHorizontal size={20} />}
              >
                <div className="filters">
                  <div className="search-field">
                    <Search size={18} />
                    <input
                      id="transaction-search"
                      aria-label="Search transactions"
                      placeholder="Search by title…"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                    />
                  </div>
                  <Select
                    value={category}
                    onChange={setCategory}
                    options={categories}
                    all
                    label="Categories"
                  />
                  <Select
                    value={payment}
                    onChange={setPayment}
                    options={payments}
                    all
                    label="Payment methods"
                  />
                  <Field label="From">
                    <input type="date" value={start} onChange={(e) => setStart(e.target.value)} />
                  </Field>
                  <Field label="To">
                    <input type="date" value={end} onChange={(e) => setEnd(e.target.value)} />
                  </Field>
                  <Field label="Minimum ₹">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={min}
                      onChange={(e) => {
                        if (/^\d*(\.\d{0,2})?$/.test(e.target.value)) setMin(e.target.value);
                      }}
                    />
                  </Field>
                  <Field label="Maximum ₹">
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      value={max}
                      onChange={(e) => {
                        if (/^\d*(\.\d{0,2})?$/.test(e.target.value)) setMax(e.target.value);
                      }}
                    />
                  </Field>
                  <Select
                    value={sort}
                    onChange={setSort}
                    options={['Newest first', 'Highest amount', 'Lowest amount']}
                    label="Sort"
                  />
                  <button
                    className="text-button"
                    onClick={() => {
                      setCategory('');
                      setPayment('');
                      setSearch('');
                      setStart('');
                      setEnd('');
                      setMin('');
                      setMax('');
                    }}
                  >
                    Reset filters
                  </button>
                </div>
                {transactions(filtered.slice((pageno - 1) * 15, pageno * 15))}
                <div className="pagination">
                  <span>
                    Page {pageno} of {Math.max(1, Math.ceil(filtered.length / 15))}
                  </span>
                  <div>
                    <button
                      className="button small"
                      disabled={pageno === 1}
                      onClick={() => setPageno(pageno - 1)}
                    >
                      <ChevronLeft size={16} />
                      Previous
                    </button>
                    <button
                      className="button small"
                      disabled={pageno * 15 >= filtered.length}
                      onClick={() => setPageno(pageno + 1)}
                    >
                      Next
                      <ChevronRight size={16} />
                    </button>
                  </div>
                </div>
              </Panel>
            </>
          )}
          {page === 'Monthly Overview' && (
            <>
              {metrics()}
              <div className="dashboard-shortcuts" aria-label="Quick actions">
                <span className="shortcut-label">Useful actions</span>
                <button onClick={() => navigate('Budgets')}><Wallet size={18} /> Set a spending limit</button>
                <button onClick={() => openEditor({ table: 'income' })}><TrendingUp size={18} /> Add money received</button>
                <button onClick={() => navigate('Reports')}><FileText size={18} /> Download records</button>
              </div>
              <div className="mini-stats">
                <div>
                  <span>Previous month</span>
                  <strong>{money(s?.previous_month)}</strong>
                </div>
                <div>
                  <span>Change vs. previous full month</span>
                  <strong>
                    {s && paise(s.previous_month) > 0n
                      ? `${((Number(s.month) / Number(s.previous_month) - 1) * 100).toFixed(1)}%`
                      : 'No comparison yet'}
                  </strong>
                </div>
                <div>
                  <span>Highest single expense</span>
                  <strong>{s?.highest ? money(s.highest.amount) : '—'}</strong>
                </div>
                <div>
                  <span>Top category</span>
                  <strong>{s?.categories[0]?.name || '—'}</strong>
                </div>
              </div>
              <div className="grid-main">
                {spendingChart()}
                <Panel title="Month at a glance">
                  <div className="stat-stack">
                    <div>
                      <span>Total transactions</span>
                      <strong>{s?.count || 0}</strong>
                    </div>
                    <div>
                      <span>Largest purchase</span>
                      <strong>{s?.highest?.title || 'No expenses yet'}</strong>
                    </div>
                    <div>
                      <span>Average daily spend</span>
                      <strong>{money(s?.daily_average)}</strong>
                    </div>
                  </div>
                  <p className="footnote">
                    Current-month averages use elapsed days. Completed months use all calendar days.
                    Full-month comparisons may include different numbers of days.
                  </p>
                </Panel>
              </div>
              <Panel
                title="Six-month comparison"
                subtitle="Income and expenses across calendar months"
              >
                <div className="chart">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart data={comparison}>
                      <CartesianGrid vertical={false} stroke="var(--line)" />
                      <XAxis dataKey="name" />
                      <YAxis width={65} />
                      <Tooltip formatter={(v) => '₹' + Number(v).toLocaleString('en-IN')} />
                      <Legend />
                      <Bar dataKey="Expenses" fill="#8b4dff" radius={[5, 5, 0, 0]} />
                      <Bar dataKey="Income" fill="#a5d98b" radius={[5, 5, 0, 0]} />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
              </Panel>
            </>
          )}
          {page === 'Analytics' && (
            <>
              <SpendingDetails summary={s} choose={drill} />
              <div className="grid-main">
                <Panel
                  title="Spending chart"
                  subtitle="Tap a bar to see those expenses. The same amounts are listed above."
                >
                  <div className="chart tall-chart">
                    {chartCategories.length ? (
                      <ResponsiveContainer width="100%" height="100%">
                        <BarChart
                          data={chartCategories}
                          layout="vertical"
                          margin={{ left: 30, right: 25 }}
                        >
                          <CartesianGrid horizontal={false} stroke="var(--line)" />
                          <XAxis type="number" />
                          <YAxis
                            dataKey="name"
                            type="category"
                            width={125}
                            tick={{ fontSize: 12 }}
                          />
                          <Tooltip formatter={(v) => '₹' + Number(v).toLocaleString('en-IN')} />
                          <Bar
                            dataKey="value"
                            fill="#8b4dff"
                            radius={[0, 5, 5, 0]}
                            onClick={(r) => drill(String(r.name))}
                          />
                        </BarChart>
                      </ResponsiveContainer>
                    ) : (
                      <Empty
                        title="No spending to show yet"
                        text="Add an expense or select a month with saved records."
                      />
                    )}
                  </div>
                </Panel>
                {categoryChart()}
              </div>
              <Panel title="What your records show" subtitle="Based on the expenses you entered">
                {s?.insights.length ? (
                  <div className="insights-grid">
                    {s.insights.map((text, i) => (
                      <div key={i}>
                        <Lightbulb size={22} />
                        <p>{text}</p>
                      </div>
                    ))}
                  </div>
                ) : (
                  <Empty
                    title="No details to show yet"
                    text="Record expenses and income to discover patterns in your own data."
                  />
                )}
              </Panel>
              <Panel
                title="What you buy most often"
                subtitle="Number of expenses in each category this month"
              >
                <div className="category-buttons">
                  {categories
                    .map((name) => ({
                      name,
                      count: monthRows.filter((r) => r.category === name).length,
                    }))
                    .filter((c) => c.count)
                    .sort((a, b) => b.count - a.count)
                    .map((c) => (
                      <button className="button" key={c.name} onClick={() => drill(c.name)}>
                        {c.name}
                        <span className="tag">{c.count}</span>
                      </button>
                    ))}
                  {!monthRows.length && (
                    <p className="muted">Your most-used categories will appear here.</p>
                  )}
                </div>
              </Panel>
            </>
          )}
          {page === 'Budgets' && (
            <>
              <Panel
                title="Your spending limits"
                subtitle="Choose a daily, weekly or monthly limit. Weeks run Monday to Sunday."
                action={
                  <button
                    className="button primary"
                    onClick={() => openEditor({ table: 'budgets' })}
                  >
                    <Plus size={17} />
                    Set budget
                  </button>
                }
              >
                {data?.budgets.length ? (
                  <div className="budgets-grid">
                    {data.budgets.map((b) => {
                      const from = periodStart(today, b.period!),
                        to = periodEnd(today, b.period!);
                      const used = sum(
                        expenses.filter(
                          (r) =>
                            r.date >= from &&
                            r.date <= to &&
                            (b.category === 'All' || r.category === b.category),
                        ),
                      );
                      const p = percent(used, paise(b.amount));
                      const level =
                        p >= 100
                          ? 'Exceeded'
                          : p >= 90
                            ? '90% used'
                            : p >= 75
                              ? '75% used'
                              : p >= 50
                                ? '50% used'
                                : 'On track';
                      return (
                        <div className="budget-card" key={b.id}>
                          <div className="flex-between">
                            <span className="tag">{b.period}</span>
                            <div className="row-actions">
                              <button
                                className="icon-button"
                                aria-label="Edit budget"
                                onClick={() =>
                                  openEditor({ table: 'budgets', row: b, editing: true })
                                }
                              >
                                <Pencil size={16} />
                              </button>
                              <button
                                disabled={busy}
                                className="icon-button danger"
                                aria-label="Delete budget"
                                onClick={() => void remove('budgets', b)}
                              >
                                <Trash2 size={16} />
                              </button>
                            </div>
                          </div>
                          <h3>{b.category === 'All' ? 'Overall spending' : b.category}</h3>
                          <div className="budget-values">
                            <strong>{money(used)}</strong>
                            <span>of {money(b.amount)}</span>
                          </div>
                          <div className="progress">
                            <div
                              className={p >= 90 ? 'red' : p >= 75 ? 'orange' : ''}
                              style={{ width: Math.min(100, p) + '%' }}
                            />
                          </div>
                          <div className="flex-between">
                            <span className={p >= 90 ? 'danger' : 'muted'}>
                              {level} · {p.toFixed(1)}%
                            </span>
                            <strong>{money(paise(b.amount) - used)} left</strong>
                          </div>
                          <p className="footnote">
                            {dayjs(from).format('DD MMM')} – {dayjs(to).format('DD MMM')}
                          </p>
                        </div>
                      );
                    })}
                  </div>
                ) : (
                  <Empty
                    title="Choose a spending limit"
                    text="Set your first budget and track your progress as you spend."
                    action="Set a spending limit"
                    onAction={() => openEditor({ table: 'budgets' })}
                  />
                )}
              </Panel>
              {reminders()}
              <Panel
                title="Regular bill reminders"
                subtitle="Record a bill after you pay it. Pause a reminder when you no longer need it."
              >
                {data?.recurring_transactions.length ? (
                  <div className="reminder-list">
                    {data.recurring_transactions.map((r) => (
                      <div key={r.id}>
                        <Repeat2 size={20} />
                        <div className="grow">
                          <strong>{r.title}</strong>
                          <small>
                            {r.frequency} · Next {r.next_date} · {r.active ? 'Active' : 'Paused'}
                          </small>
                        </div>
                        <strong>{money(r.amount)}</strong>
                        <button
                          className="icon-button"
                          aria-label="Edit recurring payment"
                          onClick={() =>
                            openEditor({ table: 'recurring_transactions', row: r, editing: true })
                          }
                        >
                          <Pencil size={17} />
                        </button>
                        <button
                          disabled={busy}
                          className="button small"
                          onClick={() =>
                            void act(
                              async () => {
                                const { id, created_at, user_id, ...clean } = r as RecordRow & {
                                  created_at?: string;
                                  user_id?: string;
                                };
                                await request(`/records/recurring_transactions/${id}`, {
                                  method: 'PUT',
                                  body: JSON.stringify({ ...clean, active: !r.active }),
                                });
                              },
                              r.active ? 'Reminder paused' : 'Reminder resumed',
                            ).catch(() => {})
                          }
                        >
                          {r.active ? 'Pause' : 'Resume'}
                        </button>
                      </div>
                    ))}
                  </div>
                ) : (
                  <Empty
                    title="Keep regular bills in sight"
                    text="Create reminders for rent, subscriptions and other recurring expenses."
                    action="Add bill reminder"
                    onAction={() => openEditor({ table: 'recurring_transactions' })}
                  />
                )}
              </Panel>
            </>
          )}
          {page === 'Income & Savings' && (
            <>
              <div className="heading-actions inline-month">
                <label className="month-picker">
                  <CalendarDays size={17} />
                  <input
                    aria-label="Income month"
                    type="month"
                    value={month}
                    onChange={(e) => e.target.value && setMonth(e.target.value)}
                  />
                </label>
                <button className="button primary" onClick={() => openEditor({ table: 'income' })}>
                  <Plus size={17} />
                  Add money received
                </button>
              </div>
              <div className="metrics three">
                <Metric
                  label="Money received this month"
                  value={money(s?.income)}
                  icon={ArrowDownLeft}
                  note={dayjs(month + '-01').format('MMMM YYYY')}
                />
                <Metric
                  label="Spent this month"
                  value={money(s?.month)}
                  icon={ArrowUpRight}
                  note="All expense categories"
                />
                <Metric
                  label="Money left this month"
                  value={money(s?.savings)}
                  icon={Wallet}
                  note="Money received minus money spent"
                  primary
                />
              </div>
              <div className="info-note">
                <ArrowRightLeft size={20} />
                <span>
                  Transfers between your own accounts are not income or spending. Leave them out of
                  both ledgers.
                </span>
              </div>
              <Panel
                title="Money received records"
                subtitle={'Total received minus total spent: ' + money(s?.total_savings)}
              >
                {(data?.income || []).filter((r) => r.date.startsWith(month)).length ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Description</th>
                          <th>Source</th>
                          <th>Date</th>
                          <th>Amount</th>
                          <th>Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {data!.income
                          .filter((r) => r.date.startsWith(month))
                          .sort((a, b) => b.date.localeCompare(a.date))
                          .map((r) => (
                            <tr key={r.id}>
                              <td>
                                <strong>{r.title}</strong>
                                <small>{r.notes}</small>
                              </td>
                              <td>{r.source}</td>
                              <td>{r.date}</td>
                              <td className="success">+{money(r.amount)}</td>
                              <td>
                                <div className="row-actions">
                                  <button
                                    className="icon-button"
                                    aria-label="Edit income"
                                    onClick={() =>
                                      openEditor({ table: 'income', row: r, editing: true })
                                    }
                                  >
                                    <Pencil size={16} />
                                  </button>
                                  <button
                                    disabled={busy}
                                    className="icon-button danger"
                                    aria-label="Delete income"
                                    onClick={() => void remove('income', r)}
                                  >
                                    <Trash2 size={16} />
                                  </button>
                                </div>
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty
                    title="Make room for your goals"
                    text="Add wages, salary, shop sales, farming income or other money received."
                    action="Add money received"
                    onAction={() => openEditor({ table: 'income' })}
                  />
                )}
              </Panel>
            </>
          )}
          {page === 'Calendar' && (
            <>
              <Panel
                title={dayjs(month + '-01').format('MMMM YYYY')}
                subtitle="Select a day to see its expenses"
                action={
                  <div className="calendar-legend">
                    <span>Low</span>
                    <i />
                    <i />
                    <i />
                    <span>High</span>
                  </div>
                }
              >
                <div className="calendar">
                  {['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].map((d) => (
                    <div className="weekday" key={d}>
                      {d}
                    </div>
                  ))}
                  {Array.from({ length: (dayjs(month + '-01').day() + 6) % 7 }, (_, i) => (
                    <div className="calendar-blank" key={'b' + i} />
                  ))}
                  {Array.from({ length: dayjs(month + '-01').daysInMonth() }, (_, i) => {
                    const date = month + '-' + String(i + 1).padStart(2, '0');
                    const amount = sum(expenses.filter((r) => r.date === date));
                    const avg = paise(s?.daily_average);
                    const level =
                      amount === 0n
                        ? 'none'
                        : amount > avg * 2n
                          ? 'high'
                          : amount > avg
                            ? 'medium'
                            : 'low';
                    return (
                      <button
                        key={date}
                        className={`calendar-day ${level} ${selectedDay === date ? 'selected' : ''} ${today === date ? 'today' : ''}`}
                        onClick={() => setSelectedDay(date)}
                      >
                        <span>{i + 1}</span>
                        <strong>{amount > 0n ? money(amount) : '—'}</strong>
                      </button>
                    );
                  })}
                </div>
                <p className="footnote">
                  Low: up to your daily average · Medium: up to 2× average · High: above 2× average.
                </p>
              </Panel>
              {selectedDay && (
                <Panel
                  title={dayjs(selectedDay).format('dddd, DD MMMM')}
                  action={
                    <button
                      className="text-button"
                      onClick={() => openEditor({ table: 'expenses', row: { date: selectedDay } })}
                    >
                      <Plus size={16} />
                      Add on this day
                    </button>
                  }
                >
                  {transactions(expenses.filter((r) => r.date === selectedDay))}
                </Panel>
              )}
            </>
          )}
          {page === 'Reports' && <Reports today={today} busy={busy} onExport={exportFile} />}
          {page === 'Settings' && (
            <SettingsPage
              config={config}
              connected={!!session}
              name={data?.profile.display_name || ''}
              email={session?.user.email || ''}
              timezone={data?.settings.timezone || 'Asia/Kolkata'}
              dark={dark}
              busy={busy}
              onConnect={() => setConnect(true)}
              onLogin={() => {
                if (!supabase) setConnect(true);
                else setLogin(true);
              }}
              onLogout={signOut}
              onSave={async (name, timezone) => {
                if (!requireAccount()) return;
                await act(async () => {
                  await request('/profile', {
                    method: 'PUT',
                    body: JSON.stringify({ display_name: name }),
                  });
                  await request('/settings', {
                    method: 'PUT',
                    body: JSON.stringify({ timezone, theme: dark ? 'dark' : 'light' }),
                  });
                }, 'Preferences saved');
              }}
              onTheme={() => setDark(!dark)}
              onBackup={async () => {
                if (!requireAccount()) return;
                try {
                  saveBlob(await request('/backup', {}, true), 'smartspend-backup.json');
                } catch (e) {
                  setError((e as Error).message);
                }
              }}
              onRestore={async (file) => {
                if (!requireAccount()) return;
                if (file.size > 25 * 1024 * 1024) {
                  setError('Backup must be smaller than 25 MB.');
                  return;
                }
                if (
                  !confirm(
                    'Merge this backup into your account? Matching records will be updated. Existing records absent from the backup will remain.',
                  )
                )
                  return;
                await act(async () => {
                  const body = JSON.parse(await file.text());
                  await request('/restore', { method: 'POST', body: JSON.stringify(body) });
                }, 'Backup restored').catch(() => {});
              }}
            />
          )}
          <footer>
            <span>
              <ShieldCheck size={14} />
              Your records are private to your account.
            </span>
            <span>SmartSpend · Simple daily money records</span>
          </footer>
        </main>
      </div>
      <button className="floating-add" aria-label="Add expense" onClick={()=>openEditor({table:'expenses'})}><Plus size={27}/><span>Add expense</span></button>
      <nav className="phone-nav reference-nav" aria-label="Quick navigation">
        <button aria-current={page==='Dashboard'?'page':undefined} onClick={()=>navigate('Dashboard')}><House size={21}/>Home</button>
        <button aria-current={page==='Transactions'?'page':undefined} onClick={()=>navigate('Transactions')}><ReceiptText size={21}/>Expenses</button>
        <button aria-current={page==='Analytics'?'page':undefined} onClick={()=>navigate('Analytics')}><ChartNoAxesCombined size={21}/>Analytics</button>
        <button aria-expanded={mobile} onClick={()=>setMobile(v=>!v)}><Menu size={21}/>More</button>
      </nav>
      {editor?.table === 'expenses' && (
        <ExpenseEditor
          editor={editor}
          busy={busy}
          close={() => setEditor(null)}
          receiptPreview={async (path) => {
            if (!supabase) throw new Error('Sign in to view receipts.');
            const { data, error } = await supabase.storage
              .from('receipts')
              .createSignedUrl(path, 300);
            if (error) throw error;
            return data.signedUrl;
          }}
          save={async (payload, file) => {
            await act(
              async () => {
                if (!supabase || !session) throw new Error('Sign in to save expenses.');
                let receipt = payload.expense.receipt_path;
                if (file) {
                  const extension =
                    file.type === 'image/jpeg' ? 'jpg' : file.type === 'image/png' ? 'png' : 'webp';
                  let path = receiptUploads.current.get(file);
                  if (!path) {
                    path = `${session.user.id}/${crypto.randomUUID()}.${extension}`;
                    receiptUploads.current.set(file, path);
                  }
                  const { error } = await supabase.storage
                    .from('receipts')
                    .upload(path, file, { upsert: true, contentType: file.type });
                  if (error) throw error;
                  receipt = path;
                }
                await request('/expenses/save', {
                  method: 'POST',
                  body: JSON.stringify({
                    ...payload,
                    expense: { ...payload.expense, receipt_path: receipt || null },
                  }),
                });
                setEditor(null);
              },
              editor.editing ? 'Changes saved' : 'Expense added',
            );
          }}
        />
      )}
      {editor && editor.table !== 'expenses' && (
        <RecordEditor
          editor={editor}
          today={today}
          busy={busy}
          close={() => setEditor(null)}
          save={async (fields, file) => {
            await act(
              async () => {
                let receipt = fields.receipt_path;
                if (file) {
                  const form = new FormData();
                  form.append('file', file);
                  receipt = (await request('/receipts', { method: 'POST', body: form })).path;
                }
                const payload = fields;
                await request(
                  '/records/' + editor.table + (editor.editing ? '/' + editor.row!.id : ''),
                  { method: editor.editing ? 'PUT' : 'POST', body: JSON.stringify(payload) },
                );
                setEditor(null);
              },
              editor.editing ? 'Changes saved' : 'Record added',
            );
          }}
        />
      )}
      {connect && (
        <ConnectModal
          config={config}
          close={() => setConnect(false)}
          save={(c) => {
            setConfig(c);
            localStorage.setItem('smartspend-config', JSON.stringify(c));
            setConnect(false);
            setToast('Connection saved. Sign in to continue.');
            setLogin(true);
          }}
        />
      )}
      {login && supabase && (
        <AuthModal
          recovery={recovery}
          close={() => setLogin(false)}
          signInWithGoogle={async () => {
            const response = await fetch(`${config.url.replace(/\/$/, '')}/auth/v1/settings`, { headers: { apikey: config.key } });
            if (!response.ok) throw new Error('Unable to connect to sign-in. Please try again.');
            const settings = await response.json();
            if (!settings.external?.google) throw new Error('Google sign-in is not available yet. Please use email to sign in.');
            const { error } = await supabase.auth.signInWithOAuth({
              provider: 'google',
              options: { redirectTo: window.location.origin, queryParams: { prompt: 'select_account' } },
            });
            if (error) throw error;
          }}
          authenticate={async (email, password, mode) => {
            if (mode === 'reset') {
              const { error } = await supabase.auth.resetPasswordForEmail(email.trim(), {
                redirectTo: window.location.origin,
              });
              if (error) throw error;
              return 'Password reset email requested. Follow the link, then set a new password in this dialog.';
            }
            if (mode === 'new-password') {
              const { data: active } = await supabase.auth.getSession();
              if (!active.session)
                throw new Error(
                  'Open the newest password-reset email link in this browser before choosing a new password. If the link expired, request another one.',
                );
              const { error } = await supabase.auth.updateUser({ password });
              if (error) throw error;
              sessionStorage.removeItem('smartspend-recovery');
              setRecovery(false);
              setToast('Password updated successfully. You are signed in.');
              setLogin(false);
              return '';
            }
            const result =
              mode === 'signup'
                ? await supabase.auth.signUp({
                    email: email.trim(),
                    password,
                    options: { emailRedirectTo: window.location.origin },
                  })
                : await supabase.auth.signInWithPassword({ email: email.trim(), password });
            if (result.error) throw result.error;
            if (result.data.session) {
              setSession(result.data.session);
              setLogin(false);
            }
            return mode === 'signup'
              ? 'Check your email to confirm your account, then sign in.'
              : '';
          }}
        />
      )}
      {detail && (
        <Modal title="Transaction details" close={() => setDetail(null)}>
          <div className="detail-amount">{money(detail.amount)}</div>
          <h3>{detail.title}</h3>
          <dl className="details-grid">
            {[
              ['Category', detail.category],
              ['Date', detail.date],
              ['Time', detail.time?.slice(0, 5)],
              ['Payment', detail.payment_method],
              ['Notes', detail.notes || 'No notes'],
            ].map(([k, v]) => (
              <div key={k}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ))}
          </dl>
          <div className="modal-actions">
            {detail.receipt_path && (
              <button
                className="button"
                onClick={async () => {
                  try {
                    saveBlob(
                      await request(
                        '/receipts?path=' + encodeURIComponent(detail.receipt_path!),
                        {},
                        true,
                      ),
                      detail.receipt_path!.split('/').pop()!,
                    );
                  } catch (e) {
                    setError((e as Error).message);
                  }
                }}
              >
                <Download size={16} />
                Receipt
              </button>
            )}
            <button
              className="button primary"
              onClick={() => {
                setEditor({ table: 'expenses', row: detail, editing: true });
                setDetail(null);
              }}
            >
              <Pencil size={16} />
              Edit expense
            </button>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          <CheckCircle2 size={18} />
          {toast}
        </div>
      )}
    </div>
  );
}

function Metric({
  label,
  value,
  icon: Icon,
  note,
  primary = false,
  onClick,
}: {
  label: string;
  value: string;
  icon: typeof Wallet;
  note: string;
  primary?: boolean;
  onClick?: () => void;
}) {
  const body = (
    <>
      <div className="metric-top">
        <span>{label}</span>
        <span className="metric-icon">
          <Icon size={19} />
        </span>
      </div>
      <strong className="metric-value">{value}</strong>
      <span className="metric-note">
        {primary && <span className="metric-dot" />}
        {note}
      </span>
    </>
  );
  return onClick ? (
    <button className={'metric ' + (primary ? 'primary-metric' : '')} onClick={onClick}>
      {body}
    </button>
  ) : (
    <div className={'metric ' + (primary ? 'primary-metric' : '')}>{body}</div>
  );
}
