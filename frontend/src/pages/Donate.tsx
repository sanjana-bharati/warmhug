import { useEffect, useRef, useState, type DragEvent, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Api } from '../api';
import { upload } from '../aws';
import { useAuth } from '../hooks';
import { Check, Sparkle, Truck, Box, Upload } from '../icons';
import { Field, Notice, PageHeader, Spinner, TierBadge } from '../ui';
import { CATEGORIES, CONDITIONS, categoryLabel, type AiSuggestion } from '../types';

const DRAFT_KEY = 'warmhug:donation-draft';
const EMPTY = { name: '', category: 'Jackets', size: '', condition: 'Good', quantity: '1', city: '', description: '', colour: '',
  fulfilment: 'DROPOFF' as 'DROPOFF' | 'VOLUNTEER_PICKUP', pickupAddress: '', availabilityNote: '' };
type Form = typeof EMPTY;

export default function Donate() {
  const { profile } = useAuth();
  const [f, setF] = useState<Form>(() => {
    try { return { ...EMPTY, city: profile?.city ?? '', ...JSON.parse(localStorage.getItem(DRAFT_KEY) ?? '{}') }; } catch { return { ...EMPTY, city: profile?.city ?? '' }; }
  });
  const [preview, setPreview] = useState('');
  const [key, setKey] = useState('');
  const [progress, setProgress] = useState<number | null>(null);
  const [ai, setAi] = useState<AiSuggestion | null>(null);
  const [aiState, setAiState] = useState<'idle' | 'working' | 'done' | 'failed'>('idle');
  const [aiMsg, setAiMsg] = useState('');
  const [errors, setErrors] = useState<Partial<Record<keyof Form | 'image', string>>>({});
  const [step, setStep] = useState<'edit' | 'review'>('edit');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState<{ status: string; reasons: string[] } | null>(null);
  const [drag, setDrag] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(f)); } catch { /* ignore */ } }, [f]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);
  const set = <K extends keyof Form>(k: K) => (e: { target: { value: string } }) => { setF(p => ({ ...p, [k]: e.target.value })); setErrors(x => ({ ...x, [k]: undefined })); };

  async function pick(file?: File) {
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { setErrors(x => ({ ...x, image: 'Use a JPEG, PNG or WebP photo' })); return; }
    if (file.size > 3_500_000) { setErrors(x => ({ ...x, image: 'Choose a photo under 3.5 MB' })); return; }
    setErrors(x => ({ ...x, image: undefined })); setError(''); setKey(''); setAi(null); setAiState('idle');
    setPreview(URL.createObjectURL(file)); setProgress(0);
    try {
      const k = await upload(file, 'donation', setProgress);
      setKey(k); setProgress(null);
      setAiState('working');
      try {
        const s = await Api.recognize(k);
        setAi(s); setAiState('done');
        // Fill only empty fields; the donor reviews and edits everything before submitting.
        setF(p => ({ ...p, name: p.name || s.itemName, category: CATEGORIES.includes(s.category as never) ? s.category : p.category,
          description: p.description || s.description, colour: p.colour || s.colour }));
        setAiMsg(s.isWinterItem ? `Suggestions added with ${s.confidence} confidence. Please check them.` : 'The AI was not sure this is a winter item. Please check the details.');
      } catch (e: any) { setAiState('failed'); setAiMsg(e.message); }
    } catch (e: any) { setProgress(null); setPreview(''); setErrors(x => ({ ...x, image: e.message })); }
  }

  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); pick(e.dataTransfer.files?.[0]); };

  function validate() {
    const e: typeof errors = {};
    if (!key) e.image = 'Add a photo of the item';
    if (!f.name.trim()) e.name = 'Give the item a name';
    if (!f.size.trim()) e.size = 'Add a size (S, M, L, XL, Free size…)';
    const q = Number(f.quantity);
    if (!Number.isInteger(q) || q < 1 || q > 500) e.quantity = 'Between 1 and 500';
    if (!f.city.trim()) e.city = 'Which city is it in?';
    if (f.description.trim().length < 3) e.description = 'Describe the item briefly';
    if (f.fulfilment === 'VOLUNTEER_PICKUP' && !f.pickupAddress.trim()) e.pickupAddress = 'Volunteers need a pickup address';
    setErrors(e);
    return Object.keys(e).length === 0;
  }

  const toReview = (e: FormEvent) => { e.preventDefault(); if (validate()) { setStep('review'); window.scrollTo({ top: 0, behavior: 'smooth' }); } };

  async function submit() {
    setBusy(true); setError('');
    try {
      const res = await Api.createDonation({ ...f, quantity: Number(f.quantity), imageKey: key, colour: f.colour || undefined,
        pickupAddress: f.pickupAddress || undefined, availabilityNote: f.availabilityNote || undefined });
      localStorage.removeItem(DRAFT_KEY);
      setDone({ status: res.status, reasons: res.review.reasons });
    } catch (x: any) { setError(x.message); setStep('edit'); }
    setBusy(false);
  }

  const reset = () => { setF({ ...EMPTY, city: profile?.city ?? '' }); setKey(''); setPreview(''); setAi(null); setAiState('idle'); setDone(null); setStep('edit'); };

  if (done) return (
    <div className="mx-auto max-w-xl">
      <div className="rise glass-strong p-8 text-center">
        <div className="mx-auto grid size-16 place-items-center rounded-3xl bg-evergreen text-gold shadow-lg"><Check size={30} /></div>
        <h1 className="mt-5 font-display text-4xl text-evergreen">Thank you!</h1>
        <p className="mt-3 text-mist">{done.status === 'AVAILABLE' ? 'Your donation is live and our fair-matching engine is already looking for the right recipient.' : 'Your donation is with our team for a quick review. We will notify you as soon as it is live.'}</p>
        {done.reasons.length > 0 && <p className="mt-2 text-xs text-mist">Review reason: {done.reasons.join(' · ')}</p>}
        <div className="mt-6 flex justify-center gap-2"><Link to="/dashboard" className="btn-primary">Track it on your dashboard</Link><button className="btn-glass" onClick={reset}>Donate another</button></div>
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader eyebrow="Donate" title={step === 'review' ? 'Review your donation' : 'Share something warm'}
        actions={profile && <span className="flex items-center gap-2 text-sm text-mist">Your trust level <TierBadge tier={profile.trustTier} /></span>}>
        {step === 'review' ? 'Check everything once more. Recipients will see the photo and details below, never your address.' : 'Add a photo and our AI assistant will suggest the details. You stay in control: edit anything before it is listed.'}
      </PageHeader>

      {step === 'review' ? (
        <div className="glass-strong grid gap-6 p-6 sm:grid-cols-[0.9fr_1.1fr] sm:p-8">
          <img src={preview} alt="" className="aspect-[4/3] w-full rounded-3xl object-cover" />
          <div>
            <p className="eyebrow">{categoryLabel(f.category)}</p>
            <h2 className="mt-1 font-display text-3xl text-evergreen">{f.name}</h2>
            <dl className="mt-4 grid grid-cols-2 gap-3 text-sm">
              {[['Size', f.size], ['Condition', f.condition], ['Quantity', f.quantity], ['City', f.city], ['Colour', f.colour || '—'],
                ['Handover', f.fulfilment === 'VOLUNTEER_PICKUP' ? 'Volunteer pickup' : 'I will drop off / recipient collects']].map(([k, v]) => (
                <div key={k} className="panel px-3 py-2"><dt className="text-xs text-mist">{k}</dt><dd className="font-semibold text-ink">{v}</dd></div>
              ))}
            </dl>
            <p className="mt-4 text-sm text-ink/80">{f.description}</p>
            {f.availabilityNote && <p className="mt-2 text-sm text-mist">Availability: {f.availabilityNote}</p>}
            {error && <Notice tone="error" className="mt-4">{error}</Notice>}
            <div className="mt-6 flex flex-wrap gap-2">
              <button className="btn-primary" onClick={submit} disabled={busy}>{busy && <Spinner />}Submit donation</button>
              <button className="btn-glass" onClick={() => setStep('edit')} disabled={busy}>Edit details</button>
            </div>
          </div>
        </div>
      ) : (
        <form onSubmit={toReview} className="grid gap-6 lg:grid-cols-[0.95fr_1.05fr]" noValidate>
          <div className="space-y-4">
            <div
              onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
              className={`glass relative flex aspect-[4/3] cursor-pointer flex-col items-center justify-center overflow-hidden border-2 border-dashed p-6 text-center transition ${drag ? 'border-pine bg-white/80' : errors.image ? 'border-cranberry/50' : 'border-pine/30 hover:border-pine/60'}`}
              onClick={() => fileRef.current?.click()} role="button" tabIndex={0} aria-label="Upload a photo of the item"
              onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && fileRef.current?.click()}>
              {preview ? <img src={preview} alt="Selected item" className="absolute inset-0 h-full w-full object-cover" /> : (
                <>
                  <span className="grid size-16 place-items-center rounded-3xl bg-evergreen text-gold shadow-lg"><Upload size={28} /></span>
                  <p className="mt-4 font-display text-xl text-evergreen">Drop a photo here</p>
                  <p className="mt-1 text-sm text-mist">or click to choose · JPEG, PNG or WebP up to 3.5 MB</p>
                </>
              )}
              {progress !== null && (
                <div className="absolute inset-x-4 bottom-4 glass-strong px-4 py-3 text-left text-sm">
                  <div className="flex justify-between text-evergreen"><span>Uploading securely…</span><span>{progress}%</span></div>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-ice"><div className="h-full rounded-full bg-evergreen transition-all" style={{ width: `${progress}%` }} /></div>
                </div>
              )}
              <input ref={fileRef} type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" onChange={e => { pick(e.target.files?.[0]); e.target.value = ''; }} />
            </div>
            {errors.image && <p className="field-error">{errors.image}</p>}
            {preview && progress === null && <button type="button" className="btn-link" onClick={() => fileRef.current?.click()}>Choose a different photo</button>}

            <div className="glass p-5" aria-live="polite">
              <div className="flex items-center gap-2 font-semibold text-evergreen"><Sparkle className="text-gold-deep" /> AI assistant</div>
              {aiState === 'idle' && <p className="mt-2 text-sm text-mist">After you add a photo, the assistant suggests a name, category, colour and description from what it can see. It cannot judge size, cleanliness or hidden damage.</p>}
              {aiState === 'working' && <p className="mt-2 flex items-center gap-2 text-sm text-mist"><Spinner /> Looking at your photo…</p>}
              {aiState === 'failed' && <Notice tone="warning" className="mt-3">{aiMsg} You can still fill the form in yourself.</Notice>}
              {aiState === 'done' && ai && (
                <div className="mt-3 space-y-2 text-sm">
                  <Notice tone={ai.confidence === 'high' && ai.isWinterItem ? 'success' : 'warning'}>{aiMsg}</Notice>
                  <ul className="grid grid-cols-2 gap-2">
                    <li className="panel px-3 py-2"><span className="text-xs text-mist">Suggested item</span><br /><b>{ai.itemName || '—'}</b></li>
                    <li className="panel px-3 py-2"><span className="text-xs text-mist">Category</span><br /><b>{categoryLabel(ai.category)}</b></li>
                    <li className="panel px-3 py-2"><span className="text-xs text-mist">Colour</span><br /><b>{ai.colour || '—'}</b></li>
                    <li className="panel px-3 py-2"><span className="text-xs text-mist">Visible features</span><br /><b>{ai.features.join(', ') || '—'}</b></li>
                  </ul>
                  <button type="button" className="btn-link" onClick={() => setF(p => ({ ...p, name: ai.itemName || p.name, category: ai.category, description: ai.description || p.description, colour: ai.colour || p.colour }))}>Use all suggestions</button>
                </div>
              )}
            </div>
          </div>

          <div className="glass-strong space-y-5 p-6 sm:p-7">
            <Field label="Item name" error={errors.name}>{id => <input id={id} className="input" aria-invalid={!!errors.name} maxLength={120} value={f.name} onChange={set('name')} placeholder="e.g. Navy padded jacket" />}</Field>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Category">{id => <select id={id} className="input" value={f.category} onChange={set('category')}>{CATEGORIES.map(c => <option key={c} value={c}>{categoryLabel(c)}</option>)}</select>}</Field>
              <Field label="Size" error={errors.size}>{id => <input id={id} className="input" aria-invalid={!!errors.size} maxLength={20} value={f.size} onChange={set('size')} placeholder="S, M, L, XL, Free size, Kids 8" />}</Field>
              <Field label="Condition">{id => <select id={id} className="input" value={f.condition} onChange={set('condition')}>{CONDITIONS.map(c => <option key={c}>{c}</option>)}</select>}</Field>
              <Field label="Quantity" error={errors.quantity}>{id => <input id={id} className="input" aria-invalid={!!errors.quantity} type="number" min={1} max={500} value={f.quantity} onChange={set('quantity')} />}</Field>
              <Field label="City" error={errors.city}>{id => <input id={id} className="input" aria-invalid={!!errors.city} maxLength={60} value={f.city} onChange={set('city')} />}</Field>
              <Field label="Colour (optional)">{id => <input id={id} className="input" maxLength={40} value={f.colour} onChange={set('colour')} />}</Field>
            </div>
            <Field label="Description" error={errors.description} hint="Mention anything a recipient should know: washed, missing button, suitable for kids…">
              {id => <textarea id={id} className="input min-h-24" aria-invalid={!!errors.description} maxLength={1000} value={f.description} onChange={set('description')} />}
            </Field>
            <fieldset>
              <legend className="field-label">How can the items reach someone?</legend>
              <div className="grid gap-2 sm:grid-cols-2">
                {([['DROPOFF', 'I can drop off or hand over', <Box key="b" />], ['VOLUNTEER_PICKUP', 'A volunteer picks up from me', <Truck key="t" />]] as const).map(([v, label, icon]) => (
                  <label key={v} className={`flex cursor-pointer items-center gap-3 rounded-2xl border p-3.5 text-sm font-semibold transition ${f.fulfilment === v ? 'border-evergreen bg-evergreen text-snow' : 'border-white/90 bg-white/60 text-evergreen hover:bg-white/90'}`}>
                    <input type="radio" name="fulfilment" className="sr-only" checked={f.fulfilment === v} onChange={() => setF(p => ({ ...p, fulfilment: v }))} />{icon}{label}
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label={`Pickup address${f.fulfilment === 'VOLUNTEER_PICKUP' ? '' : ' (optional)'}`} error={errors.pickupAddress} hint="Private. Shared only with the assigned volunteer or a recipient collecting from you, once a handover is accepted.">
              {id => <textarea id={id} className="input min-h-20" aria-invalid={!!errors.pickupAddress} maxLength={300} value={f.pickupAddress} onChange={set('pickupAddress')} />}
            </Field>
            <Field label="When are you available? (optional)" hint="e.g. Weekday evenings after 6pm, Saturday mornings">{id => <input id={id} className="input" maxLength={300} value={f.availabilityNote} onChange={set('availabilityNote')} />}</Field>
            {error && <Notice tone="error">{error}</Notice>}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button className="btn-primary" disabled={progress !== null || aiState === 'working'}>Review donation</button>
              <span className="text-xs text-mist">Draft saved on this device</span>
            </div>
          </div>
        </form>
      )}
    </div>
  );
}
