import { useState } from 'react';
import { Api } from '../api';
import { useAsync } from '../hooks';
import { Alert, Box, Flag, Gift, Heart, Shield, Sparkle, Truck, Users } from '../icons';
import { ActionButton, EmptyState, ErrorState, Loading, Notice, PageHeader, Spinner, Stat, StatusBadge, Tabs, TierBadge, UrgencyBadge, fmtDate, fmtDateTime, timeAgo } from '../ui';
import AllocationCard from '../components/AllocationCard';
import { categoryLabel } from '../types';

type Tab = 'overview' | 'verifications' | 'donations' | 'requests' | 'reports' | 'deliveries' | 'allocation' | 'users';

export default function Admin() {
  const [tab, setTab] = useState<Tab>('overview');
  const overview = useAsync(() => Api.overview(), [tab]);
  const q = overview.data?.queues;
  return (
    <>
      <PageHeader eyebrow="Admin" title="Platform console">Every action here calls the live backend and is recorded in the audit log.</PageHeader>
      <Tabs label="Admin sections" value={tab} onChange={setTab} tabs={[
        { id: 'overview', label: 'Overview' },
        { id: 'verifications', label: 'Verifications', count: q?.pendingVerifications },
        { id: 'donations', label: 'Donations', count: q?.pendingDonations },
        { id: 'requests', label: 'Requests', count: q?.pendingRequests },
        { id: 'reports', label: 'Reports', count: q?.openReports },
        { id: 'deliveries', label: 'Delivery issues', count: q?.openIssues },
        { id: 'allocation', label: 'Allocation' },
        { id: 'users', label: 'Users' },
      ]} />
      <div className="mt-6">
        {tab === 'overview' && <Overview state={overview} go={setTab} />}
        {tab === 'verifications' && <Verifications />}
        {tab === 'donations' && <Donations />}
        {tab === 'requests' && <Requests />}
        {tab === 'reports' && <Reports />}
        {tab === 'deliveries' && <Issues />}
        {tab === 'allocation' && <Allocation />}
        {tab === 'users' && <UsersTab />}
      </div>
    </>
  );
}

function Overview({ state, go }: { state: ReturnType<typeof useAsync<Awaited<ReturnType<typeof Api.overview>>>>; go: (t: Tab) => void }) {
  if (state.loading && !state.data) return <Loading />;
  if (state.error) return <ErrorState message={state.error} retry={state.reload} />;
  const d = state.data!;
  const queues: [Tab, string, number, React.ReactNode][] = [
    ['verifications', 'Pending verifications', d.queues.pendingVerifications, <Shield key="s" />],
    ['donations', 'Donations to review', d.queues.pendingDonations, <Gift key="g" />],
    ['requests', 'Individual requests', d.queues.pendingRequests, <Heart key="h" />],
    ['reports', 'Open reports', d.queues.openReports, <Flag key="f" />],
    ['deliveries', 'Delivery issues', d.queues.openIssues, <Alert key="a" />],
  ];
  return (
    <div className="space-y-8">
      <section>
        <h2 className="mb-3 font-display text-2xl text-evergreen">Needs attention</h2>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          {queues.map(([t, label, n, icon]) => (
            <button key={t} onClick={() => go(t)} className={`glass cursor-pointer p-5 text-left transition hover:-translate-y-0.5 ${n ? 'ring-2 ring-gold/60' : ''}`}>
              <div className="flex items-center justify-between text-mist"><span className="text-xs font-semibold uppercase tracking-wider">{label}</span>{icon}</div>
              <div className="mt-2 font-display text-3xl text-evergreen">{n}</div>
            </button>
          ))}
        </div>
      </section>
      <section>
        <h2 className="mb-3 font-display text-2xl text-evergreen">Live platform</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Live donations" value={d.live.liveDonations} icon={<Box />} />
          <Stat label="Open requests" value={d.live.openRequests} icon={<Heart />} />
          <Stat label="Open delivery jobs" value={d.queues.openJobs} icon={<Truck />} />
          <Stat label="Recipients helped" value={d.impact.recipientsHelped} icon={<Users />} />
        </div>
      </section>
      <section>
        <h2 className="mb-3 font-display text-2xl text-evergreen">Impact (from completed records)</h2>
        <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          <Stat label="Items donated" value={d.impact.itemsDonated} hint="Approved for listing" />
          <Stat label="Essentials distributed" value={d.impact.essentialsDistributed} hint="Confirmed with handover codes" />
          <Stat label="Donations completed" value={d.impact.donationsCompleted} />
          <Stat label="NGOs supported" value={d.impact.ngosSupported} />
          <Stat label="Volunteer deliveries" value={d.impact.volunteerDeliveries} />
          <Stat label="Handovers completed" value={d.impact.allocationsCompleted} />
        </div>
      </section>
    </div>
  );
}

const FLAG: Record<string, [string, string]> = {
  CLEAR: ['AI: consistent', 'bg-pine/15 text-evergreen'], REVIEW: ['AI: needs review', 'bg-gold/35 text-evergreen-deep'],
  FLAGGED: ['AI: flagged', 'bg-cranberry/12 text-cranberry'], AI_UNAVAILABLE: ['AI unavailable', 'bg-white/80 text-mist'],
};

function Verifications() {
  const [status, setStatus] = useState('PENDING');
  const { data, error, loading, reload } = useAsync(() => Api.verifications(status), [status]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">{['PENDING', 'NEEDS_INFO', 'VERIFIED', 'REJECTED'].map(s => <button key={s} className="chip" aria-pressed={status === s} onClick={() => setStatus(s)}><StatusBadge status={s} /></button>)}</div>
      <Notice>AI checks only flag visible inconsistencies. They do not prove identity or document authenticity. Document links expire after 5 minutes.</Notice>
      {loading ? <Loading /> : error ? <ErrorState message={error} retry={reload} /> : !data?.items.length ? <EmptyState icon={<Shield size={26} />} title="Queue is clear" body="No verifications in this state." /> : data.items.map(v => (
        <article key={v.userId} className="glass p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2"><span className="badge bg-evergreen text-snow">{v.role}</span><StatusBadge status={v.status} /><span className={`badge ${FLAG[v.flag]?.[1]}`}>{FLAG[v.flag]?.[0]}</span></div>
              <h3 className="mt-2 font-display text-xl text-evergreen">{v.user?.displayName ?? v.userId}</h3>
              <p className="text-sm text-mist">{v.user?.email} · {v.user?.city} · submitted {timeAgo(v.submittedAt)}</p>
            </div>
            {v.ai.confidence !== null && <div className="text-right"><p className="text-xs text-mist">AI consistency</p><p className="font-display text-2xl text-evergreen">{Math.round((v.ai.confidence ?? 0) * 100)}%</p></div>}
          </div>
          <dl className="mt-4 grid gap-2 sm:grid-cols-2">
            {Object.entries(v.details).map(([k, val]) => (
              <div key={k} className="panel px-3 py-2 text-sm"><dt className="text-xs text-mist">{k.replace(/([A-Z])/g, ' $1').toLowerCase()}</dt><dd className="whitespace-pre-wrap break-words">{String(val)}</dd></div>
            ))}
          </dl>
          {(v.ai.issues.length > 0 || v.ai.summary) && (
            <div className="mt-3 rounded-2xl bg-gold/15 p-3 text-sm"><p className="flex items-center gap-1.5 font-semibold text-evergreen"><Sparkle size={15} /> AI notes</p>
              {v.ai.summary && <p className="mt-1">{v.ai.summary}</p>}{v.ai.issues.length > 0 && <ul className="mt-1 list-disc pl-5">{v.ai.issues.map(i => <li key={i}>{i}</li>)}</ul>}</div>
          )}
          <div className="mt-3 flex flex-wrap gap-2">{v.documents.map((u, i) => <a key={u} href={u} target="_blank" rel="noreferrer noopener" className="btn-glass btn-sm">Open document {i + 1}</a>)}</div>
          {v.note && <p className="mt-3 text-sm text-mist">Last note: {v.note}</p>}
          {v.status === 'PENDING' && (
            <div className="mt-4 flex flex-wrap gap-2 border-t border-evergreen/10 pt-4">
              <ActionButton label="Approve" className="btn-primary btn-sm" title={`Approve ${v.user?.displayName ?? 'this user'}?`} confirmLabel="Approve"
                fields={[{ name: 'note', label: 'Note' }]} run={x => Api.decideVerification(v.userId, 'APPROVE', x.note || undefined)} success="Verified" onDone={reload} />
              <ActionButton label="Request more info" title="What else do you need?" confirmLabel="Send request"
                fields={[{ name: 'note', label: 'Message to the applicant', type: 'textarea', required: true }]} run={x => Api.decideVerification(v.userId, 'NEEDS_INFO', x.note)} success="Request sent" onDone={reload} />
              <ActionButton label="Reject" className="btn-danger btn-sm" title="Reject this verification?" tone="danger" confirmLabel="Reject"
                fields={[{ name: 'note', label: 'Reason (shared with the applicant)', type: 'textarea', required: true }]} run={x => Api.decideVerification(v.userId, 'REJECT', x.note)} success="Rejected" onDone={reload} />
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

function Donations() {
  const { data, error, loading, reload } = useAsync(() => Api.pendingDonations(), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={reload} />;
  if (!data?.items.length) return <EmptyState icon={<Gift size={26} />} title="No donations waiting" body="New and flagged donations appear here for review." />;
  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {data.items.map(d => (
        <article key={d.id} className="glass overflow-hidden p-0">
          {d.imageUrl && <img src={d.imageUrl} alt={d.name} className="h-56 w-full object-cover" />}
          <div className="space-y-3 p-5">
            <div className="flex flex-wrap items-center gap-2"><StatusBadge status={d.status} />{d.donor && <TierBadge tier={d.donor.trustTier} />}{(d.donor?.openReports ?? 0) > 0 && <span className="badge bg-cranberry/12 text-cranberry">{d.donor!.openReports} open report(s)</span>}</div>
            <h3 className="font-display text-xl text-evergreen">{d.quantity} × {d.name}</h3>
            <p className="text-sm text-mist">{categoryLabel(d.category)} · size {d.size} · {d.condition} · {d.city}</p>
            <p className="text-sm">{d.description}</p>
            <p className="text-xs text-mist">Donor: {d.donor?.displayName} ({d.donor?.email}) · {fmtDate(d.createdAt)}</p>
            {d.review?.reasons?.length ? <Notice tone="warning">Review because: {d.review.reasons.join(' · ')}</Notice> : null}
            {d.aiSuggestion && <p className="rounded-2xl bg-ice/50 p-3 text-xs"><b>AI saw:</b> {d.aiSuggestion.itemName} ({categoryLabel(d.aiSuggestion.category)}, {d.aiSuggestion.colour}) · {d.aiSuggestion.confidence} confidence{d.aiSuggestion.isWinterItem ? '' : ' · not sure it is winter clothing'}</p>}
            <div className="flex flex-wrap gap-2 pt-1">
              <ActionButton label="Approve & list" className="btn-primary btn-sm" title="Approve this donation?" description="It goes live and the fair-allocation engine runs immediately." confirmLabel="Approve"
                fields={[{ name: 'note', label: 'Note' }]} run={x => Api.reviewDonation(d.id, true, x.note || undefined)} success="Donation approved" onDone={reload} />
              <ActionButton label="Reject" className="btn-danger btn-sm" title="Reject this donation?" tone="danger" confirmLabel="Reject"
                fields={[{ name: 'note', label: 'Reason (shared with the donor)', type: 'textarea', required: true }]} run={x => Api.reviewDonation(d.id, false, x.note)} success="Donation rejected" onDone={reload} />
            </div>
          </div>
        </article>
      ))}
    </div>
  );
}

function Requests() {
  const [status, setStatus] = useState('PENDING_REVIEW');
  const { data, error, loading, reload } = useAsync(() => Api.adminRequests(status), [status]);
  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">{['PENDING_REVIEW', 'NEEDS_INFO', 'OPEN', 'PARTIALLY_ALLOCATED', 'FULLY_ALLOCATED', 'COMPLETED', 'REJECTED'].map(s => <button key={s} className="chip" aria-pressed={status === s} onClick={() => setStatus(s)}><StatusBadge status={s} /></button>)}</div>
      {loading ? <Loading /> : error ? <ErrorState message={error} retry={reload} /> : !data?.items.length ? <EmptyState icon={<Heart size={26} />} title="Nothing here" body="No requests in this state." /> : data.items.map(r => (
        <article key={r.id} className="glass p-5">
          <div className="flex flex-wrap items-center gap-2"><StatusBadge status={r.status} /><UrgencyBadge urgency={r.urgency} /><span className="badge bg-white/80 text-evergreen">{r.requester?.role}</span></div>
          <h3 className="mt-2 font-display text-xl text-evergreen">{r.quantity} × {categoryLabel(r.category)} · size {r.size} · {r.city}</h3>
          <p className="text-sm text-mist">{r.requester?.displayName} ({r.requester?.email}) · {r.requester?.receiptsCompleted ?? 0} previous receipts · {timeAgo(r.createdAt)}</p>
          <p className="mt-3 whitespace-pre-wrap rounded-2xl bg-white/60 p-3 text-sm">{r.reason}</p>
          {r.lastDecision && <p className="mt-2 text-xs text-mist">{r.lastDecision.explanation}</p>}
          {r.status === 'PENDING_REVIEW' && (
            <div className="mt-4 flex flex-wrap gap-2">
              <ActionButton label="Approve" className="btn-primary btn-sm" title="Approve this request?" description="It opens for matching immediately." confirmLabel="Approve"
                fields={[{ name: 'note', label: 'Note' }]} run={x => Api.decideRequest(r.id, 'APPROVE', x.note || undefined)} success="Request approved" onDone={reload} />
              <ActionButton label="Request more info" title="Ask the requester" confirmLabel="Send"
                fields={[{ name: 'note', label: 'Question', type: 'textarea', required: true }]} run={x => Api.decideRequest(r.id, 'NEEDS_INFO', x.note)} success="Sent" onDone={reload} />
              <ActionButton label="Reject" className="btn-danger btn-sm" tone="danger" title="Reject this request?" confirmLabel="Reject"
                fields={[{ name: 'note', label: 'Reason (shared kindly with the requester)', type: 'textarea', required: true }]} run={x => Api.decideRequest(r.id, 'REJECT', x.note)} success="Rejected" onDone={reload} />
            </div>
          )}
        </article>
      ))}
    </div>
  );
}

function Reports() {
  const { data, error, loading, reload } = useAsync(() => Api.reports(), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={reload} />;
  if (!data?.items.length) return <EmptyState icon={<Flag size={26} />} title="No open reports" body="Reports about donations, notes, ratings and deliveries appear here." />;
  return (
    <div className="space-y-4">
      {data.items.map(r => (
        <article key={r.id} className="glass p-5">
          <div className="flex flex-wrap items-center gap-2"><span className="badge bg-cranberry/12 text-cranberry">{r.targetType}</span><span className="text-xs text-mist">{timeAgo(r.createdAt)}</span></div>
          <p className="mt-2 text-sm"><b>Reason:</b> {r.reason}</p>
          {r.content != null && <pre className="mt-2 overflow-x-auto whitespace-pre-wrap rounded-2xl bg-white/60 p-3 text-xs">{typeof r.content === 'string' ? r.content : JSON.stringify(r.content, null, 2)}</pre>}
          {r.targetUser && <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">Reported user: <b>{r.targetUser.displayName}</b> ({r.targetUser.email}) <TierBadge tier={r.targetUser.trustTier} /> {r.targetUser.openReports} open · {r.targetUser.suspended ? 'suspended' : 'active'}</p>}
          <div className="mt-4">
            <ActionButton label="Resolve report" className="btn-primary btn-sm" title="Resolve this report" confirmLabel="Apply"
              fields={[{ name: 'action', label: 'Action', type: 'select', options: [
                { value: 'DISMISS', label: 'Dismiss: no issue found' }, { value: 'RESOLVE', label: 'Resolved: no account action' },
                { value: 'HIDE_CONTENT', label: 'Hide the content' }, { value: 'DEMOTE', label: 'Demote trust (cap at Verified)' }, { value: 'SUSPEND', label: 'Suspend the account' }] },
              { name: 'note', label: 'Note (shared with affected users for moderation actions)', type: 'textarea', required: true }]}
              run={x => Api.resolveReport(r.id, x.action, x.note)} success="Report resolved" onDone={reload} />
          </div>
        </article>
      ))}
    </div>
  );
}

function Issues() {
  const { data, error, loading, reload } = useAsync(() => Api.issues(), []);
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={reload} />;
  if (!data?.items.length) return <EmptyState icon={<Truck size={26} />} title="No delivery problems" body="No-shows, failed handovers and code lockouts appear here." />;
  return (
    <div className="space-y-6">
      {data.items.map(i => (
        <div key={i.issueId} className="space-y-3">
          <Notice tone="error"><b>{i.type.replace(/_/g, ' ').toLowerCase()}</b> reported by {i.reportedBy.toLowerCase()} {timeAgo(i.createdAt)}: {i.note}</Notice>
          {i.allocation && <AllocationCard a={i.allocation} onChange={reload} />}
          <div className="flex flex-wrap gap-2">
            <ActionButton label="Reopen for another attempt" className="btn-primary btn-sm" title="Reopen this delivery?" description="Volunteer deliveries return to the job board for reassignment; others return to Matched." confirmLabel="Reopen"
              fields={[{ name: 'note', label: 'Note to participants', type: 'textarea', required: true }]} run={x => Api.resolveIssue(i.issueId, 'REOPEN', x.note)} success="Delivery reopened" onDone={reload} />
            <ActionButton label="Cancel & re-allocate stock" className="btn-danger btn-sm" tone="danger" title="Cancel this allocation?" description="Items return to the donation and are offered to the next fairest request." confirmLabel="Cancel allocation"
              fields={[{ name: 'note', label: 'Reason', type: 'textarea', required: true }]} run={x => Api.resolveIssue(i.issueId, 'CANCEL', x.note)} success="Allocation cancelled" onDone={reload} />
            <ActionButton label="Close (handled offline)" title="Close this issue?" description="Clears the flag and resets the code-attempt counter." confirmLabel="Close issue"
              fields={[{ name: 'note', label: 'What happened', type: 'textarea', required: true }]} run={x => Api.resolveIssue(i.issueId, 'CLOSE', x.note)} success="Issue closed" onDone={reload} />
          </div>
        </div>
      ))}
    </div>
  );
}

function Allocation() {
  const board = useAsync(() => Api.allocationBoard(), []);
  const history = useAsync(() => Api.allocationHistory(), []);
  const reload = () => { board.reload(); history.reload(); };
  const [form, setForm] = useState({ donationId: '', requestId: '', quantity: '1', reason: '' });
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ tone: 'error' | 'success'; text: string } | null>(null);

  const override = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setMsg(null);
    try { await Api.manualAllocate({ ...form, quantity: Number(form.quantity) }); setMsg({ tone: 'success', text: 'Manual allocation recorded.' }); setForm({ donationId: '', requestId: '', quantity: '1', reason: '' }); reload(); }
    catch (x: any) { setMsg({ tone: 'error', text: x.message }); }
    setBusy(false);
  };

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_1.1fr]">
      <section className="space-y-4">
        <div className="glass-strong p-5">
          <h2 className="font-display text-2xl text-evergreen">Override allocation</h2>
          <p className="mt-1 text-sm text-mist">Allocate stock to a specific request. A reason is required and recorded in the audit log. To undo an automatic allocation, use Override in the history.</p>
          {board.loading ? <Loading /> : board.error ? <ErrorState message={board.error} retry={board.reload} /> : (
            <form onSubmit={override} className="mt-4 space-y-3">
              <label className="block"><span className="field-label">Donation</span>
                <select className="input" required value={form.donationId} onChange={e => setForm({ ...form, donationId: e.target.value })}>
                  <option value="">Choose live stock…</option>
                  {board.data!.donations.map(d => <option key={d.id} value={d.id}>{d.name} · {categoryLabel(d.category)} {d.size} · {d.city} · {d.available} left</option>)}
                </select></label>
              <label className="block"><span className="field-label">Request</span>
                <select className="input" required value={form.requestId} onChange={e => setForm({ ...form, requestId: e.target.value })}>
                  <option value="">Choose an open request…</option>
                  {board.data!.requests.map(r => <option key={r.id} value={r.id}>{r.requesterRole} · {categoryLabel(r.category)} {r.size} · {r.city} · needs {r.remaining} · {r.urgency.toLowerCase()}</option>)}
                </select></label>
              <label className="block"><span className="field-label">Quantity</span><input className="input" type="number" min={1} max={500} required value={form.quantity} onChange={e => setForm({ ...form, quantity: e.target.value })} /></label>
              <label className="block"><span className="field-label">Reason</span><textarea className="input min-h-20" required minLength={5} value={form.reason} onChange={e => setForm({ ...form, reason: e.target.value })} /></label>
              {msg && <Notice tone={msg.tone}>{msg.text}</Notice>}
              <button className="btn-primary" disabled={busy}>{busy && <Spinner />}Allocate</button>
            </form>
          )}
        </div>
      </section>
      <section>
        <h2 className="mb-3 font-display text-2xl text-evergreen">Allocation history</h2>
        {history.loading ? <Loading /> : history.error ? <ErrorState message={history.error} retry={history.reload} /> : !history.data?.allocation.length ? <EmptyState title="No allocation decisions yet" /> : (
          <ol className="space-y-3">
            {history.data.allocation.map(h => (
              <li key={h.id} className="glass p-4 text-sm">
                <div className="flex flex-wrap items-center justify-between gap-2"><span className="badge bg-evergreen text-snow">{h.action.replace(/_/g, ' ').toLowerCase()}</span><span className="text-xs text-mist">{fmtDateTime(h.createdAt)}</span></div>
                {h.action === 'AUTO_ALLOCATION' ? (
                  <div className="mt-2">
                    <p className="text-xs text-mist">Donation {h.details.donationId} · {h.details.available} available · {h.details.candidates} candidate request(s)</p>
                    <ul className="mt-2 space-y-1">
                      {h.details.decisions.map((dcs: any) => (
                        <li key={dcs.requestId} className={`flex flex-wrap items-center gap-2 rounded-xl px-3 py-1.5 text-xs ${dcs.quantity ? 'bg-pine/10' : 'bg-white/60'}`}>
                          <span className="flex-1">#{dcs.rank} · fairness {dcs.fairness.total} · {dcs.quantity ? `got ${dcs.quantity}` : 'not allocated'} <span className="text-mist">· request {dcs.requestId.slice(0, 8)}</span></span>
                          {dcs.allocationId && (
                            <ActionButton label="Override" className="btn-link !text-xs" title="Cancel this allocation?" tone="danger" confirmLabel="Cancel allocation"
                              description="If the delivery has not started, the items return to the donation and are offered to the next fairest request."
                              fields={[{ name: 'reason', label: 'Reason', type: 'textarea', required: true }]} run={x => Api.adminCancelAllocation(dcs.allocationId, x.reason)} success="Allocation cancelled" onDone={reload} />
                          )}
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : <pre className="mt-2 overflow-x-auto whitespace-pre-wrap text-xs text-mist">{JSON.stringify(h.details, null, 1)}</pre>}
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}

function UsersTab() {
  const [cursor, setCursor] = useState<string>();
  const { data, error, loading, reload } = useAsync(() => Api.users(cursor), [cursor]);
  if (loading) return <Loading />;
  if (error) return <ErrorState message={error} retry={reload} />;
  if (!data?.items.length) return <EmptyState icon={<Users size={26} />} title="No users yet" />;
  return (
    <div className="panel overflow-x-auto">
      <table className="w-full min-w-[760px] text-left text-sm">
        <thead className="text-xs uppercase tracking-wider text-mist"><tr><th className="px-4 py-3">User</th><th className="px-4 py-3">Role</th><th className="px-4 py-3">Status</th><th className="px-4 py-3">Trust</th><th className="px-4 py-3">Activity</th><th className="px-4 py-3"><span className="sr-only">Actions</span></th></tr></thead>
        <tbody className="divide-y divide-evergreen/8">
          {data.items.map(u => (
            <tr key={u.userId} className="align-top">
              <td className="px-4 py-3"><b className="text-evergreen">{u.displayName}</b><br /><span className="text-xs text-mist">{u.email} · {u.city} · joined {fmtDate(u.createdAt)}</span></td>
              <td className="px-4 py-3">{u.role}</td>
              <td className="px-4 py-3"><StatusBadge status={u.verificationStatus} />{u.suspended && <span className="badge ml-1 bg-cranberry/12 text-cranberry">Suspended</span>}</td>
              <td className="px-4 py-3"><TierBadge tier={u.trustTier} />{u.trustLocked && <span className="block text-xs text-mist">Locked by admin</span>}{u.openReports > 0 && <span className="block text-xs text-cranberry">{u.openReports} open report(s)</span>}</td>
              <td className="px-4 py-3 text-xs text-mist">{u.completedDonations} donated · {u.completedDeliveries} delivered · {u.receiptsCompleted} received{u.rating !== null ? ` · ★ ${u.rating}` : ''}</td>
              <td className="px-4 py-3">
                <ActionButton label="Moderate" title={`Moderate ${u.displayName}`} confirmLabel="Apply"
                  fields={[{ name: 'action', label: 'Action', type: 'select', options: [
                    ...(u.suspended ? [{ value: 'UNSUSPEND', label: 'Reinstate account' }] : [{ value: 'SUSPEND', label: 'Suspend account' }]),
                    ...(u.trustLocked ? [{ value: 'RESTORE_TRUST', label: 'Lift trust cap' }] : [{ value: 'DEMOTE', label: 'Cap trust at Verified' }])] },
                  { name: 'note', label: 'Reason (shared with the user)', type: 'textarea', required: true }]}
                  run={x => Api.moderateUser(u.userId, x.action, x.note)} success="User updated" onDone={reload} />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {data.cursor && <div className="p-4 text-center"><button className="btn-glass" onClick={() => setCursor(data.cursor)}>Next page</button></div>}
    </div>
  );
}
