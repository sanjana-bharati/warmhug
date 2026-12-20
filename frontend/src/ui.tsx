/** Reusable WarmHug components. */
import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Alert, Check, Close, Snowflake, Star } from './icons';

/* ----------------------------------------------------------------- feedback */

export function Spinner({ className = '' }: { className?: string }) {
  return <span role="status" aria-label="Loading" className={`inline-block size-4 animate-spin rounded-full border-2 border-current border-r-transparent ${className}`} />;
}

export function SkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: count }, (_, i) => (
        <div key={i} className="glass overflow-hidden p-3">
          <div className="shimmer aspect-[4/3] rounded-2xl" />
          <div className="shimmer mt-4 h-4 w-2/3 rounded-full" />
          <div className="shimmer mt-2 h-3 w-1/2 rounded-full" />
        </div>
      ))}
    </div>
  );
}

export function Loading({ label = 'Loading…' }: { label?: string }) {
  return <div className="flex items-center gap-3 py-10 text-mist"><Spinner /> <span>{label}</span></div>;
}

export function EmptyState({ title, body, action, icon }: { title: string; body?: ReactNode; action?: ReactNode; icon?: ReactNode }) {
  return (
    <div className="glass flex flex-col items-center px-6 py-12 text-center">
      <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-ice/80 text-pine">{icon ?? <Snowflake size={26} />}</div>
      <h3 className="font-display text-xl text-evergreen">{title}</h3>
      {body && <p className="mt-2 max-w-md text-sm text-mist">{body}</p>}
      {action && <div className="mt-5">{action}</div>}
    </div>
  );
}

export function ErrorState({ message, retry }: { message: string; retry?: () => void }) {
  return (
    <div role="alert" className="glass flex flex-col items-start gap-3 border-cranberry/20 p-5 sm:flex-row sm:items-center">
      <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-cranberry/10 text-cranberry"><Alert /></span>
      <p className="flex-1 text-sm text-ink">{message}</p>
      {retry && <button className="btn-glass btn-sm" onClick={retry}>Try again</button>}
    </div>
  );
}

type Tone = 'info' | 'success' | 'warning' | 'error';
const toneClass: Record<Tone, string> = {
  info: 'border-ice bg-ice/60 text-evergreen',
  success: 'border-pine/25 bg-pine/10 text-evergreen',
  warning: 'border-gold/60 bg-gold/20 text-evergreen-deep',
  error: 'border-cranberry/25 bg-cranberry/10 text-cranberry',
};
export function Notice({ tone = 'info', children, className = '' }: { tone?: Tone; children: ReactNode; className?: string }) {
  return <div role={tone === 'error' ? 'alert' : 'status'} className={`rounded-2xl border px-4 py-3 text-sm ${toneClass[tone]} ${className}`}>{children}</div>;
}

/* ----------------------------------------------------------------- toasts */

interface Toast { id: number; message: string; tone: Tone }
const ToastCtx = createContext<(message: string, tone?: Tone) => void>(() => {});
export const useToast = () => useContext(ToastCtx);

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const push = useCallback((message: string, tone: Tone = 'success') => {
    const id = Date.now() + Math.random();
    setToasts(t => [...t.slice(-3), { id, message, tone }]);
    setTimeout(() => setToasts(t => t.filter(x => x.id !== id)), 5000);
  }, []);
  return (
    <ToastCtx.Provider value={push}>
      {children}
      <div className="pointer-events-none fixed inset-x-0 bottom-4 z-[60] flex flex-col items-center gap-2 px-4" aria-live="polite">
        {toasts.map(t => (
          <div key={t.id} className={`rise glass-strong pointer-events-auto flex max-w-md items-center gap-3 px-4 py-3 text-sm ${t.tone === 'error' ? 'text-cranberry' : 'text-evergreen'}`}>
            {t.tone === 'error' ? <Alert /> : <Check />}<span>{t.message}</span>
          </div>
        ))}
      </div>
    </ToastCtx.Provider>
  );
}

/* ----------------------------------------------------------------- badges */

const STATUS: Record<string, [string, string]> = {
  PENDING: ['Pending review', 'bg-gold/30 text-evergreen-deep'],
  PENDING_REVIEW: ['Pending review', 'bg-gold/30 text-evergreen-deep'],
  NEEDS_INFO: ['Needs more info', 'bg-gold/40 text-evergreen-deep'],
  NOT_SUBMITTED: ['Not submitted', 'bg-white/80 text-mist'],
  AVAILABLE: ['Available', 'bg-pine/15 text-evergreen'],
  OPEN: ['Open', 'bg-pine/15 text-evergreen'],
  PARTIALLY_ALLOCATED: ['Partly allocated', 'bg-ice text-evergreen'],
  FULLY_ALLOCATED: ['Fully allocated', 'bg-lavender/70 text-evergreen-deep'],
  CLAIMED: ['Fully allocated', 'bg-lavender/70 text-evergreen-deep'],
  MATCHED: ['Matched', 'bg-ice text-evergreen'],
  ACCEPTED: ['Accepted', 'bg-ice text-evergreen'],
  HANDOVER_ARRANGED: ['Handover arranged', 'bg-lavender/70 text-evergreen-deep'],
  ON_THE_WAY: ['On the way', 'bg-gold/35 text-evergreen-deep'],
  RECEIVED: ['Received', 'bg-pine/20 text-evergreen'],
  COMPLETED: ['Completed', 'bg-evergreen text-snow'],
  VERIFIED: ['Verified', 'bg-pine/15 text-evergreen'],
  REJECTED: ['Rejected', 'bg-cranberry/12 text-cranberry'],
  CANCELLED: ['Cancelled', 'bg-white/80 text-mist'],
  FAILED: ['Needs attention', 'bg-cranberry/12 text-cranberry'],
  ASSIGNED: ['Assigned', 'bg-ice text-evergreen'],
};
export const statusLabel = (s: string) => STATUS[s]?.[0] ?? s.replace(/_/g, ' ').toLowerCase();
export function StatusBadge({ status }: { status: string }) {
  const [label, cls] = STATUS[status] ?? [statusLabel(status), 'bg-white/80 text-mist'];
  return <span className={`badge ${cls}`}>{label}</span>;
}
export function TierBadge({ tier }: { tier: string }) {
  if (tier === 'TRUSTED') return <span className="badge bg-gold/40 text-evergreen-deep"><Star size={11} filled /> Trusted</span>;
  if (tier === 'VERIFIED') return <span className="badge bg-pine/15 text-evergreen">Verified</span>;
  return <span className="badge bg-white/80 text-mist">New</span>;
}
export function UrgencyBadge({ urgency }: { urgency: string }) {
  const cls = urgency === 'HIGH' ? 'bg-cranberry/12 text-cranberry' : urgency === 'MEDIUM' ? 'bg-gold/30 text-evergreen-deep' : 'bg-ice text-evergreen';
  return <span className={`badge ${cls}`}>{urgency.toLowerCase()} urgency</span>;
}

/* ----------------------------------------------------------------- form bits */

export function Field({ label, hint, error, children, className = '' }: { label: string; hint?: ReactNode; error?: string; children: (id: string) => ReactNode; className?: string }) {
  const id = useId();
  return (
    <div className={className}>
      <label htmlFor={id} className="field-label">{label}</label>
      {children(id)}
      {error ? <p className="field-error">{error}</p> : hint ? <p className="field-hint">{hint}</p> : null}
    </div>
  );
}

export function Stars({ value, onChange, size = 20, label = 'Rating' }: { value: number; onChange?: (v: number) => void; size?: number; label?: string }) {
  return (
    <div className="flex items-center gap-0.5 text-gold-deep" role={onChange ? 'radiogroup' : 'img'} aria-label={onChange ? label : `${value} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map(n => onChange ? (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} star${n > 1 ? 's' : ''}`} onClick={() => onChange(n)} className="cursor-pointer rounded p-0.5 transition hover:scale-110">
          <Star size={size} filled={n <= value} />
        </button>
      ) : <Star key={n} size={size} filled={n <= Math.round(value)} />)}
    </div>
  );
}

export function Stat({ label, value, hint, icon }: { label: string; value: ReactNode; hint?: string; icon?: ReactNode }) {
  return (
    <div className="glass p-5">
      <div className="flex items-center justify-between text-mist"><span className="text-xs font-semibold uppercase tracking-wider">{label}</span>{icon}</div>
      <div className="mt-2 font-display text-3xl text-evergreen">{value}</div>
      {hint && <p className="mt-1 text-xs text-mist">{hint}</p>}
    </div>
  );
}

export function Tabs<T extends string>({ tabs, value, onChange, label }: { tabs: { id: T; label: string; count?: number }[]; value: T; onChange: (v: T) => void; label: string }) {
  return (
    <div role="tablist" aria-label={label} className="glass inline-flex max-w-full gap-1 overflow-x-auto p-1.5">
      {tabs.map(t => (
        <button key={t.id} role="tab" aria-selected={value === t.id} onClick={() => onChange(t.id)}
          className={`flex shrink-0 cursor-pointer items-center gap-2 rounded-full px-4 py-2 text-sm font-semibold transition ${value === t.id ? 'bg-evergreen text-snow shadow' : 'text-evergreen hover:bg-white/70'}`}>
          {t.label}
          {t.count !== undefined && t.count > 0 && <span className={`rounded-full px-1.5 text-[11px] ${value === t.id ? 'bg-gold text-evergreen-deep' : 'bg-evergreen/10'}`}>{t.count}</span>}
        </button>
      ))}
    </div>
  );
}

/* ----------------------------------------------------------------- dialogs */

export function Modal({ open, title, onClose, children, wide = false }: { open: boolean; title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    document.body.style.overflow = 'hidden';
    ref.current?.querySelector<HTMLElement>('input, textarea, select, button:not([data-close])')?.focus();
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = ''; prev?.focus(); };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-evergreen-deep/30 p-3 backdrop-blur-sm sm:items-center" onMouseDown={e => e.target === e.currentTarget && onClose()}>
      <div ref={ref} role="dialog" aria-modal="true" aria-label={title} className={`rise glass-strong max-h-[90vh] w-full overflow-y-auto p-6 ${wide ? 'max-w-2xl' : 'max-w-md'}`}>
        <div className="mb-4 flex items-start justify-between gap-4">
          <h2 className="font-display text-2xl text-evergreen">{title}</h2>
          <button data-close className="btn-glass btn-sm !min-h-9 !px-2.5" onClick={onClose} aria-label="Close"><Close /></button>
        </div>
        {children}
      </div>
    </div>
  );
}

export interface ActionField { name: string; label: string; type?: 'text' | 'textarea' | 'select' | 'number'; options?: { value: string; label: string }[]; required?: boolean; placeholder?: string; min?: number; max?: number; initial?: string }

/**
 * A button that opens a confirmation dialog (optionally collecting notes or choices), runs a real
 * backend action, shows its error inline and reports success through a toast.
 */
export function ActionButton({ label, title, description, fields = [], confirmLabel, className = 'btn-glass btn-sm', run, success, onDone, disabled, tone = 'primary' }: {
  label: ReactNode; title: string; description?: ReactNode; fields?: ActionField[]; confirmLabel?: string; className?: string;
  run: (values: Record<string, string>) => Promise<unknown>; success?: string; onDone?: () => void; disabled?: boolean; tone?: 'primary' | 'danger';
}) {
  const [open, setOpen] = useState(false);
  const [values, setValues] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const start = () => { setValues(Object.fromEntries(fields.map(f => [f.name, f.initial ?? (f.type === 'select' ? f.options?.[0]?.value ?? '' : '')]))); setError(''); setOpen(true); };
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const missing = fields.find(f => f.required && !values[f.name]?.trim());
    if (missing) { setError(`${missing.label} is required`); return; }
    setBusy(true); setError('');
    try { await run(values); setOpen(false); if (success) toast(success); onDone?.(); }
    catch (x: any) { setError(x.message ?? 'Something went wrong'); }
    setBusy(false);
  };
  return (
    <>
      <button type="button" className={className} onClick={start} disabled={disabled}>{label}</button>
      <Modal open={open} title={title} onClose={() => !busy && setOpen(false)}>
        <form onSubmit={submit} className="space-y-4">
          {description && <div className="text-sm text-mist">{description}</div>}
          {fields.map(f => (
            <Field key={f.name} label={`${f.label}${f.required ? '' : ' (optional)'}`}>
              {id => f.type === 'textarea'
                ? <textarea id={id} className="input min-h-24" placeholder={f.placeholder} value={values[f.name] ?? ''} onChange={e => setValues(v => ({ ...v, [f.name]: e.target.value }))} />
                : f.type === 'select'
                  ? <select id={id} className="input" value={values[f.name] ?? ''} onChange={e => setValues(v => ({ ...v, [f.name]: e.target.value }))}>{f.options!.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}</select>
                  : <input id={id} className="input" type={f.type ?? 'text'} min={f.min} max={f.max} placeholder={f.placeholder} value={values[f.name] ?? ''} onChange={e => setValues(v => ({ ...v, [f.name]: e.target.value }))} />}
            </Field>
          ))}
          {error && <Notice tone="error">{error}</Notice>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" className="btn-glass" onClick={() => setOpen(false)} disabled={busy}>Back</button>
            <button className={tone === 'danger' ? 'btn-danger' : 'btn-primary'} disabled={busy}>{busy && <Spinner />}{confirmLabel ?? 'Confirm'}</button>
          </div>
        </form>
      </Modal>
    </>
  );
}

/* ----------------------------------------------------------------- misc */

export const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' }) : '');
export const fmtDateTime = (iso?: string) => (iso ? new Date(iso).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '');
export function timeAgo(iso: string) {
  const s = (Date.now() - new Date(iso).getTime()) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return `${Math.floor(s / 60)} min ago`;
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`;
  if (s < 86400 * 7) return `${Math.floor(s / 86400)} d ago`;
  return fmtDate(iso);
}

export function PageHeader({ eyebrow, title, children, actions }: { eyebrow?: string; title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <header className="rise mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
      <div>
        {eyebrow && <p className="eyebrow mb-2">{eyebrow}</p>}
        <h1 className="font-display text-4xl text-evergreen sm:text-5xl">{title}</h1>
        {children && <div className="mt-3 max-w-2xl text-mist">{children}</div>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </header>
  );
}
