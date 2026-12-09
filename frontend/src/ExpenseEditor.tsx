import { useEffect, useRef, useState, type FormEvent } from 'react';
import {
  Wallet,
  X,
  Check,
  Search,
  Utensils,
  ShoppingBasket,
  Bus,
  Fuel,
  ShoppingBag,
  Clapperboard,
  GraduationCap,
  HeartPulse,
  Zap,
  House,
  Plane,
  Smartphone,
  Repeat,
  Sparkles,
  Ellipsis,
  Banknote,
  QrCode,
  CreditCard,
  Landmark,
  UploadCloud,
  FileImage,
  Trash2,
  Users,
  Plus,
  CalendarDays,
  Clock3,
  LoaderCircle,
  ShieldCheck,
} from 'lucide-react';
import { categories, payments } from './lib';
import type { Editor } from './App';
import { buildSplit, moneyUnits, moneyText, validateReceipt, type Split } from './expense-utils';
import './expense-editor.css';

const categoryIcons = [
  Utensils,
  ShoppingBasket,
  Bus,
  Fuel,
  ShoppingBag,
  Clapperboard,
  GraduationCap,
  HeartPulse,
  Zap,
  House,
  Plane,
  Smartphone,
  Repeat,
  Sparkles,
  Ellipsis,
];
const paymentIcons = [
  Banknote,
  QrCode,
  Smartphone,
  Smartphone,
  Wallet,
  CreditCard,
  CreditCard,
  Landmark,
];
export type ExpenseSave = {
  id: string;
  editing: boolean;
  expense: Record<string, unknown>;
  frequency: string | null;
};
export function ExpenseEditor({
  editor,
  busy,
  close,
  save,
  receiptPreview,
}: {
  editor: Editor;
  busy: boolean;
  close: () => void;
  save: (payload: ExpenseSave, file: File | null) => Promise<void>;
  receiptPreview: (path: string) => Promise<string>;
}) {
  const row = editor.row;
  const [id] = useState(() => (editor.editing ? row!.id! : crypto.randomUUID()));
  const [values, setValues] = useState(() => {
    const now = new Date(),
      pad = (v: number) => String(v).padStart(2, '0');
    return {
      title: row?.title || '',
      amount: row?.amount || '',
      category: row?.category || 'Food & Dining',
      payment_method: row?.payment_method || 'UPI',
      date: row?.date || `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`,
      time: editor.editing
        ? row?.time?.slice(0, 5) || '12:00'
        : `${pad(now.getHours())}:${pad(now.getMinutes())}`,
      notes: row?.notes || '',
    };
  });
  const [search, setSearch] = useState(''),
    [file, setFile] = useState<File | null>(null),
    [preview, setPreview] = useState('');
  const [receipt, setReceipt] = useState(row?.receipt_path || null),
    [drag, setDrag] = useState(false),
    [error, setError] = useState('');
  const [saving, setSaving] = useState(false),
    [checkingFile, setCheckingFile] = useState(false);
  const [recurring, setRecurring] = useState(false),
    [frequency, setFrequency] = useState('monthly');
  const [splitting, setSplitting] = useState(Boolean(row?.split)),
    [mode, setMode] = useState<Split['mode']>(row?.split?.mode || 'equal');
  const [people, setPeople] = useState(
    row?.split?.people || [
      { name: 'You', amount: '' },
      { name: '', amount: '' },
    ],
  );
  const dialog = useRef<HTMLDialogElement>(null),
    picker = useRef<HTMLInputElement>(null),
    pending = useRef(false),
    fileVersion = useRef(0);
  const [online, setOnline] = useState(navigator.onLine);
  const errorBox = useRef<HTMLDivElement>(null);
  const disabled = busy || saving || checkingFile;
  useEffect(() => {
    const update = () => setOnline(navigator.onLine);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);
  useEffect(() => {
    if (error) {
      errorBox.current?.scrollIntoView({ block: 'nearest' });
      errorBox.current?.focus({ preventScroll: true });
    }
  }, [error]);
  useEffect(() => {
    const el = dialog.current;
    const previousOverflow = document.documentElement.style.overflow;
    document.documentElement.style.overflow = 'hidden';
    el?.showModal();
    return () => {
      el?.close();
      document.documentElement.style.overflow = previousOverflow;
    };
  }, []);
  useEffect(() => {
    let active = true;
    if (file) {
      const url = URL.createObjectURL(file);
      setPreview(url);
      return () => URL.revokeObjectURL(url);
    }
    setPreview('');
    if (receipt)
      receiptPreview(receipt)
        .then((url) => {
          if (active) setPreview(url);
        })
        .catch(() => {
          if (active)
            setError(
              'Could not load the existing receipt preview. Your saved receipt is unchanged.',
            );
        });
    return () => {
      active = false;
    };
  }, [file, receipt]);
  const change = (key: keyof typeof values, value: string) =>
    setValues((v) => ({ ...v, [key]: value }));
  async function choose(next?: File) {
    if (!next || disabled) return;
    const version = ++fileVersion.current;
    setCheckingFile(true);
    setError('');
    try {
      await validateReceipt(next);
      if (version === fileVersion.current) setFile(next);
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setCheckingFile(false);
      if (picker.current) picker.current.value = '';
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault();
    if (pending.current || disabled) return;
    setError('');
    try {
      if (!navigator.onLine)
        throw new Error(
          'You are offline. Your details are still here. Reconnect, then tap Save expense.',
        );
      if (moneyUnits(values.amount) <= 0n) throw new Error('Amount must be greater than zero.');
      if (!values.title.trim()) throw new Error('Please describe what you spent on.');
      const split = splitting ? buildSplit(values.amount, mode, people) : null;
      pending.current = true;
      setSaving(true);
      await save(
        {
          id,
          editing: Boolean(editor.editing),
          expense: { ...values, title: values.title.trim(), receipt_path: receipt, split },
          frequency: recurring && !editor.editing ? frequency : null,
        },
        file,
      );
    } catch (e) {
      setError((e as Error).message);
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }
  let shares: string[] = [];
  try {
    const total = moneyUnits(values.amount),
      count = BigInt(people.length);
    shares = people.map((_, i) => moneyText(total / count + (BigInt(i) < total % count ? 1n : 0n)));
  } catch {
    /* Empty amount */
  }
  return (
    <dialog
      ref={dialog}
      className="expense-dialog"
      aria-labelledby="expense-heading"
      onCancel={(e) => {
        e.preventDefault();
        if (!disabled) close();
      }}
    >
      <form onSubmit={submit} aria-busy={disabled}>
        <header className="expense-header">
          <div className="expense-emblem">
            <Wallet size={25} />
          </div>
          <div>
            <span className="expense-eyebrow">RECORD MONEY YOU SPENT</span>
            <h2 id="expense-heading">{editor.editing ? 'Edit Expense' : 'Add Expense'}</h2>
            <p>Enter the amount and what you paid for.</p>
          </div>
          <button
            type="button"
            className="expense-close"
            aria-label="Close expense"
            disabled={disabled}
            onClick={close}
          >
            <X size={21} />
          </button>
        </header>
        <fieldset className="expense-body" disabled={disabled}>
          {!online && (
            <p className="expense-error expense-offline" role="status">
              You are offline. Keep this form open. Connect to the internet before saving.
            </p>
          )}
          <div className="expense-top-grid">
            <label className="expense-field expense-amount">
              <span>
                Amount <em>*</em>
              </span>
              <div>
                <b>₹</b>
                <input
                  aria-label="Amount"
                  type="number"
                  inputMode="decimal"
                  min="0.01"
                  max="999999999999.99"
                  step="0.01"
                  required
                  placeholder="Enter amount (e.g. 500)"
                  value={values.amount}
                  onChange={(e) => change('amount', e.target.value)}
                />
              </div>
            </label>
            <label className="expense-field">
              <span>
                What did you spend on? <em>*</em>
              </span>
              <input
                required
                maxLength={150}
                placeholder="e.g. Vegetables, bus fare or school fees"
                value={values.title}
                onChange={(e) => change('title', e.target.value)}
              />
            </label>
          </div>
          <section className="expense-section">
            <div className="expense-section-title">
              <h3>
                Category <em>*</em>
              </h3>
              <label className="expense-search">
                <Search size={16} />
                <input
                  aria-label="Search categories"
                  placeholder="Search categories"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                />
              </label>
            </div>
            <div className="expense-category-grid" role="radiogroup" aria-label="Category">
              {categories.map((name, i) => {
                const Icon = categoryIcons[i];
                return !name.toLowerCase().includes(search.toLowerCase()) ? null : (
                  <label className="expense-choice" key={name}>
                    <input
                      type="radio"
                      name="category"
                      value={name}
                      checked={values.category === name}
                      onChange={() => change('category', name)}
                    />
                    <span>
                      <Icon size={21} />
                      <span>{name}</span>
                      <Check className="expense-selected-check" size={12} />
                    </span>
                  </label>
                );
              })}
            </div>
            {!categories.some((name) => name.toLowerCase().includes(search.toLowerCase())) && (
              <p className="expense-hint">No categories found. Try another search.</p>
            )}
            {search && <p className="expense-hint">Selected: {values.category}</p>}
          </section>
          <div className="expense-two-columns">
            <label className="expense-field">
              <span>
                <CalendarDays size={16} /> Date <em>*</em>
              </span>
              <input
                aria-label="Date"
                type="date"
                required
                min="1900-01-01"
                max="9998-12-31"
                value={values.date}
                onChange={(e) => change('date', e.target.value)}
              />
            </label>
            <label className="expense-field">
              <span>
                <Clock3 size={16} /> Time <em>*</em>
              </span>
              <input
                aria-label="Time"
                type="time"
                required
                value={values.time}
                onChange={(e) => change('time', e.target.value)}
              />
            </label>
          </div>
          <section className="expense-section">
            <h3>
              Payment method <em>*</em>
            </h3>
            <div className="expense-payment-grid" role="radiogroup" aria-label="Payment method">
              {payments.map((name, i) => {
                const Icon = paymentIcons[i];
                return (
                  <label className="expense-choice payment-choice" key={name}>
                    <input
                      type="radio"
                      name="payment"
                      checked={values.payment_method === name}
                      onChange={() => change('payment_method', name)}
                    />
                    <span>
                      <Icon size={18} />
                      <span>{name}</span>
                      <Check className="expense-selected-check" size={12} />
                    </span>
                  </label>
                );
              })}
            </div>
          </section>
          <label className="expense-field">
            <span>
              Notes <small>Optional</small>
            </span>
            <textarea
              rows={3}
              maxLength={2000}
              placeholder="Add any additional details..."
              value={values.notes}
              onChange={(e) => change('notes', e.target.value)}
            />
            <small className="expense-counter">{values.notes.length}/2000</small>
          </label>
          <section className="expense-section">
            <h3>
              Receipt <small>Optional</small>
            </h3>
            <input
              ref={picker}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              hidden
              onChange={(e) => choose(e.target.files?.[0])}
            />
            <div
              className={`expense-upload ${drag ? 'dragging' : ''}`}
              onDragOver={(e) => {
                e.preventDefault();
                setDrag(true);
              }}
              onDragLeave={() => setDrag(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDrag(false);
                if (e.dataTransfer.files.length > 1) setError('Upload one receipt at a time.');
                else void choose(e.dataTransfer.files[0]);
              }}
            >
              {file || receipt ? (
                <div className="expense-receipt">
                  {preview ? <img src={preview} alt="Receipt preview" /> : <FileImage size={36} />}
                  <div>
                    <strong>{file?.name || receipt?.split('/').pop()}</strong>
                    <small>
                      {file
                        ? `${(file.size / 1024).toFixed(1)} KB`
                        : 'Saved receipt · private storage'}
                    </small>
                    <div className="expense-receipt-actions">
                      <button type="button" onClick={() => picker.current?.click()}>
                        Replace
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setFile(null);
                          setReceipt(null);
                          setPreview('');
                        }}
                      >
                        <Trash2 size={14} />
                        Remove
                      </button>
                    </div>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="expense-upload-target"
                  onClick={() => picker.current?.click()}
                >
                  <UploadCloud size={28} />
                  <strong>Tap to add a receipt photo</strong>
                  <span>Choose a photo (JPG, PNG or WebP) · Up to 5 MB</span>
                </button>
              )}
            </div>
            <p className="expense-hint">
              <ShieldCheck size={13} /> Only your account can access this receipt.
            </p>
          </section>
          {recurring && (
            <section className="expense-advanced" id="expense-recurring">
              <h3>
                <Repeat size={17} /> Recurring expense
              </h3>
              <p className="expense-hint">
                Save this expense now and create a reminder for the next payment. Future payments
                are recorded when you confirm them.
              </p>
              <label className="expense-field">
                <span>Repeat</span>
                <select value={frequency} onChange={(e) => setFrequency(e.target.value)}>
                  {['daily', 'weekly', 'monthly', 'yearly'].map((f) => (
                    <option key={f} value={f}>
                      {f[0].toUpperCase() + f.slice(1)}
                    </option>
                  ))}
                </select>
              </label>
            </section>
          )}
          {editor.editing && row?.recurring_id && (
            <p className="expense-hint">
              This expense belongs to a recurring reminder. Editing it leaves future reminders
              unchanged.
            </p>
          )}
          {splitting && (
            <section className="expense-advanced" id="expense-split">
              <div className="expense-section-title">
                <h3>
                  <Users size={17} /> Split bill
                </h3>
                <div className="expense-segment">
                  {(['equal', 'custom'] as const).map((v) => (
                    <button
                      key={v}
                      type="button"
                      aria-pressed={mode === v}
                      onClick={() => {
                        if (v === 'custom' && mode === 'equal')
                          setPeople((p) =>
                            p.map((person, i) => ({ ...person, amount: shares[i] || '' })),
                          );
                        setMode(v);
                      }}
                    >
                      {v === 'equal' ? 'Equal' : 'Custom'}
                    </button>
                  ))}
                </div>
              </div>
              <p className="expense-hint">
                The full bill counts toward your spending. Shares are a private record, not payment
                requests.
              </p>
              {people.map((person, i) => (
                <div className="expense-person" key={i}>
                  <input
                    aria-label={`Person ${i + 1} name`}
                    placeholder={`Person ${i + 1}`}
                    maxLength={80}
                    required
                    value={person.name}
                    onChange={(e) =>
                      setPeople((p) =>
                        p.map((x, j) => (i === j ? { ...x, name: e.target.value } : x)),
                      )
                    }
                  />
                  {mode === 'equal' ? (
                    <output aria-label={`Person ${i + 1} share`}>₹{shares[i] || '0.00'}</output>
                  ) : (
                    <input
                      type="number"
                      min="0"
                      step="0.01"
                      required
                      aria-label={`Person ${i + 1} share`}
                      value={person.amount}
                      onChange={(e) =>
                        setPeople((p) =>
                          p.map((x, j) => (i === j ? { ...x, amount: e.target.value } : x)),
                        )
                      }
                    />
                  )}
                  <button
                    type="button"
                    aria-label={`Remove person ${i + 1}`}
                    disabled={people.length <= 2}
                    onClick={() => setPeople((p) => p.filter((_, j) => i !== j))}
                  >
                    <X size={16} />
                  </button>
                </div>
              ))}
              <button
                type="button"
                className="expense-add-person"
                disabled={people.length >= 20}
                onClick={() => setPeople((p) => [...p, { name: '', amount: '' }])}
              >
                <Plus size={16} /> Add person
              </button>
            </section>
          )}
        </fieldset>
        {error && (
          <div ref={errorBox} tabIndex={-1} className="expense-error" role="alert">
            {error}
          </div>
        )}
        <footer className="expense-footer">
          <button type="button" className="expense-cancel" disabled={disabled} onClick={close}>
            Cancel
          </button>
          <div className="expense-footer-options">
            {!editor.editing && (
              <button
                type="button"
                aria-expanded={recurring}
                aria-controls="expense-recurring"
                disabled={disabled}
                onClick={() => setRecurring((v) => !v)}
              >
                <Repeat size={16} />
                Repeat reminder
              </button>
            )}
            <button
              type="button"
              aria-expanded={splitting}
              aria-controls="expense-split"
              disabled={disabled}
              onClick={() => setSplitting((v) => !v)}
            >
              <Users size={16} />
              Split Bill
            </button>
          </div>
          <button className="expense-confirm" type="submit" disabled={disabled}>
            {disabled ? <LoaderCircle className="spin" size={18} /> : <Check size={18} />}{' '}
            {saving || busy
              ? 'Saving expense…'
              : checkingFile
                ? 'Checking receipt…'
                : editor.editing
                  ? 'Save changes'
                  : 'Save expense'}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
