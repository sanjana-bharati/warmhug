import type { ReactElement } from 'react';
import { useState } from 'react';
import { Api } from '../api';
import { Box, Check, Heart, MapPin, Phone, Sparkle, Truck } from '../icons';
import { ActionButton, Modal, Notice, Spinner, Stars, StatusBadge, TierBadge, UrgencyBadge, fmtDateTime, useToast } from '../ui';
import type { Allocation, Contact } from '../types';
import { categoryLabel } from '../types';

const STEPS = ['MATCHED', 'ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY', 'RECEIVED', 'COMPLETED'] as const;
const STEP_LABEL: Record<string, string> = { MATCHED: 'Matched', ACCEPTED: 'Accepted', HANDOVER_ARRANGED: 'Handover arranged', ON_THE_WAY: 'On the way', RECEIVED: 'Received', COMPLETED: 'Completed' };
const MODE_LABEL = { SELF_PICKUP: 'Recipient collects', DONOR_DROPOFF: 'Donor drops off', VOLUNTEER_DELIVERY: 'Volunteer delivery' };

export function DeliveryTimeline({ a }: { a: Allocation }) {
  const reached = new Set(a.timeline.map(t => t.status));
  const current = a.status === 'COMPLETED' ? 5 : Math.max(0, STEPS.indexOf(a.status as typeof STEPS[number]));
  return (
    <ol className="flex items-start gap-1 overflow-x-auto pb-1" aria-label="Delivery progress">
      {STEPS.map((s, i) => {
        const done = reached.has(s) || i < current || a.status === 'COMPLETED';
        const at = a.timeline.filter(t => t.status === s).at(-1)?.at;
        return (
          <li key={s} className="flex min-w-[4.75rem] flex-1 flex-col items-center text-center" aria-current={i === current && a.status !== 'COMPLETED' ? 'step' : undefined}>
            <div className="flex w-full items-center">
              <span className={`h-0.5 flex-1 ${i === 0 ? 'opacity-0' : done ? 'bg-evergreen' : 'bg-evergreen/15'}`} />
              <span className={`grid size-7 shrink-0 place-items-center rounded-full text-[11px] font-bold ${done ? 'bg-evergreen text-gold' : i === current ? 'bg-gold text-evergreen-deep ring-4 ring-gold/30' : 'bg-white/80 text-mist'}`}>{done ? <Check size={14} /> : i + 1}</span>
              <span className={`h-0.5 flex-1 ${i === STEPS.length - 1 ? 'opacity-0' : done && i < current ? 'bg-evergreen' : 'bg-evergreen/15'}`} />
            </div>
            <span className={`mt-1.5 text-[11px] font-semibold leading-tight ${done ? 'text-evergreen' : 'text-mist'}`}>{STEP_LABEL[s]}</span>
            {at && <span className="text-[10px] text-mist">{fmtDateTime(at)}</span>}
          </li>
        );
      })}
    </ol>
  );
}

function ContactLine({ label, c }: { label: string; c?: Contact | null }) {
  if (!c) return null;
  return (
    <p className="flex flex-wrap items-center gap-x-2 text-sm"><span className="text-mist">{label}:</span><b>{c.name}</b>
      {c.phone && <a className="link inline-flex items-center gap-1" href={`tel:${c.phone.replace(/[^+\d]/g, '')}`}><Phone size={14} />{c.phone}</a>}</p>
  );
}

export default function AllocationCard({ a, onChange }: { a: Allocation; onChange: () => void }) {
  const [showWhy, setShowWhy] = useState(false);
  const v = a.viewerRole;
  const mode = a.deliveryMode;
  const volunteerMode = mode === 'VOLUNTEER_DELIVERY';
  const active = ['MATCHED', 'ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY'].includes(a.status);
  const counterpart = v === 'DONOR' ? `To ${a.recipientLabel} · ${a.recipientCity}` : v === 'RECIPIENT' ? `From ${a.donor?.displayName ?? 'a donor'}` : `${a.item.city} → ${a.recipientCity}`;
  const step = (status: string, label: string, needsNote = false) => (
    <ActionButton key={status} label={label} className="btn-primary btn-sm" title={label} confirmLabel={label}
      description={needsNote ? 'Share when and where the handover will happen. Everyone on this delivery is notified.' : 'Everyone on this delivery will be notified.'}
      fields={needsNote ? [{ name: 'note', label: 'When and where', type: 'textarea', required: true, placeholder: 'Saturday 11am at the community hall gate' }] : [{ name: 'note', label: 'Note', placeholder: 'Optional message' }]}
      run={vals => Api.setStatus(a.id, status, vals.note || undefined)} success="Delivery updated" onDone={onChange} />
  );

  const actions: ReactElement[] = [];
  if (v === 'DONOR' && !volunteerMode) {
    if (a.status === 'MATCHED') actions.push(step('ACCEPTED', 'Accept match'));
    if (a.status === 'ACCEPTED') actions.push(step('HANDOVER_ARRANGED', 'Arrange handover', true));
    if (mode === 'DONOR_DROPOFF' && ['ACCEPTED', 'HANDOVER_ARRANGED'].includes(a.status)) actions.push(step('ON_THE_WAY', "I'm on my way"));
  }
  if (v === 'RECIPIENT' && mode === 'SELF_PICKUP') {
    if (a.status === 'ACCEPTED') actions.push(step('HANDOVER_ARRANGED', 'Arrange pickup', true));
    if (['ACCEPTED', 'HANDOVER_ARRANGED'].includes(a.status)) actions.push(step('ON_THE_WAY', "I'm on my way"));
  }
  if (v === 'VOLUNTEER') {
    if (a.status === 'ACCEPTED') actions.push(step('HANDOVER_ARRANGED', 'Arrange pickup & drop', true));
    if (['ACCEPTED', 'HANDOVER_ARRANGED'].includes(a.status)) actions.push(step('ON_THE_WAY', 'Picked up, on the way'));
  }
  if (v === 'RECIPIENT' && ['ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY'].includes(a.status)) actions.push(<ConfirmReceipt key="confirm" a={a} onDone={onChange} />);

  return (
    <article className="glass overflow-hidden p-0">
      <div className="grid gap-0 sm:grid-cols-[180px_1fr]">
        <div className="relative bg-ice">
          {a.item.imageUrl ? <img src={a.item.imageUrl} alt={a.item.name} loading="lazy" className="h-44 w-full object-cover sm:h-full" /> : <div className="grid h-44 place-items-center text-pine"><Box size={30} /></div>}
          <span className="absolute left-3 top-3"><StatusBadge status={a.status} /></span>
        </div>
        <div className="space-y-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-wider text-pine">{categoryLabel(a.item.category)} · size {a.item.size}</p>
              <h3 className="font-display text-xl text-evergreen">{a.quantity} × {a.item.name}</h3>
              <p className="text-sm text-mist">{counterpart}</p>
            </div>
            <div className="flex flex-wrap gap-1.5">
              <span className="badge bg-white/80 text-evergreen">{volunteerMode ? <Truck size={12} /> : <Box size={12} />}{MODE_LABEL[mode]}</span>
              <UrgencyBadge urgency={a.urgency} />
            </div>
          </div>

          {a.status !== 'CANCELLED' && a.status !== 'FAILED' && <DeliveryTimeline a={a} />}
          {a.status === 'FAILED' && a.issue && <Notice tone="error">Paused: {a.issue.note}. Our team is following up.</Notice>}
          {a.status === 'CANCELLED' && <Notice>{a.timeline.at(-1)?.note ?? 'This allocation was cancelled.'}</Notice>}

          {a.handoverCode && active && (
            <div className="flex flex-wrap items-center gap-4 rounded-2xl bg-evergreen p-4 text-snow">
              <div>
                <p className="text-xs uppercase tracking-wider text-snow/70">Handover code</p>
                <p className="font-display text-3xl tracking-[0.35em] text-gold">{a.handoverCode}</p>
              </div>
              <p className="flex-1 text-xs text-snow/80">Share this code with the recipient only when you hand over the items. They enter it to confirm receipt.</p>
            </div>
          )}

          {Object.values(a.handover).some(Boolean) && (
            <div className="panel space-y-1.5 p-4">
              {a.handover.pickupAddress && <p className="flex gap-2 text-sm"><MapPin size={16} className="mt-0.5 shrink-0 text-pine" /><span><span className="text-mist">Pickup:</span> {a.handover.pickupAddress}</span></p>}
              {a.handover.dropAddress && <p className="flex gap-2 text-sm"><MapPin size={16} className="mt-0.5 shrink-0 text-cranberry" /><span><span className="text-mist">Drop-off:</span> {a.handover.dropAddress}</span></p>}
              <ContactLine label="Donor" c={a.handover.donorContact} />
              <ContactLine label="Recipient" c={a.handover.recipientContact} />
              <ContactLine label="Volunteer" c={a.handover.volunteerContact} />
              <p className="pt-1 text-[11px] text-mist">Shared only for this handover. Please don't use these details for anything else.</p>
            </div>
          )}
          {a.timeline.filter(t => t.status === 'HANDOVER_ARRANGED' && t.note).slice(-1).map(t => (
            <p key={t.at} className="text-sm"><span className="text-mist">Handover plan:</span> {t.note}</p>
          ))}
          {a.volunteer && v !== 'VOLUNTEER' && <p className="flex items-center gap-2 text-sm"><Truck size={16} className="text-pine" /> Volunteer {a.volunteer.displayName} <TierBadge tier={a.volunteer.trustTier} /></p>}

          <div className="flex flex-wrap items-center gap-2">
            {actions}
            {a.canRate.map(t => <RateButton key={t} a={a} target={t} onDone={onChange} />)}
            {a.canThank && <ThankButton a={a} onDone={onChange} />}
            {v === 'VOLUNTEER' && ['ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY'].includes(a.status) && (
              <ActionButton label="Release job" title="Hand this job back?" description="It returns to the job board for another volunteer. Donor and recipient are told a new volunteer is being found."
                fields={[{ name: 'reason', label: 'Reason', required: true }]} tone="danger" confirmLabel="Release job"
                run={x => Api.releaseJob(a.id, x.reason)} success="Job released" onDone={onChange} className="btn-glass btn-sm" />
            )}
            {(v === 'DONOR' || v === 'RECIPIENT') && ['MATCHED', 'ACCEPTED', 'HANDOVER_ARRANGED'].includes(a.status) && (
              <ActionButton label="Cancel" title="Cancel this allocation?" description="The items return to the pool and are offered fairly to the next request."
                fields={[{ name: 'reason', label: 'Reason', required: true }]} tone="danger" confirmLabel="Cancel allocation"
                run={x => Api.cancelAllocation(a.id, x.reason)} success="Allocation cancelled" onDone={onChange} className="btn-link" />
            )}
            {active && a.status !== 'MATCHED' && (
              <ActionButton label="Report a problem" title="Report a delivery problem" description="The delivery is paused and an admin will help resolve it."
                fields={[{ name: 'type', label: 'What happened', type: 'select', options: [{ value: 'NO_SHOW', label: 'No-show' }, { value: 'FAILED_HANDOVER', label: 'Handover failed' }, { value: 'OTHER', label: 'Something else' }] },
                  { name: 'note', label: 'Details', type: 'textarea', required: true }]}
                tone="danger" confirmLabel="Report problem" run={x => Api.problem(a.id, x.type, x.note)} success="Problem reported" onDone={onChange} className="btn-link" />
            )}
          </div>

          {a.reason && (
            <div>
              <button className="btn-link inline-flex items-center gap-1" onClick={() => setShowWhy(!showWhy)} aria-expanded={showWhy}><Sparkle size={14} /> {showWhy ? 'Hide' : 'Why'} this match</button>
              {showWhy && (
                <div className="mt-2 rounded-2xl bg-ice/50 p-3 text-xs text-evergreen">
                  <p>{a.reason}</p>
                  {a.fairness && <p className="mt-1 text-mist">Fairness {a.fairness.total}: urgency {a.fairness.urgency}, quantity fit {a.fairness.quantityFit}, waiting {a.fairness.waiting}, proximity {a.fairness.proximity}, recent-receipt adjustment {a.fairness.recentReceiptPenalty}.</p>}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </article>
  );
}

function ConfirmReceipt({ a, onDone }: { a: Allocation; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await Api.confirm(a.id, code); setOpen(false); toast('Received! Thank you for confirming.'); onDone(); }
    catch (x: any) { setError(x.message); }
    setBusy(false);
  };
  return (
    <>
      <button className="btn-gold btn-sm" onClick={() => { setCode(''); setError(''); setOpen(true); }}><Check size={16} /> Confirm receipt</button>
      <Modal open={open} title="Confirm you received it" onClose={() => !busy && setOpen(false)}>
        <form onSubmit={submit} className="space-y-4">
          <p className="text-sm text-mist">Ask {a.handingParty === 'VOLUNTEER' ? 'the volunteer' : 'the donor'} for the 6-digit handover code and enter it once you have the items.</p>
          <input className="input text-center font-display text-3xl tracking-[0.5em]" inputMode="numeric" autoComplete="one-time-code" maxLength={6} required aria-label="Handover code"
            value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} />
          {error && <Notice tone="error">{error}</Notice>}
          <button className="btn-primary w-full" disabled={busy || code.length !== 6}>{busy && <Spinner />}Confirm receipt</button>
        </form>
      </Modal>
    </>
  );
}

function RateButton({ a, target, onDone }: { a: Allocation; target: 'DONOR' | 'VOLUNTEER'; onDone: () => void }) {
  const [open, setOpen] = useState(false);
  const [score, setScore] = useState(5);
  const [comment, setComment] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();
  const name = target === 'DONOR' ? a.donor?.displayName ?? 'the donor' : a.volunteer?.displayName ?? 'the volunteer';
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await Api.rate(a.id, target, score, comment || undefined); setOpen(false); toast('Thanks for your rating'); onDone(); }
    catch (x: any) { setError(x.message); }
    setBusy(false);
  };
  return (
    <>
      <button className="btn-glass btn-sm" onClick={() => setOpen(true)}>Rate {target === 'DONOR' ? 'donor' : 'volunteer'}</button>
      <Modal open={open} title={`Rate ${name}`} onClose={() => !busy && setOpen(false)}>
        <form onSubmit={submit} className="space-y-4">
          <Stars value={score} onChange={setScore} size={30} label={`Rating for ${name}`} />
          <textarea className="input min-h-24" maxLength={500} placeholder="Anything to add? (optional)" aria-label="Comment" value={comment} onChange={e => setComment(e.target.value)} />
          {error && <Notice tone="error">{error}</Notice>}
          <button className="btn-primary w-full" disabled={busy}>{busy && <Spinner />}Submit rating</button>
        </form>
      </Modal>
    </>
  );
}

function ThankButton({ a, onDone }: { a: Allocation; onDone: () => void }) {
  return (
    <ActionButton label={<><Heart size={15} /> Send a thank-you</>} className="btn-glass btn-sm" title="A private thank-you note"
      description={`Only ${a.donor?.displayName ?? 'the donor'} will read this. It is never shown publicly.`}
      fields={[{ name: 'message', label: 'Your note', type: 'textarea', required: true, placeholder: 'The jackets kept the children warm on the way to school…' }]}
      confirmLabel="Send note" run={x => Api.thank(a.id, x.message)} success="Your note is on its way" onDone={onDone} />
  );
}
