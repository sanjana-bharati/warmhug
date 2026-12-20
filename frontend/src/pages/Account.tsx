import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { Api } from '../api';
import { useAuth } from '../hooks';
import { Field, Notice, PageHeader, Spinner, Stars, StatusBadge, TierBadge, fmtDate, useToast } from '../ui';

export default function Account() {
  const { profile, me, isAdmin, refresh, signOut } = useAuth();
  const [f, setF] = useState({ displayName: profile?.displayName ?? '', city: profile?.city ?? '', phone: profile?.phone ?? '' });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const toast = useToast();

  const save = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setError('');
    try { await Api.saveMe({ ...f, phone: f.phone || undefined }); await refresh(); toast('Profile updated'); }
    catch (x: any) { setError(x.message); }
    setBusy(false);
  };

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader eyebrow="Account" title="Your profile" actions={<button className="btn-glass" onClick={signOut}>Sign out</button>}>{me?.email}</PageHeader>
      {!profile ? (
        <Notice>{isAdmin ? 'You are signed in as an admin without a community profile.' : 'Complete your profile to start using WarmHug.'} <Link to="/onboarding" className="link">Set up a profile</Link></Notice>
      ) : (
        <div className="grid gap-6 md:grid-cols-[1fr_1.3fr]">
          <div className="glass space-y-3 p-6">
            <div className="flex flex-wrap items-center gap-2"><span className="badge bg-evergreen text-snow">{profile.role}</span><StatusBadge status={profile.verificationStatus} /><TierBadge tier={profile.trustTier} />{isAdmin && <span className="badge bg-gold/40 text-evergreen-deep">Admin</span>}</div>
            {profile.rating !== null ? <div className="flex items-center gap-2"><Stars value={profile.rating} size={16} /><span className="text-sm text-mist">{profile.rating} from {profile.ratingCount}</span></div> : <p className="text-sm text-mist">No ratings yet</p>}
            <ul className="space-y-1 text-sm text-mist">
              <li>{profile.completedDonations} completed donation handovers</li>
              <li>{profile.completedDeliveries} volunteer deliveries</li>
              <li>{profile.receiptsCompleted} items received</li>
              <li>Member since {fmtDate(profile.createdAt)}</li>
            </ul>
            {profile.role !== 'DONOR' && <Link to="/verification" className="btn-link">Verification details</Link>}
            <p className="pt-2 text-xs text-mist">Trust grows from completed handovers and genuine ratings. Trusted donors skip routine review, with random spot-checks.</p>
          </div>
          <form onSubmit={save} className="glass-strong space-y-4 p-6">
            <Field label={profile.role === 'NGO' ? 'Organisation name' : 'Name'}>{id => <input id={id} className="input" required maxLength={80} value={f.displayName} onChange={e => setF({ ...f, displayName: e.target.value })} />}</Field>
            <Field label="City">{id => <input id={id} className="input" required maxLength={60} value={f.city} onChange={e => setF({ ...f, city: e.target.value })} />}</Field>
            <Field label="Phone" hint="Shared only with people doing an active handover with you.">{id => <input id={id} className="input" type="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} />}</Field>
            {error && <Notice tone="error">{error}</Notice>}
            <button className="btn-primary" disabled={busy}>{busy && <Spinner />}Save changes</button>
            <p className="text-xs text-mist">Changing your role? {profile.verificationStatus === 'VERIFIED' && profile.role !== 'DONOR' ? 'Verified accounts need an admin to change role.' : <Link to="/onboarding" className="link">Choose a different role</Link>}</p>
          </form>
        </div>
      )}
    </div>
  );
}
