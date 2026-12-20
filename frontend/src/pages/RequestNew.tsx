import type { ReactElement } from 'react';
import { useState, type FormEvent } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { Api } from '../api';
import { useAuth } from '../hooks';
import { Box, Heart, Truck } from '../icons';
import { Field, Notice, PageHeader, Spinner, StatusBadge } from '../ui';
import { CATEGORIES, categoryLabel, type RequestItem, type Receiving } from '../types';

const METHODS: { id: Receiving; label: string; body: string; icon: ReactElement }[] = [
  { id: 'SELF_PICKUP', label: 'I will collect', body: 'Pick up from the donor at an agreed time.', icon: <Box /> },
  { id: 'DONOR_DROPOFF', label: 'Donor drops off', body: 'The donor brings items to your address.', icon: <Heart /> },
  { id: 'VOLUNTEER_DELIVERY', label: 'Volunteer delivery', body: 'A verified volunteer delivers to you.', icon: <Truck /> },
];

export default function RequestNew() {
  const { profile } = useAuth();
  const [params] = useSearchParams();
  const [f, setF] = useState({
    category: CATEGORIES.includes(params.get('category') as never) ? params.get('category')! : 'Jackets',
    size: params.get('size') ?? '', quantity: '1', city: params.get('city') ?? profile?.city ?? '',
    urgency: 'MEDIUM', reason: '', receivingMethod: 'SELF_PICKUP' as Receiving, deliveryAddress: '',
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [created, setCreated] = useState<RequestItem | null>(null);
  const set = (k: keyof typeof f) => (e: { target: { value: string } }) => setF(p => ({ ...p, [k]: e.target.value }));

  if (!profile || !['NGO', 'INDIVIDUAL'].includes(profile.role)) return (
    <div className="mx-auto max-w-xl"><PageHeader eyebrow="Requests" title="Requests are for NGOs and individuals">Donors give, volunteers deliver, and verified NGOs and individuals in need request essentials.</PageHeader><Link className="btn-primary" to="/dashboard">Go to your dashboard</Link></div>
  );
  if (profile.verificationStatus !== 'VERIFIED') return (
    <div className="mx-auto max-w-xl"><PageHeader eyebrow="Requests" title="Verify your account first">To keep donations going to real needs, requests open once your account is verified.</PageHeader><Link className="btn-primary" to="/verification">Continue verification</Link></div>
  );

  const individual = profile.role === 'INDIVIDUAL';
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      setCreated(await Api.createRequest({ ...f, quantity: Number(f.quantity), deliveryAddress: f.deliveryAddress || undefined }));
    } catch (x: any) { setError(x.message); }
    setBusy(false);
  };

  if (created) return (
    <div className="mx-auto max-w-xl">
      <div className="rise glass-strong p-8">
        <p className="eyebrow">Request created</p>
        <h1 className="mt-2 font-display text-3xl text-evergreen">{created.quantity} × {categoryLabel(created.category)} · {created.size}</h1>
        <div className="mt-3"><StatusBadge status={created.status} /></div>
        <p className="mt-4 text-sm text-mist">
          {created.status === 'PENDING_REVIEW' ? 'An admin will review your request privately, usually within a day. You will be notified.'
            : created.allocatedQty > 0 ? `Good news: ${created.allocatedQty} item(s) were allocated to you straight away. Check your dashboard to arrange the handover.`
              : 'Your request is live. When matching donations arrive, our fair-allocation engine will consider it automatically.'}
        </p>
        {created.lastDecision && <p className="mt-2 text-xs text-mist">{created.lastDecision.explanation}</p>}
        <div className="mt-6 flex gap-2"><Link to="/dashboard" className="btn-primary">Go to dashboard</Link><button className="btn-glass" onClick={() => setCreated(null)}>Create another</button></div>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Request help" title="What do you need?">
        {individual ? 'Requests from individuals are reviewed privately by an admin before matching. Everything on WarmHug is free.' : 'Verified NGO requests go live immediately and are matched fairly with available donations.'}
      </PageHeader>
      <form onSubmit={submit} className="glass-strong space-y-5 p-6 sm:p-8">
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Category">{id => <select id={id} className="input" value={f.category} onChange={set('category')}>{CATEGORIES.map(c => <option key={c} value={c}>{categoryLabel(c)}</option>)}</select>}</Field>
          <Field label="Size" hint="Use 'Free size' if any size works.">{id => <input id={id} className="input" required maxLength={20} value={f.size} onChange={set('size')} />}</Field>
          <Field label="Quantity" hint={individual ? 'Up to 5 per request' : undefined}>{id => <input id={id} className="input" type="number" required min={1} max={individual ? 5 : 500} value={f.quantity} onChange={set('quantity')} />}</Field>
          <Field label="City">{id => <input id={id} className="input" required maxLength={60} value={f.city} onChange={set('city')} />}</Field>
        </div>
        <fieldset>
          <legend className="field-label">Urgency</legend>
          <div className="flex flex-wrap gap-2">
            {(['LOW', 'MEDIUM', 'HIGH'] as const).map(u => (
              <button key={u} type="button" className="chip" aria-pressed={f.urgency === u} onClick={() => setF(p => ({ ...p, urgency: u }))}>{{ LOW: 'Within a few weeks', MEDIUM: 'This week', HIGH: 'Urgent: right now' }[u]}</button>
            ))}
          </div>
        </fieldset>
        <Field label="Why is this needed?" hint={individual ? 'Only admins see this.' : 'Donors see a short summary of who you serve, not this text.'}>
          {id => <textarea id={id} className="input min-h-28" required minLength={10} maxLength={1000} value={f.reason} onChange={set('reason')} />}
        </Field>
        <fieldset>
          <legend className="field-label">How would you like to receive it?</legend>
          <div className="grid gap-2 sm:grid-cols-3">
            {METHODS.map(m => (
              <label key={m.id} className={`flex cursor-pointer flex-col gap-1 rounded-2xl border p-4 text-sm transition ${f.receivingMethod === m.id ? 'border-evergreen bg-evergreen text-snow' : 'border-white/90 bg-white/60 text-evergreen hover:bg-white/90'}`}>
                <input type="radio" name="method" className="sr-only" checked={f.receivingMethod === m.id} onChange={() => setF(p => ({ ...p, receivingMethod: m.id }))} />
                <span className="flex items-center gap-2 font-semibold">{m.icon}{m.label}</span>
                <span className={`text-xs ${f.receivingMethod === m.id ? 'text-snow/80' : 'text-mist'}`}>{m.body}</span>
              </label>
            ))}
          </div>
        </fieldset>
        {f.receivingMethod !== 'SELF_PICKUP' && (
          <Field label="Delivery address" hint="Private. Shared only with the donor or volunteer doing your handover, after they accept it.">
            {id => <textarea id={id} className="input min-h-20" required maxLength={300} value={f.deliveryAddress} onChange={set('deliveryAddress')} />}
          </Field>
        )}
        {error && <Notice tone="error">{error}</Notice>}
        <button className="btn-primary" disabled={busy}>{busy && <Spinner />}Submit request</button>
      </form>
    </div>
  );
}
