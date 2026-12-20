import { useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Api } from '../api';
import { useAsync, useAuth } from '../hooks';
import AllocationCard from '../components/AllocationCard';
import { Box, Gift, Heart, MapPin, Shield, Star, Truck } from '../icons';
import { ActionButton, EmptyState, ErrorState, Loading, Notice, PageHeader, Stars, Stat, StatusBadge, Tabs, TierBadge, UrgencyBadge, fmtDate, timeAgo, useToast } from '../ui';
import { categoryLabel, type Allocation, type Profile } from '../types';

export default function Dashboard() {
  const { profile, isAdmin } = useAuth();
  if (!profile) return isAdmin ? <Navigate to="/admin" replace /> : <Navigate to="/onboarding" replace />;
  return (
    <>
      {profile.suspended && <Notice tone="error" className="mb-6">Your account is suspended{profile.suspendedReason ? `: ${profile.suspendedReason}` : ''}. Contact the WarmHug team if you think this is a mistake.</Notice>}
      {profile.role === 'DONOR' && <DonorDashboard profile={profile} />}
      {(profile.role === 'NGO' || profile.role === 'INDIVIDUAL') && <RecipientDashboard profile={profile} />}
      {profile.role === 'VOLUNTEER' && <VolunteerDashboard profile={profile} />}
    </>
  );
}

function VerificationBanner({ profile }: { profile: Profile }) {
  if (profile.verificationStatus === 'VERIFIED') return null;
  const text = {
    NOT_SUBMITTED: 'Verify your account to get started.', PENDING: 'Your verification is being reviewed. We will notify you.',
    NEEDS_INFO: 'Our team needs a little more information to verify you.', REJECTED: 'Your verification was not approved. You can resubmit with more details.',
  }[profile.verificationStatus];
  return (
    <div className="glass mb-6 flex flex-wrap items-center gap-4 p-5">
      <span className="grid size-11 place-items-center rounded-2xl bg-gold/30 text-evergreen"><Shield /></span>
      <div className="flex-1"><div className="flex items-center gap-2 font-semibold text-evergreen">Verification <StatusBadge status={profile.verificationStatus} /></div><p className="text-sm text-mist">{text}</p></div>
      {profile.verificationStatus !== 'PENDING' && <Link to="/verification" className="btn-primary btn-sm">Continue verification</Link>}
    </div>
  );
}

function Allocations({ items, empty, onChange }: { items: Allocation[]; empty: React.ReactNode; onChange: () => void }) {
  if (!items.length) return <>{empty}</>;
  return <div className="space-y-4">{items.map(a => <AllocationCard key={a.id} a={a} onChange={onChange} />)}</div>;
}

function NotesList() {
  const { data, error, loading, reload } = useAsync(() => Api.myNotes(), []);
  const toast = useToast();
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={reload} />;
  if (!data?.items.length) return <EmptyState icon={<Heart size={26} />} title="No notes yet" body="Private thank-you notes appear here after completed handovers." />;
  return (
    <div className="grid gap-4 sm:grid-cols-2">
      {data.items.map(n => (
        <figure key={`${n.id}-${n.direction}`} className="glass relative p-6">
          <span className="absolute right-5 top-3 font-display text-6xl leading-none text-gold/50" aria-hidden="true">“</span>
          <blockquote className="font-display text-lg leading-relaxed text-evergreen">{n.hidden ? <i className="text-mist">This note was hidden by moderators.</i> : n.message}</blockquote>
          <figcaption className="mt-3 text-sm text-mist">{n.direction === 'received' ? `From ${n.from}` : 'You wrote'} · {n.itemName} · {fmtDate(n.createdAt)}</figcaption>
          {n.direction === 'received' && !n.hidden && (
            <ActionButton label="Report" className="btn-link mt-2" title="Report this note" description="An admin will review it privately."
              fields={[{ name: 'reason', label: 'What is wrong?', type: 'textarea', required: true }]} confirmLabel="Send report" tone="danger"
              run={x => Api.report({ targetType: 'NOTE', targetId: n.id, reason: x.reason })} onDone={() => toast('Report sent')} />
          )}
        </figure>
      ))}
    </div>
  );
}

function RatingsList() {
  const { data, error, loading, reload } = useAsync(() => Api.myRatings(), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={reload} />;
  if (!data?.items.length) return <EmptyState icon={<Star size={26} />} title="No ratings yet" body="Ratings can only be left after a completed handover." />;
  return (
    <ul className="panel divide-y divide-evergreen/8">
      {data.items.map(r => (
        <li key={r.id} className="flex flex-wrap items-center gap-3 px-5 py-4">
          <Stars value={r.score} size={16} />
          <span className="flex-1 text-sm">{r.comment ? `“${r.comment}”` : <span className="text-mist">No comment</span>}</span>
          <span className="text-xs text-mist">{r.raterRole === 'RECIPIENT' ? 'Recipient' : 'Donor'} · {r.itemName} · {fmtDate(r.createdAt)}</span>
        </li>
      ))}
    </ul>
  );
}

function Rep({ profile }: { profile: Profile }) {
  return (
    <span className="flex items-center gap-2">
      <TierBadge tier={profile.trustTier} />
      {profile.rating !== null ? <span className="flex items-center gap-1 text-sm text-mist"><Stars value={profile.rating} size={14} /> {profile.rating} ({profile.ratingCount})</span> : <span className="text-sm text-mist">No ratings yet</span>}
    </span>
  );
}

/* ================================================================ Donor */

function DonorDashboard({ profile }: { profile: Profile }) {
  const [tab, setTab] = useState<'matches' | 'donations' | 'notes' | 'ratings'>('matches');
  const allocs = useAsync(() => Api.myAllocations(), []);
  const donations = useAsync(() => Api.myDonations(), []);
  const reload = () => { allocs.reload(); donations.reload(); };
  const mine = (allocs.data?.items ?? []).filter(a => a.viewerRole === 'DONOR');
  const given = (donations.data?.items ?? []).reduce((s, d) => s + d.completedQty, 0);
  const activeMatches = mine.filter(a => ['MATCHED', 'ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY', 'FAILED'].includes(a.status));

  return (
    <>
      <PageHeader eyebrow="Donor dashboard" title={`Hello, ${profile.displayName.split(' ')[0]}`} actions={<Link to="/donate" className="btn-primary"><Gift /> Donate</Link>}>
        <Rep profile={profile} />
      </PageHeader>
      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Donations" value={donations.data?.items.length ?? '—'} icon={<Gift />} />
        <Stat label="Items delivered" value={donations.data ? given : '—'} icon={<Heart />} />
        <Stat label="Active matches" value={allocs.data ? activeMatches.length : '—'} icon={<Truck />} />
        <Stat label="Completed handovers" value={profile.completedDonations} icon={<Star />} hint={profile.trustTier === 'TRUSTED' ? 'Trusted donors skip routine review' : '5 completed + good ratings → Trusted'} />
      </div>
      <Tabs label="Donor sections" value={tab} onChange={setTab} tabs={[
        { id: 'matches', label: 'Matches & handovers', count: activeMatches.length },
        { id: 'donations', label: 'My donations' }, { id: 'notes', label: 'Thank-you notes' }, { id: 'ratings', label: 'Ratings' }]} />
      <div className="mt-6">
        {tab === 'matches' && (allocs.loading ? <Loading /> : allocs.error ? <ErrorState message={allocs.error} retry={allocs.reload} /> :
          <Allocations items={mine} onChange={reload} empty={<EmptyState icon={<Heart size={26} />} title="No matches yet" body="When a verified recipient is matched with your donation, you will see the handover here." action={<Link to="/donate" className="btn-primary">Donate an item</Link>} />} />)}
        {tab === 'donations' && <MyDonations state={donations} onChange={reload} />}
        {tab === 'notes' && <NotesList />}
        {tab === 'ratings' && <RatingsList />}
      </div>
    </>
  );
}

function MyDonations({ state, onChange }: { state: ReturnType<typeof useAsync<Awaited<ReturnType<typeof Api.myDonations>>>>; onChange: () => void }) {
  if (state.loading) return <Loading />;
  if (state.error) return <ErrorState message={state.error} retry={state.reload} />;
  const items = state.data?.items ?? [];
  if (!items.length) return <EmptyState icon={<Gift size={26} />} title="You haven't donated yet" body="Your first donation is reviewed by our team, then matched fairly." action={<Link to="/donate" className="btn-primary">Donate now</Link>} />;
  return (
    <div className="grid gap-4 md:grid-cols-2">
      {items.map(d => (
        <div key={d.id} className="glass flex gap-4 p-3">
          {d.imageUrl ? <img src={d.imageUrl} alt="" className="size-28 shrink-0 rounded-2xl object-cover" /> : <div className="grid size-28 place-items-center rounded-2xl bg-ice"><Box /></div>}
          <div className="min-w-0 flex-1 py-1">
            <div className="flex flex-wrap items-center gap-2"><StatusBadge status={d.status} />{d.withdrawn && <span className="badge bg-white/80 text-mist">Withdrawn</span>}</div>
            <h3 className="mt-1 truncate font-display text-lg text-evergreen">{d.name}</h3>
            <p className="text-xs text-mist">{categoryLabel(d.category)} · size {d.size} · {d.city} · {fmtDate(d.createdAt)}</p>
            <div className="mt-2 flex h-1.5 overflow-hidden rounded-full bg-ice" title={`${d.completedQty} delivered, ${d.allocatedQty} allocated, ${d.available} available`}>
              <span className="bg-evergreen" style={{ width: `${(d.completedQty / Math.max(d.quantity, 1)) * 100}%` }} />
              <span className="bg-gold" style={{ width: `${(d.allocatedQty / Math.max(d.quantity, 1)) * 100}%` }} />
            </div>
            <p className="mt-1 text-xs text-mist">{d.completedQty} delivered · {d.allocatedQty} on the way · {d.available} available of {d.quantity}</p>
            {d.status === 'PENDING' && d.review?.reasons?.length ? <p className="mt-1 text-xs text-gold-deep">In review: {d.review.reasons.join(', ')}</p> : null}
            {d.status === 'REJECTED' && d.reviewNote && <p className="mt-1 text-xs text-cranberry">{d.reviewNote}</p>}
            {['PENDING', 'AVAILABLE', 'PARTIALLY_ALLOCATED'].includes(d.status) && d.available > 0 && (
              <ActionButton label="Withdraw unallocated items" className="btn-link mt-1" title="Withdraw this donation?" tone="danger" confirmLabel="Withdraw"
                description={`${d.available} unallocated item(s) will be removed from the marketplace. Items already matched continue to their recipients.`}
                run={() => Api.cancelDonation(d.id)} success="Donation withdrawn" onDone={onChange} />
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/** Anyone can donate; non-donor dashboards show what they gave here. */
function GivenTab() {
  const allocs = useAsync(() => Api.myAllocations(), []);
  const donations = useAsync(() => Api.myDonations(), []);
  const reload = () => { allocs.reload(); donations.reload(); };
  const given = (allocs.data?.items ?? []).filter(a => a.viewerRole === 'DONOR');
  return (
    <div className="space-y-8">
      <MyDonations state={donations} onChange={reload} />
      {given.length > 0 && <div><h2 className="mb-3 font-display text-2xl text-evergreen">Handovers of your donations</h2><Allocations items={given} onChange={reload} empty={null} /></div>}
    </div>
  );
}

/* ================================================================ NGO / Individual */

function RecipientDashboard({ profile }: { profile: Profile }) {
  const [tab, setTab] = useState<'deliveries' | 'requests' | 'notes' | 'given'>('deliveries');
  const allocs = useAsync(() => Api.myAllocations(), []);
  const requests = useAsync(() => Api.myRequests(), []);
  const reload = () => { allocs.reload(); requests.reload(); };
  const mine = (allocs.data?.items ?? []).filter(a => a.viewerRole === 'RECIPIENT');
  const active = mine.filter(a => ['MATCHED', 'ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY', 'FAILED'].includes(a.status));
  const openReq = (requests.data?.items ?? []).filter(r => ['PENDING_REVIEW', 'NEEDS_INFO', 'OPEN', 'PARTIALLY_ALLOCATED'].includes(r.status));
  const ngo = profile.role === 'NGO';
  const verified = profile.verificationStatus === 'VERIFIED';

  return (
    <>
      <PageHeader eyebrow={ngo ? 'NGO dashboard' : 'Your dashboard'} title={ngo ? profile.displayName : `Hello, ${profile.displayName.split(' ')[0]}`}
        actions={verified && <Link to="/requests/new" className="btn-primary"><Heart /> New request</Link>}>
        {ngo ? 'Track requests, allocated donations and deliveries for your organisation.' : 'Everything on WarmHug is free. Track your requests and deliveries here.'}
      </PageHeader>
      <VerificationBanner profile={profile} />
      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Open requests" value={requests.data ? openReq.length : '—'} />
        <Stat label="On the way to you" value={allocs.data ? active.length : '—'} icon={<Truck />} />
        <Stat label="Items received" value={requests.data ? requests.data.items.reduce((s, r) => s + r.completedQty, 0) : '—'} icon={<Gift />} />
        <Stat label="Handovers completed" value={profile.receiptsCompleted} icon={<Heart />} />
      </div>
      <Tabs label="Sections" value={tab} onChange={setTab} tabs={[{ id: 'deliveries', label: 'Deliveries', count: active.length }, { id: 'requests', label: 'My requests', count: openReq.length }, { id: 'notes', label: 'Thank-you notes' }, { id: 'given', label: 'Given' }]} />
      <div className="mt-6">
        {tab === 'given' && <GivenTab />}
        {tab === 'deliveries' && (allocs.loading ? <Loading /> : allocs.error ? <ErrorState message={allocs.error} retry={allocs.reload} /> :
          <Allocations items={mine} onChange={reload} empty={<EmptyState icon={<Truck size={26} />} title="No deliveries yet" body={verified ? 'Allocated donations appear here, with handover details and a way to confirm receipt.' : 'Once verified, you can request items and track deliveries here.'} />} />)}
        {tab === 'requests' && <MyRequests state={requests} onChange={reload} canCreate={verified} />}
        {tab === 'notes' && <NotesList />}
      </div>
    </>
  );
}

function MyRequests({ state, onChange, canCreate }: { state: ReturnType<typeof useAsync<Awaited<ReturnType<typeof Api.myRequests>>>>; onChange: () => void; canCreate: boolean }) {
  if (state.loading) return <Loading />;
  if (state.error) return <ErrorState message={state.error} retry={state.reload} />;
  const items = state.data?.items ?? [];
  if (!items.length) return <EmptyState title="No requests yet" body="Tell us what you need; matching donations are allocated fairly." action={canCreate && <Link to="/requests/new" className="btn-primary">Create a request</Link>} />;
  return (
    <div className="space-y-3">
      {items.map(r => (
        <div key={r.id} className="glass p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2"><StatusBadge status={r.status} /><UrgencyBadge urgency={r.urgency} /></div>
              <h3 className="mt-2 font-display text-xl text-evergreen">{r.quantity} × {categoryLabel(r.category)} · size {r.size}</h3>
              <p className="flex items-center gap-1 text-sm text-mist"><MapPin size={14} /> {r.city} · requested {timeAgo(r.createdAt)}</p>
            </div>
            <div className="text-right text-sm">
              <p><b className="text-evergreen">{r.completedQty}</b> received · <b className="text-evergreen">{r.allocatedQty}</b> on the way · <b className="text-evergreen">{r.remaining}</b> still needed</p>
            </div>
          </div>
          {r.adminNote && <Notice tone={r.status === 'REJECTED' ? 'error' : 'warning'} className="mt-3"><b>Note from our team:</b> {r.adminNote}</Notice>}
          {r.lastDecision && <p className="mt-3 rounded-2xl bg-ice/50 p-3 text-xs text-evergreen"><b>Latest allocation decision:</b> {r.lastDecision.explanation}</p>}
          <div className="mt-3 flex flex-wrap gap-2">
            {r.status === 'NEEDS_INFO' && (
              <ActionButton label="Add information" className="btn-primary btn-sm" title="Update your request" confirmLabel="Resubmit"
                fields={[{ name: 'reason', label: 'Updated reason / extra details', type: 'textarea', required: true, initial: r.reason }]}
                run={x => Api.respondToRequest(r.id, { reason: x.reason })} success="Sent back for review" onDone={onChange} />
            )}
            {['PENDING_REVIEW', 'NEEDS_INFO', 'OPEN', 'PARTIALLY_ALLOCATED'].includes(r.status) && (
              <ActionButton label="Cancel request" className="btn-link" title="Cancel this request?" tone="danger" confirmLabel="Cancel request"
                description="Items already allocated to you will still be delivered." run={() => Api.cancelRequest(r.id)} success="Request cancelled" onDone={onChange} />
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

/* ================================================================ Volunteer */

function VolunteerDashboard({ profile }: { profile: Profile }) {
  const [tab, setTab] = useState<'jobs' | 'active' | 'history' | 'ratings' | 'given'>('jobs');
  const [city, setCity] = useState(profile.city);
  const [filter, setFilter] = useState(profile.city);
  const verified = profile.verificationStatus === 'VERIFIED';
  const jobs = useAsync(() => (verified ? Api.jobs(filter || undefined) : Promise.resolve({ items: [] })), [filter, verified]);
  const allocs = useAsync(() => Api.myAllocations(), []);
  const toast = useToast();
  const mine = (allocs.data?.items ?? []).filter(a => a.viewerRole === 'VOLUNTEER');
  const active = mine.filter(a => ['ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY', 'FAILED'].includes(a.status));
  const history = mine.filter(a => !active.includes(a));
  const reload = () => { jobs.reload(); allocs.reload(); };

  return (
    <>
      <PageHeader eyebrow="Volunteer dashboard" title="Deliver warmth"><Rep profile={profile} /></PageHeader>
      <VerificationBanner profile={profile} />
      <div className="mb-8 grid grid-cols-2 gap-3 lg:grid-cols-4">
        <Stat label="Jobs near you" value={jobs.data ? jobs.data.items.length : '—'} icon={<MapPin />} />
        <Stat label="Active deliveries" value={allocs.data ? active.length : '—'} icon={<Truck />} />
        <Stat label="Completed" value={profile.completedDeliveries} icon={<Heart />} />
        <Stat label="Rating" value={profile.rating ?? '—'} hint={`${profile.ratingCount} rating${profile.ratingCount === 1 ? '' : 's'}`} icon={<Star />} />
      </div>
      <Tabs label="Sections" value={tab} onChange={setTab} tabs={[{ id: 'jobs', label: 'Available jobs', count: jobs.data?.items.length }, { id: 'active', label: 'Active', count: active.length }, { id: 'history', label: 'History' }, { id: 'ratings', label: 'Ratings' }, { id: 'given', label: 'Given' }]} />
      <div className="mt-6">
        {tab === 'given' && <GivenTab />}
        {tab === 'jobs' && (!verified ? <EmptyState icon={<Shield size={26} />} title="Verify to see delivery jobs" body="Jobs show only to verified volunteers, to keep donors and recipients safe." action={<Link to="/verification" className="btn-primary">Verify now</Link>} /> : (
          <>
            <form className="glass mb-5 flex flex-wrap gap-2 p-2" onSubmit={e => { e.preventDefault(); setFilter(city.trim()); }}>
              <label className="relative min-w-52 flex-1"><span className="sr-only">City</span><MapPin className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-mist" />
                <input className="input !border-transparent !bg-white/70 pl-10" placeholder="City" value={city} onChange={e => setCity(e.target.value)} /></label>
              <button className="btn-primary">Find jobs</button>
              <button type="button" className="btn-glass" onClick={() => { setCity(''); setFilter(''); }}>All cities</button>
            </form>
            {jobs.loading ? <Loading /> : jobs.error ? <ErrorState message={jobs.error} retry={jobs.reload} /> : !jobs.data?.items.length
              ? <EmptyState icon={<Truck size={26} />} title="No open jobs right now" body={filter ? `Nothing waiting in ${filter}. Try all cities, or check back soon.` : 'Check back soon. New jobs appear when a recipient asks for volunteer delivery.'} />
              : (
                <div className="grid gap-4 md:grid-cols-2">
                  {jobs.data.items.map(j => (
                    <div key={j.id} className="glass p-5">
                      <div className="flex items-center justify-between"><UrgencyBadge urgency={j.urgency} /><span className="text-xs text-mist">{timeAgo(j.createdAt)}</span></div>
                      <h3 className="mt-2 font-display text-xl text-evergreen">{j.itemSummary}</h3>
                      <p className="mt-1 flex items-center gap-1.5 text-sm text-mist"><MapPin size={15} /> {j.pickupCity} → {j.dropCity}</p>
                      <p className="mt-2 text-xs text-mist">Exact addresses and contacts are shared after you accept.</p>
                      <ActionButton label="Accept job" className="btn-primary btn-sm mt-4" title="Accept this delivery?" confirmLabel="Accept job"
                        description="You will see pickup and drop-off details. Please only accept jobs you can complete in the next few days."
                        run={() => Api.acceptJob(j.id)} onDone={() => { toast('Job accepted'); reload(); setTab('active'); }} />
                    </div>
                  ))}
                </div>
              )}
          </>
        ))}
        {tab === 'active' && (allocs.loading ? <Loading /> : allocs.error ? <ErrorState message={allocs.error} retry={allocs.reload} /> :
          <Allocations items={active} onChange={reload} empty={<EmptyState icon={<Truck size={26} />} title="No active deliveries" body="Accept a job to start delivering." />} />)}
        {tab === 'history' && (allocs.loading ? <Loading /> : <Allocations items={history} onChange={reload} empty={<EmptyState title="No deliveries yet" body="Completed deliveries will be listed here." />} />)}
        {tab === 'ratings' && <RatingsList />}
      </div>
    </>
  );
}
