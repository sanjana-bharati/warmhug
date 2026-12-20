import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Api } from '../api';
import { useAuth } from '../hooks';
import { Field, Notice, PageHeader, Spinner, useToast } from '../ui';
import { ROLE_OPTIONS, RoleCards } from './roles';
import type { Role } from '../types';

/** First-run profile: name, city, contact and the role being applied for. */
export default function Onboarding() {
  const { profile, refresh, me } = useAuth();
  const [role, setRole] = useState<Role>(profile?.role ?? ((sessionStorage.getItem('warmhug:role') as Role) || 'DONOR'));
  const [f, setF] = useState({ displayName: profile?.displayName ?? '', city: profile?.city ?? '', phone: profile?.phone ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const navigate = useNavigate();
  const toast = useToast();

  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try {
      const { profile: p } = await Api.saveMe({ ...f, phone: f.phone || undefined, role });
      sessionStorage.removeItem('warmhug:role');
      await refresh();
      toast('Profile saved');
      navigate(p.role === 'DONOR' ? '/donate' : '/verification', { replace: true });
    } catch (x: any) { setError(x.message); }
    setBusy(false);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Welcome" title="Tell us about you">
        Signed in as {me?.email}. Your name and city help us match donations nearby. Your phone number is only shared with the people doing a handover with you.
      </PageHeader>
      <form onSubmit={submit} className="glass-strong space-y-6 p-6 sm:p-8">
        <fieldset>
          <legend className="field-label">I want to join WarmHug as</legend>
          <RoleCards value={role} onChange={setRole} />
          <p className="field-hint">{ROLE_OPTIONS.find(r => r.id === role)?.verify}</p>
        </fieldset>
        <div className="grid gap-5 sm:grid-cols-2">
          <Field label={role === 'NGO' ? 'Organisation name' : 'Your name'}>{id => <input id={id} className="input" required maxLength={80} value={f.displayName} onChange={e => setF({ ...f, displayName: e.target.value })} />}</Field>
          <Field label="City">{id => <input id={id} className="input" required maxLength={60} value={f.city} onChange={e => setF({ ...f, city: e.target.value })} />}</Field>
          <Field label="Phone number" hint="Optional, but it makes handovers much easier.">{id => <input id={id} className="input" type="tel" autoComplete="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} />}</Field>
        </div>
        {error && <Notice tone="error">{error}</Notice>}
        <button className="btn-primary" disabled={busy}>{busy && <Spinner />}Continue</button>
      </form>
    </div>
  );
}
