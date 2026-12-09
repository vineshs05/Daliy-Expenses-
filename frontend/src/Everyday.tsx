import { useEffect, useState } from 'react';
import { HelpCircle, WifiOff, ArrowRight, Wallet, TrendingUp, ReceiptText } from 'lucide-react';
import { money, paise, type Summary } from './lib';

export const pageNames: Record<string, string> = {
  Dashboard: 'Home',
  'Add Expense': 'Add expense',
  Transactions: 'My expenses',
  'Monthly Overview': 'Month summary',
  Analytics: 'Spending details',
  Budgets: 'Spending limits',
  'Income & Savings': 'Money received',
  Calendar: 'Daily records',
  Reports: 'Download records',
  Settings: 'My account',
};
const help: Record<string, [string, string]> = {
  Dashboard: [
    'Start with what you spent',
    'Tap Add expense. Enter the amount and what you bought, then save. Add money received separately to see how much is left.',
  ],
  Transactions: [
    'Find or correct an expense',
    'Search by its name, or choose a date and category. Open a record to see the details. Use Edit to correct it.',
  ],
  'Monthly Overview': [
    'Look at one month',
    'Choose a month above. These totals include only the money you have entered in this app.',
  ],
  Analytics: [
    'See where your money went',
    'Each category groups similar expenses. Tap a category to see its records. A longer bar means more money spent.',
  ],
  Budgets: [
    'Choose how much you want to spend',
    'A spending limit is your own plan, not a bank restriction. You can also set reminders for regular bills. The app does not pay bills for you.',
  ],
  'Income & Savings': [
    'Record money you receive',
    'Add wages, salary, shop sales, farming income or other earnings. For farming or shop income, choose Business. Money left means recorded income minus recorded expenses, not your bank balance.',
  ],
  Calendar: [
    'Check a particular day',
    'Choose a month, then tap a date to see that day’s expenses.',
  ],
  Reports: [
    'Keep a copy of your records',
    'Choose the dates, then download a PDF to read or print. Choose Excel if you want to work with the numbers.',
  ],
  Settings: [
    'Manage your own account',
    'Your family can use this same app with separate accounts. Sign out before someone else signs in. Each person sees their own records.',
  ],
};
export function EverydayHelp({ page }: { page: string }) {
  const [online, setOnline] = useState(navigator.onLine);
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  const [title, text] = help[page] || help.Dashboard;
  return (
    <div className="everyday-help">
      {!online && (
        <p className="connection-warning" role="status">
          <WifiOff size={20} />
          You are offline. Connect to the internet before saving. Keep any open expense form until
          your connection returns.
        </p>
      )}
      <details key={page}>
        <summary>
          <HelpCircle size={19} />
          <span>Need help? {title}</span>
        </summary>
        <p>{text}</p>
        <p className="help-small">
          Enter records by hand. You do not need to link your bank account or enter a UPI PIN.
        </p>
      </details>
    </div>
  );
}
export function SpendingDetails({
  summary,
  choose,
}: {
  summary: Summary | null | undefined;
  choose: (name: string) => void;
}) {
  const rows = [...(summary?.categories || [])].sort((a, b) =>
    paise(a.amount) > paise(b.amount) ? -1 : 1,
  );
  const total = paise(summary?.month),
    previous = paise(summary?.previous_month),
    change = total - previous;
  return (
    <section className="plain-analytics" aria-label="Spending explained">
      <div className="plain-summary">
        <article>
          <Wallet size={23} />
          <span>Spent this month</span>
          <strong>{money(total)}</strong>
          <p>{summary?.count || 0} expenses recorded</p>
        </article>
        <article>
          <ReceiptText size={23} />
          <span>Largest spending category</span>
          <strong>{rows[0]?.name || 'No expenses yet'}</strong>
          <p>{rows[0] ? money(rows[0].amount) : 'Add an expense to get started'}</p>
        </article>
        <article>
          <TrendingUp size={23} />
          <span>Compared with last month</span>
          <strong>
            {previous === 0n
              ? 'No earlier spending'
              : change === 0n
                ? 'The same amount'
                : money(change < 0n ? -change : change) + (change > 0n ? ' more' : ' less')}
          </strong>
          <p>Last month: {money(previous)} · recorded expenses only</p>
        </article>
      </div>
      <div className="plain-breakdown">
        <h2>Where did the money go?</h2>
        <p>Amounts and shares of this month’s spending. Tap a row to see the expenses.</p>
        {rows.length ? (
          <div className="plain-category-list">
            {rows.map((row) => {
              const share =
                total > 0n ? Number((paise(row.amount) * 1000n + total / 2n) / total) / 10 : 0;
              return (
                <button key={row.name} onClick={() => choose(row.name)}>
                  <span className="plain-category-heading">
                    <strong>{row.name}</strong>
                    <b>{money(row.amount)}</b>
                  </span>
                  <span className="plain-meter" aria-hidden="true">
                    <span style={{ width: share + '%' }} />
                  </span>
                  <span className="plain-category-bottom">
                    {share.toFixed(1)}% of spending{' '}
                    <span>
                      See expenses <ArrowRight size={15} />
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        ) : (
          <p className="plain-empty">
            No expenses recorded for this month. Add your first expense, or choose another month.
          </p>
        )}
      </div>
    </section>
  );
}
