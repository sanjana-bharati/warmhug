/**
 * Handover and delivery tracking. Each participant gets a view containing only what they need:
 * addresses and phone numbers appear only for the people doing the handover, only while it is active.
 */
import type { Ctx } from './context.ts';
import { deps } from './deps.ts';
import { config } from './config.ts';
import { HttpError, text, optionalText, oneOf } from './http.ts';
import { ACTIVE_ALLOCATION, canTransition, donationPartition, donationStatusFor, requestStatusFor } from './domain.ts';
import { get, put, query, queryAll, batchGet, update, transact, buildUpdate, isConflict, nowIso, type Item } from './store.ts';
import { donationTotal, releaseAllocation } from './allocation.ts';
import { statsUpdate, addStats } from './stats.ts';
import { notify } from './notify.ts';
import { audit } from './audit.ts';
import { publicProfile, refreshTrust, firstName } from './profiles.ts';

type Party = 'DONOR' | 'RECIPIENT' | 'VOLUNTEER' | 'ADMIN';

export function partyOf(a: Item, userId: string | null, isAdmin = false): Party | null {
  if (!userId) return null;
  if (a.donorId === userId) return 'DONOR';
  if (a.recipientId === userId) return 'RECIPIENT';
  if (a.volunteerId && a.volunteerId === userId) return 'VOLUNTEER';
  return isAdmin ? 'ADMIN' : null;
}

const contact = (p?: Item) => (p ? { name: p.displayName, phone: p.phone ?? null } : null);

/** Builds one allocation as seen by `viewer`. `related` holds donation, request and profile records. */
export async function allocationView(a: Item, viewer: Party, related: Map<string, Item>) {
  const d = related.get(`DONATION#${a.donationId}`);
  const r = related.get(`REQUEST#${a.requestId}`);
  const donor = related.get(`USER#${a.donorId}`);
  const recipient = related.get(`USER#${a.recipientId}`);
  const volunteer = a.volunteerId ? related.get(`USER#${a.volunteerId}`) : undefined;
  const active = ['ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY', 'FAILED'].includes(a.status);
  const mode = a.deliveryMode;
  const handover: Record<string, unknown> = {};
  if (active) {
    if ((viewer === 'VOLUNTEER' || viewer === 'ADMIN') && mode === 'VOLUNTEER_DELIVERY') {
      handover.pickupAddress = d?.pickupAddress ?? null; handover.donorContact = contact(donor);
      handover.dropAddress = r?.deliveryAddress ?? null; handover.recipientContact = contact(recipient);
    }
    if (viewer === 'DONOR' && mode === 'DONOR_DROPOFF') { handover.dropAddress = r?.deliveryAddress ?? null; handover.recipientContact = contact(recipient); }
    if (viewer === 'RECIPIENT' && mode === 'SELF_PICKUP') { handover.pickupAddress = d?.pickupAddress ?? null; handover.donorContact = contact(donor); }
    if (viewer === 'DONOR' && mode === 'SELF_PICKUP') handover.recipientContact = contact(recipient);
    if (viewer === 'RECIPIENT' && mode === 'DONOR_DROPOFF') handover.donorContact = contact(donor);
    if ((viewer === 'DONOR' || viewer === 'RECIPIENT') && volunteer) handover.volunteerContact = contact(volunteer);
  }
  const holdsCode = (a.handingParty === viewer) || viewer === 'ADMIN';
  return {
    id: a.id, viewerRole: viewer, status: a.status, quantity: a.quantity, deliveryMode: mode, handingParty: a.handingParty,
    item: { ...a.item, imageKey: undefined, imageUrl: a.item?.imageKey ? await deps.signGet(a.item.imageKey) : null },
    donationId: a.donationId, requestId: a.requestId, recipientLabel: a.recipientLabel, recipientCity: a.recipientCity, urgency: a.urgency,
    donor: publicProfile(donor), volunteer: volunteer ? publicProfile(volunteer) : null,
    recipient: viewer === 'ADMIN' ? publicProfile(recipient) : { displayName: a.recipientLabel, role: a.recipientRole },
    timeline: a.timeline ?? [], reason: a.reason, fairness: a.fairness, matchScore: a.matchScore, rank: a.rank, source: a.source,
    handoverCode: holdsCode && ACTIVE_ALLOCATION.includes(a.status) ? a.handoverCode : undefined,
    handover, issue: a.issue ?? null, createdAt: a.createdAt, updatedAt: a.updatedAt, completedAt: a.completedAt,
    ratingsGiven: Object.keys(a.ratedBy ?? {}), thankYouSent: !!a.thankYouSent,
    canRate: a.status === 'COMPLETED' ? rateTargets(a, viewer).filter(t => !(a.ratedBy ?? {})[`${viewer}:${t}`]) : [],
    canThank: a.status === 'COMPLETED' && viewer === 'RECIPIENT' && !a.thankYouSent,
  };
}

export function rateTargets(a: Item, viewer: Party): ('DONOR' | 'VOLUNTEER')[] {
  if (viewer === 'RECIPIENT') return a.volunteerId ? ['DONOR', 'VOLUNTEER'] : ['DONOR'];
  if (viewer === 'DONOR' && a.volunteerId) return ['VOLUNTEER'];
  return [];
}

export async function loadRelated(allocations: Item[]) {
  return batchGet(allocations.flatMap(a => [`DONATION#${a.donationId}`, `REQUEST#${a.requestId}`, `USER#${a.donorId}`, `USER#${a.recipientId}`,
    ...(a.volunteerId ? [`USER#${a.volunteerId}`] : [])]));
}

export async function myAllocations(ctx: Ctx) {
  const me = await ctx.requireUser();
  const [asDonor, asRecipient, jobs] = await Promise.all([
    queryAll({ pk: `PARTY#${me.userId}`, skPrefix: 'ALLOC#' }, 200),
    queryAll({ index: 'gsi2', pk: `PARTY#${me.userId}`, skPrefix: 'ALLOC#' }, 200),
    queryAll({ index: 'gsi2', pk: `PARTY#${me.userId}`, skPrefix: 'JOB#' }, 200),
  ]);
  const jobAllocs = jobs.length ? [...(await batchGet(jobs.map(j => `ALLOCATION#${j.allocationId}`))).values()] : [];
  const all = new Map<string, Item>();
  for (const a of [...asDonor, ...asRecipient, ...jobAllocs]) all.set(a.pk, a);
  const list = [...all.values()].filter(a => partyOf(a, me.userId));
  const related = await loadRelated(list);
  const items = await Promise.all(list.map(a => allocationView(a, partyOf(a, me.userId)!, related)));
  items.sort((x, y) => String(y.updatedAt).localeCompare(String(x.updatedAt)));
  return { items };
}

async function loadFor(ctx: Ctx, id: string) {
  await ctx.requireUser();
  const a = await get(`ALLOCATION#${id}`, true);
  if (!a) throw new HttpError(404, 'Allocation not found');
  const party = partyOf(a, ctx.userId);
  if (!party) throw new HttpError(404, 'Allocation not found');
  return { a, party };
}

const entry = (status: string, by: string, note?: string) => ({ status, at: nowIso(), by, ...(note ? { note } : {}) });

async function advance(a: Item, to: string, by: string, note?: string, extra: Record<string, unknown> = {}) {
  if (!canTransition('allocation', a.status, to)) throw new HttpError(409, `Cannot move from ${a.status} to ${to}`);
  try {
    return await update(a.pk, {
      set: { status: to, updatedAt: nowIso(), ...extra },
      raw: ['timeline = list_append(timeline, :entry)'], values: { ':entry': [entry(to, by, note)] },
      condition: '#st = :seen', names: { '#st': 'status' }, conditionValues: { ':seen': a.status },
    });
  } catch (e) {
    if (isConflict(e)) throw new HttpError(409, 'This delivery was just updated. Refresh and try again.');
    throw e;
  }
}

/** Timeline steps a participant can take: accept, arrange handover, on the way. */
export async function updateStatus(ctx: Ctx, id: string, body: any) {
  const { a, party } = await loadFor(ctx, id);
  const to = oneOf(body.status, ['ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY'] as const, 'status');
  const note = optionalText(body.note, 'note', 300);
  const mode = a.deliveryMode;
  const volunteerMode = mode === 'VOLUNTEER_DELIVERY';
  const allowed =
    to === 'ACCEPTED' ? party === 'DONOR' && !volunteerMode
    : to === 'HANDOVER_ARRANGED' ? (volunteerMode ? party === 'VOLUNTEER' : party === 'DONOR' || party === 'RECIPIENT')
    : (mode === 'DONOR_DROPOFF' && party === 'DONOR') || (volunteerMode && party === 'VOLUNTEER') || (mode === 'SELF_PICKUP' && party === 'RECIPIENT');
  if (!allowed) throw new HttpError(403, 'You cannot make this update for this delivery');
  if (to === 'HANDOVER_ARRANGED' && !note) throw new HttpError(400, 'Add when and where the handover will happen');
  const updated = await advance(a, to, party, note);
  const label = { ACCEPTED: 'accepted', HANDOVER_ARRANGED: 'handover arranged', ON_THE_WAY: 'on the way' }[to];
  for (const uid of [a.donorId, a.recipientId, a.volunteerId].filter(u => u && u !== ctx.userId))
    await notify(uid, 'Delivery update', `${a.quantity} × ${a.item.name}: ${label}${note ? ` — ${note}` : ''}.`, '/dashboard', 'DELIVERY');
  return { id, status: updated.status };
}

/** The recipient confirms receipt with the code shown to whoever hands the items over. */
export async function confirmHandover(ctx: Ctx, id: string, body: any) {
  const { a, party } = await loadFor(ctx, id);
  if (party !== 'RECIPIENT') throw new HttpError(403, 'Only the recipient can confirm receipt');
  if (!['ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY'].includes(a.status)) throw new HttpError(409, 'This delivery is not ready to be confirmed yet');
  if ((a.codeAttempts ?? 0) >= config.delivery.maxCodeAttempts) throw new HttpError(423, 'Too many wrong codes. An admin has been asked to help.');
  const code = text(body.code, 'handover code', 6, 6);
  if (code !== a.handoverCode) {
    const next = await update(a.pk, { add: { codeAttempts: 1 } });
    if ((next.codeAttempts ?? 0) >= config.delivery.maxCodeAttempts) await openIssue(next, 'CODE_LOCKED', 'Handover code entered wrongly too many times', 'SYSTEM');
    throw new HttpError(400, 'That code does not match. Ask the person handing over the items for their code.');
  }
  await complete(a, ctx.userId!);
  return { id, status: 'COMPLETED' };
}

/** Atomically closes the allocation and moves quantities from "allocated" to "completed". */
async function complete(a0: Item, by: string) {
  let a = a0;
  let donationFinished = false;
  for (let attempt = 0; ; attempt++) {
    const [d, r] = await Promise.all([get(`DONATION#${a.donationId}`, true), get(`REQUEST#${a.requestId}`, true)]);
    if (!d || !r) throw new HttpError(409, 'Linked records are missing; contact an admin');
    const q = a.quantity;
    const now = nowIso();
    const dAlloc = d.allocatedQty - q, dDone = (d.completedQty ?? 0) + q;
    const dStatus = donationStatusFor(donationTotal(d), d.available, dAlloc, dDone);
    const rAlloc = r.allocatedQty - q, rDone = (r.completedQty ?? 0) + q;
    const rStatus = requestStatusFor(r.quantity, r.remaining, rAlloc, rDone);
    donationFinished = dStatus === 'COMPLETED' && d.status !== 'COMPLETED';
    const items: object[] = [
      { Update: buildUpdate(a.pk, {
        set: { status: 'COMPLETED', completedAt: now, updatedAt: now },
        raw: ['timeline = list_append(timeline, :entries)'], values: { ':entries': [entry('RECEIVED', 'RECIPIENT'), entry('COMPLETED', 'SYSTEM')] },
        condition: '#st = :seen', names: { '#st': 'status' }, conditionValues: { ':seen': a.status },
      }) },
      { Update: buildUpdate(d.pk, {
        set: { allocatedQty: dAlloc, completedQty: dDone, status: dStatus, gsi1pk: donationPartition(dStatus), updatedAt: now },
        condition: 'allocatedQty = :sl AND available = :sa', conditionValues: { ':sl': d.allocatedQty, ':sa': d.available },
      }) },
      { Update: buildUpdate(r.pk, {
        set: { allocatedQty: rAlloc, completedQty: rDone, status: rStatus, gsi1pk: `REQUEST#${rStatus}`, updatedAt: now },
        condition: 'allocatedQty = :sl AND remaining = :sr', conditionValues: { ':sl': r.allocatedQty, ':sr': r.remaining },
      }) },
      { Update: statsUpdate({ essentialsDistributed: q, allocationsCompleted: 1, ...(donationFinished ? { donationsCompleted: 1 } : {}),
        ...(a.volunteerId ? { volunteerDeliveries: 1 } : {}) }) },
    ];
    if (a.deliveryMode === 'VOLUNTEER_DELIVERY') items.push({ Update: buildUpdate(`JOB#${a.id}`, {
      set: { status: 'COMPLETED', gsi1pk: 'JOBS#CLOSED', updatedAt: now }, condition: 'attribute_exists(pk)' }) });
    try { await transact(items); break; }
    catch (e) {
      if (!isConflict(e) || attempt >= 4) throw isConflict(e) ? new HttpError(409, 'Please try again in a moment') : e;
      a = (await get(a.pk, true))!;
      if (!['ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY'].includes(a.status)) throw new HttpError(409, 'This delivery was already updated');
    }
  }
  // Reputation and impact counters follow the completed handover.
  const recipient = await get(`USER#${a.recipientId}`, true);
  if (recipient) {
    const recent = [...(recipient.recentReceipts ?? []), nowIso()].slice(-20);
    const after = await update(recipient.pk, { add: { receiptsCompleted: 1 }, set: { recentReceipts: recent } });
    if (after.receiptsCompleted === 1) await addStats({ recipientsHelped: 1, ...(recipient.role === 'NGO' ? { ngosSupported: 1 } : {}) });
  }
  await update(`USER#${a.donorId}`, { add: { completedDonations: 1 } });
  await refreshTrust(a.donorId);
  if (a.volunteerId) { await update(`USER#${a.volunteerId}`, { add: { completedDeliveries: 1 } }); await refreshTrust(a.volunteerId); }
  await refreshTrust(a.recipientId);
  const msg = `${a.quantity} × ${a.item.name} reached ${a.recipientLabel}. Thank you for sharing warmth!`;
  await notify(a.donorId, 'Handover complete', msg, '/dashboard', 'COMPLETED');
  if (a.volunteerId) await notify(a.volunteerId, 'Delivery complete', msg, '/dashboard', 'COMPLETED');
  await audit('ALLOCATION', by, 'COMPLETED', { allocationId: a.id, quantity: a.quantity });
}

async function openIssue(a: Item, type: string, note: string, by: string) {
  const now = nowIso();
  await put({ pk: `ISSUE#${a.id}`, gsi1pk: 'ISSUE#OPEN', gsi1sk: now, allocationId: a.id, type, note, reportedBy: by, createdAt: now, status: 'OPEN' });
  await update(a.pk, { set: { issue: { type, note, by, at: now, open: true } } });
}

/** No-show, failed handover or other problem: the delivery is paused and an admin is asked to resolve it. */
export async function reportProblem(ctx: Ctx, id: string, body: any) {
  const { a, party } = await loadFor(ctx, id);
  if (!ACTIVE_ALLOCATION.includes(a.status)) throw new HttpError(409, 'This delivery is not active');
  const type = oneOf(body.type, ['NO_SHOW', 'FAILED_HANDOVER', 'OTHER'] as const, 'problem type');
  const note = text(body.note, 'description', 500, 3);
  const updated = await advance(a, 'FAILED', party, `${type.replace('_', ' ').toLowerCase()}: ${note}`);
  await openIssue(updated, type, note, party);
  for (const uid of [a.donorId, a.recipientId, a.volunteerId].filter(u => u && u !== ctx.userId))
    await notify(uid, 'Delivery problem reported', `${a.item.name}: ${note}. Our team will follow up.`, '/dashboard', 'DELIVERY');
  return { id, status: 'FAILED' };
}

export async function cancelAllocation(ctx: Ctx, id: string, body: any) {
  const { a, party } = await loadFor(ctx, id);
  if (party !== 'DONOR' && party !== 'RECIPIENT') throw new HttpError(403, 'Only the donor or recipient can cancel');
  if (!['MATCHED', 'ACCEPTED', 'HANDOVER_ARRANGED'].includes(a.status)) throw new HttpError(409, 'This delivery can no longer be cancelled; report a problem instead');
  const reason = text(body.reason, 'reason', 300, 3);
  return releaseAllocation(id, reason, ctx.userId!, party);
}

/* -------------------------------- Volunteer jobs -------------------------------- */

const jobView = (j: Item) => ({
  id: j.allocationId, status: j.status, city: j.city, pickupCity: j.pickupCity, dropCity: j.dropCity,
  itemSummary: j.itemSummary, category: j.category, quantity: j.quantity, urgency: j.urgency, createdAt: j.createdAt,
});

export async function openJobs(ctx: Ctx, event: any) {
  await ctx.requireRole('VOLUNTEER');
  const city = String(event.queryStringParameters?.city ?? '').trim().toLowerCase().slice(0, 60);
  const items = await queryAll({ pk: 'JOBS#OPEN', skPrefix: city ? `${city}#` : undefined, forward: true }, 200);
  return { items: items.map(jobView) };
}

export async function acceptJob(ctx: Ctx, id: string) {
  const me = await ctx.requireRole('VOLUNTEER');
  const [job, a] = await Promise.all([get(`JOB#${id}`, true), get(`ALLOCATION#${id}`, true)]);
  if (!job || !a) throw new HttpError(404, 'Job not found');
  if (a.donorId === me.userId || a.recipientId === me.userId) throw new HttpError(409, 'You cannot deliver your own donation or request');
  if (job.status !== 'OPEN' || a.status !== 'MATCHED') throw new HttpError(409, 'Another volunteer already accepted this job');
  const now = nowIso();
  try {
    // Both writes are conditional: exactly one volunteer can win a job.
    await transact([
      { Update: buildUpdate(job.pk, {
        set: { status: 'ASSIGNED', volunteerId: me.userId, gsi1pk: 'JOBS#ASSIGNED', gsi2pk: `PARTY#${me.userId}`, gsi2sk: `JOB#${now}`, updatedAt: now },
        condition: '#st = :open', names: { '#st': 'status' }, conditionValues: { ':open': 'OPEN' },
      }) },
      { Update: buildUpdate(a.pk, {
        set: { status: 'ACCEPTED', volunteerId: me.userId, updatedAt: now },
        raw: ['timeline = list_append(timeline, :entry)'], values: { ':entry': [entry('ACCEPTED', 'VOLUNTEER', `Accepted by volunteer ${firstName(me.displayName)}`)] },
        condition: '#st = :m', names: { '#st': 'status' }, conditionValues: { ':m': 'MATCHED' },
      }) },
    ]);
  } catch (e) {
    if (isConflict(e)) throw new HttpError(409, 'Another volunteer already accepted this job');
    throw e;
  }
  const msg = `Volunteer ${firstName(me.displayName)} will deliver ${a.quantity} × ${a.item.name}.`;
  await notify(a.donorId, 'Volunteer assigned', msg, '/dashboard', 'DELIVERY');
  await notify(a.recipientId, 'Volunteer assigned', msg, '/dashboard', 'DELIVERY');
  return { id, status: 'ACCEPTED' };
}

/** A volunteer hands a job back; it returns to the open job board for someone else. */
export async function releaseJob(ctx: Ctx, id: string, body: any) {
  const me = await ctx.requireRole('VOLUNTEER');
  const reason = text(body.reason, 'reason', 300, 3);
  const a = await get(`ALLOCATION#${id}`, true);
  if (!a || a.volunteerId !== me.userId) throw new HttpError(404, 'Job not found');
  if (!['ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY'].includes(a.status)) throw new HttpError(409, 'This job cannot be released now');
  await reopenJob(a, `Released by volunteer: ${reason}`, 'VOLUNTEER');
  for (const uid of [a.donorId, a.recipientId]) await notify(uid, 'Finding a new volunteer', `${a.item.name}: the volunteer had to step back. We are finding another.`, '/dashboard', 'DELIVERY');
  return { id, status: 'MATCHED' };
}

export async function reopenJob(a: Item, note: string, by: string) {
  const now = nowIso();
  try {
    await transact([
      { Update: buildUpdate(a.pk, {
        set: { status: 'MATCHED', updatedAt: now, codeAttempts: 0, issue: null }, remove: ['volunteerId'],
        raw: ['timeline = list_append(timeline, :entry)'], values: { ':entry': [entry('MATCHED', by, note)] },
        condition: '#st = :seen', names: { '#st': 'status' }, conditionValues: { ':seen': a.status },
      }) },
      { Update: buildUpdate(`JOB#${a.id}`, {
        set: { status: 'OPEN', gsi1pk: 'JOBS#OPEN', gsi1sk: `${String(a.item.city).trim().toLowerCase()}#${now}`, updatedAt: now },
        remove: ['volunteerId', 'gsi2pk', 'gsi2sk'], condition: 'attribute_exists(pk)',
      }) },
    ]);
  } catch (e) {
    if (isConflict(e)) throw new HttpError(409, 'This delivery was just updated. Refresh and try again.');
    throw e;
  }
}

/** Admin resolution of failed deliveries: reopen for another attempt (and a new volunteer) or cancel. */
export async function resolveIssue(ctx: Ctx, id: string, body: any) {
  ctx.requireAdmin();
  const action = oneOf(body.action, ['REOPEN', 'CANCEL', 'CLOSE'] as const, 'action');
  const note = text(body.note, 'note', 500, 3);
  const a = await get(`ALLOCATION#${id}`, true);
  if (!a) throw new HttpError(404, 'Allocation not found');
  if (action === 'REOPEN') {
    if (a.deliveryMode === 'VOLUNTEER_DELIVERY') await reopenJob(a, `Admin reopened: ${note}`, 'ADMIN');
    else await advance(a, 'MATCHED', 'ADMIN', `Admin reopened: ${note}`, { codeAttempts: 0, issue: null });
  } else if (action === 'CANCEL') {
    await releaseAllocation(id, `Cancelled by admin: ${note}`, ctx.userId!, 'ADMIN');
  } else {
    await update(a.pk, { set: { issue: null, codeAttempts: 0 } });
  }
  try {
    await update(`ISSUE#${id}`, { set: { status: 'RESOLVED', gsi1pk: 'ISSUE#RESOLVED', resolution: action, resolutionNote: note, resolvedBy: ctx.userId, resolvedAt: nowIso() }, condition: 'attribute_exists(pk)' });
  } catch (e) { if (!isConflict(e)) throw e; }
  await audit('ADMIN', ctx.userId!, `ISSUE_${action}`, { allocationId: id, note });
  for (const uid of [a.donorId, a.recipientId, a.volunteerId].filter(Boolean))
    await notify(uid, 'Delivery issue resolved', `${a.item.name}: ${note}`, '/dashboard', 'DELIVERY');
  return { id, action };
}

export async function adminIssues(ctx: Ctx) {
  ctx.requireAdmin();
  const { items } = await query({ pk: 'ISSUE#OPEN', limit: 100, forward: true });
  const allocs = await batchGet(items.map(i => `ALLOCATION#${i.allocationId}`));
  const list = [...allocs.values()];
  const related = await loadRelated(list);
  return {
    items: await Promise.all(items.map(async i => ({
      issueId: i.allocationId, type: i.type, note: i.note, reportedBy: i.reportedBy, createdAt: i.createdAt,
      allocation: allocs.get(`ALLOCATION#${i.allocationId}`) ? await allocationView(allocs.get(`ALLOCATION#${i.allocationId}`)!, 'ADMIN', related) : null,
    }))),
  };
}
