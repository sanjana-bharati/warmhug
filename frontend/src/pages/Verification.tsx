import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Api } from '../api';
import { upload } from '../aws';
import { useAsync, useAuth } from '../hooks';
import { ErrorState, Field, Loading, Notice, PageHeader, Spinner, StatusBadge, fmtDate, useToast } from '../ui';
import { Check, Shield, Upload } from '../icons';

const ID_TYPES = ['Aadhaar', 'Passport', 'Driving licence', 'Voter ID', 'PAN', 'Other government ID'];

const FIELDS: Record<string, { name: string; label: string; type?: 'textarea' | 'select'; optional?: boolean; hint?: string; max?: number }[]> = {
  NGO: [
    { name: 'organisationName', label: 'Registered organisation name' },
    { name: 'registrationNumber', label: 'Registration number', hint: 'Trust, society, Section 8 or equivalent' },
    { name: 'contactPerson', label: 'Contact person' },
    { name: 'website', label: 'Website', optional: true },
    { name: 'address', label: 'Registered address', type: 'textarea', hint: 'Kept private; only verification staff see it.' },
    { name: 'about', label: 'Who you serve and how', type: 'textarea' },
  ],
  VOLUNTEER: [
    { name: 'fullName', label: 'Full name as on your ID' },
    { name: 'idType', label: 'ID type', type: 'select' },
    { name: 'idLast4', label: 'Last 4 characters of the ID number', hint: 'We never store your full ID number.', max: 4 },
    { name: 'city', label: 'City you can deliver in' },
    { name: 'transport', label: 'How you travel (bike, car, on foot…)', optional: true },
  ],
  INDIVIDUAL: [
    { name: 'fullName', label: 'Full name' },
    { name: 'city', label: 'City' },
    { name: 'circumstances', label: 'Tell us briefly about your situation', type: 'textarea', hint: 'Only WarmHug admins read this. Donors never see it.' },
    { name: 'referral', label: 'Referred by an NGO, social worker or shelter?', optional: true },
  ],
};

const DOC_HINT: Record<string, string> = {
  NGO: 'Registration certificate, and a letter or ID of the contact person.',
  VOLUNTEER: 'A photo of your government ID. You may cover all but the last 4 digits.',
  INDIVIDUAL: 'Any document that supports your request, such as an ID, a referral letter or a shelter card.',
};

export default function VerificationPage() {
  const { profile, refresh } = useAuth();
  const { data, error, loading, reload } = useAsync(() => Api.myVerification(), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={reload} />;
  if (!profile || !data) return null;

  if (profile.role === 'DONOR') return (
    <div className="mx-auto max-w-2xl">
      <PageHeader eyebrow="Verification" title="You're all set">Donor accounts are verified by confirming your email. Your first donations are reviewed by our team, and your trust grows with every completed handover.</PageHeader>
      <Link to="/donate" className="btn-primary">Donate winter clothing</Link>
    </div>
  );

  const status = data.status;
  const canSubmit = ['NOT_SUBMITTED', 'NEEDS_INFO', 'REJECTED'].includes(status);
  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Verification" title={status === 'VERIFIED' ? 'You are verified' : 'Verify your account'}>
        WarmHug uses AI-assisted checks to spot inconsistencies in documents. AI cannot prove identity or authenticity, so uncertain cases, and every individual application, are reviewed by a person.
      </PageHeader>
      <div className="glass mb-6 flex flex-wrap items-center gap-4 p-5">
        <span className="grid size-11 place-items-center rounded-2xl bg-ice text-pine"><Shield /></span>
        <div className="flex-1">
          <div className="flex items-center gap-2"><span className="font-semibold text-evergreen">Status</span><StatusBadge status={status} /></div>
          {data.record?.submittedAt && <p className="text-sm text-mist">Submitted {fmtDate(data.record.submittedAt)}{data.record.decidedAt ? ` · decided ${fmtDate(data.record.decidedAt)}` : ''}</p>}
        </div>
        {status === 'VERIFIED' && <Link className="btn-primary btn-sm" to={profile.role === 'VOLUNTEER' ? '/dashboard' : '/requests/new'}>{profile.role === 'VOLUNTEER' ? 'Find delivery jobs' : 'Create a request'}</Link>}
      </div>
      {data.record?.note && status !== 'VERIFIED' && <Notice tone={status === 'REJECTED' ? 'error' : 'warning'} className="mb-6"><b>Note from our team:</b> {data.record.note}</Notice>}
      {status === 'PENDING' && <Notice>Thank you! Your documents are with our verification team. You will get a notification when there is a decision.</Notice>}
      {canSubmit && <VerificationForm role={profile.role} onDone={() => { reload(); refresh(); }} />}
    </div>
  );
}

function VerificationForm({ role, onDone }: { role: string; onDone: () => void }) {
  const fields = FIELDS[role];
  const [values, setValues] = useState<Record<string, string>>({ idType: ID_TYPES[0] });
  const [ack, setAck] = useState(false);
  const [docs, setDocs] = useState<{ name: string; key?: string; progress: number; error?: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  const addFiles = async (files: FileList | null) => {
    if (!files) return;
    const chosen = Array.from(files).slice(0, 3 - docs.length);
    const base = docs.length;
    setDocs(d => [...d, ...chosen.map(f => ({ name: f.name, progress: 0 }))]);
    for (const [offset, file] of chosen.entries()) {
      const index = base + offset;
      try {
        const key = await upload(file, 'verification', p => setDocs(d => d.map((x, i) => (i === index ? { ...x, progress: p } : x))));
        setDocs(d => d.map((x, i) => (i === index ? { ...x, key, progress: 100 } : x)));
      } catch (e: any) {
        setDocs(d => d.map((x, i) => (i === index ? { ...x, error: e.message } : x)));
      }
    }
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setError('');
    const keys = docs.filter(d => d.key).map(d => d.key!);
    if (!keys.length) { setError('Please upload at least one document.'); return; }
    if (role === 'VOLUNTEER' && !ack) { setError('Please accept the delivery and safety rules.'); return; }
    setBusy(true);
    try {
      const res = await Api.submitVerification({ ...values, documentKeys: keys, ...(role === 'VOLUNTEER' ? { acknowledgedRules: ack } : {}) });
      toast(res.autoApproved ? 'Verified! Welcome to WarmHug.' : 'Submitted for review');
      onDone();
    } catch (x: any) { setError(x.message); }
    setBusy(false);
  };

  return (
    <form onSubmit={submit} className="glass-strong space-y-5 p-6 sm:p-8">
      <div className="grid gap-5 sm:grid-cols-2">
        {fields.map(f => (
          <Field key={f.name} label={`${f.label}${f.optional ? ' (optional)' : ''}`} hint={f.hint} className={f.type === 'textarea' ? 'sm:col-span-2' : ''}>
            {id => f.type === 'textarea'
              ? <textarea id={id} className="input min-h-28" required={!f.optional} value={values[f.name] ?? ''} onChange={e => setValues({ ...values, [f.name]: e.target.value })} />
              : f.type === 'select'
                ? <select id={id} className="input" value={values[f.name]} onChange={e => setValues({ ...values, [f.name]: e.target.value })}>{ID_TYPES.map(t => <option key={t}>{t}</option>)}</select>
                : <input id={id} className="input" required={!f.optional} maxLength={f.max ?? 200} minLength={f.max} value={values[f.name] ?? ''} onChange={e => setValues({ ...values, [f.name]: e.target.value })} />}
          </Field>
        ))}
      </div>
      <div>
        <p className="field-label">Supporting documents (1–3)</p>
        <label className="flex cursor-pointer flex-col items-center gap-2 rounded-3xl border-2 border-dashed border-pine/30 bg-white/50 p-6 text-center transition hover:bg-white/80">
          <Upload className="text-pine" size={26} />
          <span className="text-sm font-semibold text-evergreen">Choose files</span>
          <span className="text-xs text-mist">{DOC_HINT[role]} JPEG, PNG, WebP or PDF up to 8 MB. Stored privately.</span>
          <input type="file" className="sr-only" multiple accept="image/jpeg,image/png,image/webp,application/pdf" disabled={docs.length >= 3} onChange={e => { addFiles(e.target.files); e.target.value = ''; }} />
        </label>
        {docs.length > 0 && (
          <ul className="mt-3 space-y-2">
            {docs.map((d, i) => (
              <li key={i} className="panel flex items-center gap-3 px-4 py-2.5 text-sm">
                <span className="flex-1 truncate">{d.name}</span>
                {d.error ? <span className="text-cranberry">{d.error}</span> : d.key ? <span className="flex items-center gap-1 text-pine"><Check size={16} /> Uploaded</span> : <span className="text-mist">{d.progress}%</span>}
                <button type="button" className="btn-link" onClick={() => setDocs(docs.filter((_, j) => j !== i))}>Remove</button>
              </li>
            ))}
          </ul>
        )}
      </div>
      {role === 'VOLUNTEER' && (
        <label className="flex cursor-pointer items-start gap-3 rounded-2xl bg-ice/50 p-4 text-sm">
          <input type="checkbox" className="mt-1 size-4 accent-[#174B3A]" checked={ack} onChange={e => setAck(e.target.checked)} />
          <span><b className="text-evergreen">I accept the delivery and safety rules.</b> I will only use contact details for the delivery I accepted, meet in safe and visible places, never ask recipients for money, and hand items over only after the recipient enters the handover code.</span>
        </label>
      )}
      {error && <Notice tone="error">{error}</Notice>}
      <button className="btn-primary" disabled={busy || docs.some(d => !d.key && !d.error)}>{busy && <Spinner />}{busy ? 'Checking documents…' : 'Submit for verification'}</button>
    </form>
  );
}
