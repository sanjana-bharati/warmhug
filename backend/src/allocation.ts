/**
 * Fair allocation engine.
 *
 * Every allocation is one DynamoDB transaction that (1) decrements the donation's available stock,
 * (2) decrements the request's remaining need, (3) writes the allocation and (4) opens a delivery
 * job when a volunteer is needed. Steps 1 and 2 are conditioned on the exact values just read, so
 * two concurrent runs can never hand out the same items: the loser's transaction is cancelled,
 * it re-reads and re-plans.
 */
import { deps } from './deps.ts';
import { config } from './config.ts';
import { HttpError } from './http.ts';
import { MATCHABLE_DONATION, MATCHABLE_REQUEST, donationPartition, donationStatusFor, requestStatusFor, canTransition } from './domain.ts';
import { batchGet, buildUpdate, get, isConflict, queryAll, transact, update, nowIso } from './store.ts';
import type { Item } from './store.ts';
import { rankForDonation, plan, explain, score, type Candidate, type FairnessBreakdown } from './matching.ts';
import { notify } from './notify.ts';
import { audit } from './audit.ts';
import { firstName } from './profiles.ts';

/** Total units a donation started with; legacy rows without `quantity` are reconstructed. */
export const donationTotal = (d: Item) => d.quantity ?? (d.available ?? 0) + (d.allocatedQty ?? 0) + (d.completedQty ?? 0);

/** `attr = :v`, or `attribute_not_exists(attr)` when the value has never been written. */
export function eqOrMissing(attr: string, placeholder: string, value: unknown, values: Record<string, unknown>) {
  if (value === undefined) return `attribute_not_exists(${attr})`;
  values[placeholder] = value;
  return `${attr} = ${placeholder}`;
}

export const toSupply = (d: Item) => ({ id: d.pk.slice(9), category: d.category, size: d.size, city: d.city, available: d.available ?? 0 });

export function deliveryModeFor(d: Item, r: Item) {
  if (r.receivingMethod === 'DONOR_DROPOFF' && d.fulfilment === 'VOLUNTEER_PICKUP') return 'VOLUNTEER_DELIVERY';
  return r.receivingMethod ?? 'SELF_PICKUP';
}
/** Who physically hands over the items (and therefore holds the handover code). */
export const handingParty = (mode: string) => (mode === 'VOLUNTEER_DELIVERY' ? 'VOLUNTEER' : 'DONOR');

export function recipientLabel(r: Item, profile?: Item) {
  if (r.requesterRole === 'NGO') return profile?.displayName ?? 'Partner NGO';
  return `${firstName(profile?.displayName)} (individual in need)`;
}

interface AllocationMeta {
  fairness?: FairnessBreakdown; match?: number; rank?: number; reason: string;
  source: 'ENGINE' | 'ADMIN'; actor: string; recipientProfile?: Item;
}

/** Writes one allocation atomically. Throws a conflict if stock or need changed since `d`/`r` were read. */
export async function writeAllocation(d: Item, r: Item, quantity: number, meta: AllocationMeta) {
  if (quantity < 1) throw new HttpError(400, 'Quantity must be at least 1');
  if (quantity > (d.available ?? 0)) throw new HttpError(409, 'Not enough items available');
  if (quantity > (r.remaining ?? 0)) throw new HttpError(409, 'More than the request still needs');
  const now = nowIso();
  const id = deps.id();
  const donationId = d.pk.slice(9);
  const requestId = r.pk.slice(8);
  const mode = deliveryModeFor(d, r);

  const total = donationTotal(d);
  const dAvailable = d.available - quantity;
  const dAllocated = (d.allocatedQty ?? 0) + quantity;
  const dStatus = donationStatusFor(total, dAvailable, dAllocated, d.completedQty ?? 0);
  const rAllocated = (r.allocatedQty ?? 0) + quantity;
  const rRemaining = r.remaining - quantity;
  const rStatus = requestStatusFor(r.quantity, rRemaining, rAllocated, r.completedQty ?? 0);
  if (!canTransition('donation', d.status, dStatus) || !canTransition('request', r.status, rStatus))
    throw new HttpError(409, 'This item just changed. Refresh and try again.');

  const dValues: Record<string, unknown> = { ':a': 'AVAILABLE', ':p': 'PARTIALLY_ALLOCATED' };
  const dCond = `available = :seenAvail AND ${eqOrMissing('allocatedQty', ':seenAlloc', d.allocatedQty, dValues)} AND (#st = :a OR #st = :p)`;
  dValues[':seenAvail'] = d.available;
  const rValues: Record<string, unknown> = { ':o': 'OPEN', ':p': 'PARTIALLY_ALLOCATED', ':seenRem': r.remaining };
  const rCond = `remaining = :seenRem AND ${eqOrMissing('allocatedQty', ':seenAlloc', r.allocatedQty, rValues)} AND (#st = :o OR #st = :p)`;

  const allocation: Item = {
    pk: `ALLOCATION#${id}`, id, donationId, requestId, donorId: d.donorId, recipientId: r.requesterId, recipientRole: r.requesterRole,
    quantity, deliveryMode: mode, handingParty: handingParty(mode), status: 'MATCHED',
    timeline: [{ status: 'MATCHED', at: now, by: meta.source === 'ADMIN' ? 'ADMIN' : 'SYSTEM', note: meta.reason }],
    fairness: meta.fairness, matchScore: meta.match, rank: meta.rank, reason: meta.reason, source: meta.source,
    handoverCode: deps.code(), codeAttempts: 0, ratedBy: {}, thankYouSent: false,
    item: { name: d.name, category: d.category, size: d.size, condition: d.condition, city: d.city, imageKey: d.imageKey },
    recipientCity: r.city, urgency: r.urgency, recipientLabel: recipientLabel(r, meta.recipientProfile),
    createdAt: now, updatedAt: now,
    gsi1pk: `PARTY#${d.donorId}`, gsi1sk: `ALLOC#${now}`, gsi2pk: `PARTY#${r.requesterId}`, gsi2sk: `ALLOC#${now}`,
  };
  const items: object[] = [
    { Update: buildUpdate(d.pk, {
      set: { available: dAvailable, allocatedQty: dAllocated, quantity: total, status: dStatus, gsi1pk: donationPartition(dStatus), updatedAt: now },
      raw: ['allocationIds = list_append(if_not_exists(allocationIds, :empty), :aid)'],
      values: { ':empty': [], ':aid': [id], ...dValues }, condition: dCond, names: { '#st': 'status' },
    }) },
    { Update: buildUpdate(r.pk, {
      set: { remaining: rRemaining, allocatedQty: rAllocated, status: rStatus, gsi1pk: `REQUEST#${rStatus}`, updatedAt: now },
      raw: ['allocationIds = list_append(if_not_exists(allocationIds, :empty), :aid)'],
      values: { ':empty': [], ':aid': [id], ...rValues }, condition: rCond, names: { '#st': 'status' },
    }) },
    { Put: { TableName: deps.table, Item: allocation, ConditionExpression: 'attribute_not_exists(pk)' } },
  ];
  if (mode === 'VOLUNTEER_DELIVERY') {
    items.push({ Put: { TableName: deps.table, ConditionExpression: 'attribute_not_exists(pk)', Item: {
      pk: `JOB#${id}`, allocationId: id, status: 'OPEN', city: d.city, pickupCity: d.city, dropCity: r.city,
      itemSummary: `${quantity} × ${d.name}`, category: d.category, quantity, urgency: r.urgency, createdAt: now, updatedAt: now,
      gsi1pk: 'JOBS#OPEN', gsi1sk: `${String(d.city).trim().toLowerCase()}#${now}`,
    } } });
  }
  await transact(items);
  return allocation;
}

async function announce(a: Item) {
  await notify(a.donorId, 'Your donation was matched', `${a.quantity} × ${a.item.name} matched with ${a.recipientLabel} in ${a.recipientCity}.`, '/dashboard', 'MATCH');
  await notify(a.recipientId, 'Items allocated to you', `${a.quantity} × ${a.item.name} has been allocated to your request.`, '/dashboard', 'MATCH');
}

async function candidateRequests(d: Item, exclude: Set<string>) {
  const [open, partial] = await Promise.all([
    queryAll({ pk: 'REQUEST#OPEN', forward: true }, 400),
    queryAll({ pk: 'REQUEST#PARTIALLY_ALLOCATED', forward: true }, 400),
  ]);
  const requests = [...open, ...partial].filter(r =>
    r.requesterId !== d.donorId && !exclude.has(r.pk.slice(8)) && (r.remaining ?? 0) > 0 && MATCHABLE_REQUEST.includes(r.status));
  const profiles = await batchGet(requests.map(r => `USER#${r.requesterId}`));
  const eligible = requests.filter(r => !profiles.get(`USER#${r.requesterId}`)?.suspended);
  return { requests: eligible, profiles };
}

const toCandidate = (r: Item, profile?: Item): Candidate => ({
  id: r.pk.slice(8), category: r.category, size: r.size, city: r.city, remaining: r.remaining, urgency: r.urgency,
  createdAt: r.createdAt, recentReceipts: profile?.recentReceipts ?? [],
});

/**
 * Divides a donation's available stock among compatible requests in fairness order.
 * Returns the allocations made and the ranked decision for every candidate considered.
 */
export async function allocateDonation(donationId: string, opts: { exclude?: Set<string>; actor?: string } = {}) {
  const exclude = new Set(opts.exclude ?? []);
  const made: Item[] = [];
  let d = await get(`DONATION#${donationId}`, true);
  if (!d || !MATCHABLE_DONATION.includes(d.status) || (d.available ?? 0) < 1) return { allocations: made };
  const { requests, profiles } = await candidateRequests(d, exclude);
  const byId = new Map(requests.map(r => [r.pk.slice(8), r]));
  const ranked = rankForDonation(toSupply(d), requests.map(r => toCandidate(r, profiles.get(`USER#${r.requesterId}`))), deps.now());
  if (!ranked.length) return { allocations: made };
  const startAvailable = d.available as number;
  const ranking = plan(startAvailable, ranked);

  // Walk the fairness order. Each request takes what it needs until stock runs out.
  for (const entry of ranked.map((r, i) => ({ ...r, rank: i + 1 }))) {
    let r = byId.get(entry.request.id)!;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (!d || !MATCHABLE_DONATION.includes(d.status) || d.available < 1) break;
      if (!MATCHABLE_REQUEST.includes(r.status) || r.remaining < 1) break;
      const quantity = Math.min(d.available, r.remaining);
      try {
        const a = await writeAllocation(d, r, quantity, {
          fairness: entry.fairness, match: entry.match, rank: entry.rank,
          reason: explain({ ...entry, quantity }, ranked.length), source: 'ENGINE', actor: opts.actor ?? 'SYSTEM',
          recipientProfile: profiles.get(`USER#${r.requesterId}`),
        });
        made.push(a);
        await announce(a);
        d = await get(`DONATION#${donationId}`, true);
        break;
      } catch (e) {
        if (!isConflict(e)) throw e;
        // Lost a race with another writer: re-read both sides and try this request again.
        [d, r] = await Promise.all([get(`DONATION#${donationId}`, true), get(r.pk, true).then(x => x ?? r)]);
      }
    }
    if (!d || d.available < 1) break;
  }
  await recordDecisions(donationId, ranking, made, ranked.length, startAvailable, opts.actor ?? 'SYSTEM');
  return { allocations: made };
}

async function recordDecisions(donationId: string, ranking: ReturnType<typeof plan>, made: Item[], total: number, available: number, actor: string) {
  const got = new Map(made.map(a => [a.requestId, a]));
  const decisions = ranking.slice(0, 25).map(r => {
    const quantity = got.get(r.request.id)?.quantity ?? 0;
    return { requestId: r.request.id, allocationId: got.get(r.request.id)?.id, rank: r.rank, quantity, fairness: r.fairness, explanation: explain({ ...r, quantity }, total) };
  });
  const at = nowIso();
  for (const dcs of decisions) {
    try {
      await update(`REQUEST#${dcs.requestId}`, {
        set: { lastDecision: { donationId, at, rank: dcs.rank, of: total, quantity: dcs.quantity, fairness: dcs.fairness, explanation: dcs.explanation } },
        condition: 'attribute_exists(pk)',
      });
    } catch (e) { if (!isConflict(e)) throw e; }
  }
  await audit('ALLOCATION', actor, 'AUTO_ALLOCATION', { donationId, available, candidates: total, decisions });
}

/** When a request opens, offer it every compatible live donation, best match first. Fairness still decides. */
export async function allocateForRequest(requestId: string, actor = 'SYSTEM') {
  const r = await get(`REQUEST#${requestId}`, true);
  if (!r || !MATCHABLE_REQUEST.includes(r.status)) return { allocations: [] };
  const live = await queryAll({ pk: 'DONATION#AVAILABLE', forward: true }, 400);
  const options = live
    .filter(d => d.donorId !== r.requesterId && (d.available ?? 0) > 0)
    .filter(d => !config.fairness.sameCityOnly || String(d.city).trim().toLowerCase() === String(r.city).trim().toLowerCase())
    .map(d => ({ d, s: score(toSupply(d), toCandidate(r)) }))
    .filter(x => x.s)
    .sort((a, b) => b.s!.score - a.s!.score || String(a.d.createdAt).localeCompare(String(b.d.createdAt)))
    .slice(0, 20);
  const made: Item[] = [];
  for (const { d } of options) {
    const res = await allocateDonation(d.pk.slice(9), { actor });
    made.push(...res.allocations.filter(a => a.requestId === requestId));
    const fresh = await get(`REQUEST#${requestId}`, true);
    if (!fresh || !MATCHABLE_REQUEST.includes(fresh.status) || fresh.remaining < 1) break;
  }
  return { allocations: made };
}

/**
 * Returns an allocation's quantity to the donation and request (cancellation or an admin decision),
 * then lets the engine re-offer the stock to other requests.
 */
export async function releaseAllocation(allocationId: string, reason: string, actor: string, by: string) {
  let released: Item | undefined;
  for (let attempt = 0; attempt < 5 && !released; attempt++) {
    const a = await get(`ALLOCATION#${allocationId}`, true);
    if (!a) throw new HttpError(404, 'Allocation not found');
    if (!canTransition('allocation', a.status, 'CANCELLED') || a.status === 'CANCELLED') throw new HttpError(409, `An allocation that is ${a.status.toLowerCase().replace(/_/g, ' ')} cannot be cancelled`);
    const [d, r] = await Promise.all([get(`DONATION#${a.donationId}`, true), get(`REQUEST#${a.requestId}`, true)]);
    if (!d || !r) throw new HttpError(409, 'Linked records are missing; contact an admin');
    const now = nowIso();
    const q = a.quantity;
    const dTotal = d.withdrawn ? donationTotal(d) - q : donationTotal(d);
    const dAvailable = d.withdrawn ? d.available : d.available + q;
    const dAllocated = d.allocatedQty - q;
    const dStatus = d.withdrawn && dAvailable + dAllocated + (d.completedQty ?? 0) === 0 ? 'CANCELLED'
      : donationStatusFor(dTotal, dAvailable, dAllocated, d.completedQty ?? 0);
    const rWithdrawn = !!r.withdrawn;
    const rTotal = rWithdrawn ? r.quantity - q : r.quantity;
    const rRemaining = rWithdrawn ? r.remaining : r.remaining + q;
    const rAllocated = r.allocatedQty - q;
    const rStatus = rWithdrawn && rRemaining + rAllocated + (r.completedQty ?? 0) === 0 ? 'CANCELLED'
      : requestStatusFor(rTotal, rRemaining, rAllocated, r.completedQty ?? 0);
    const entry = { status: 'CANCELLED', at: now, by, note: reason };
    const items: object[] = [
      { Update: buildUpdate(a.pk, {
        set: { status: 'CANCELLED', updatedAt: now, cancelledBy: by, cancelReason: reason },
        raw: ['timeline = list_append(timeline, :entry)'], values: { ':entry': [entry] },
        condition: '#st = :seen', names: { '#st': 'status' }, conditionValues: { ':seen': a.status },
      }) },
      { Update: buildUpdate(d.pk, {
        set: { available: dAvailable, allocatedQty: dAllocated, quantity: dTotal, status: dStatus, gsi1pk: donationPartition(dStatus), updatedAt: now },
        condition: 'available = :sa AND allocatedQty = :sl', conditionValues: { ':sa': d.available, ':sl': d.allocatedQty },
      }) },
      { Update: buildUpdate(r.pk, {
        set: { remaining: rRemaining, allocatedQty: rAllocated, quantity: rTotal, status: rStatus, gsi1pk: `REQUEST#${rStatus}`, updatedAt: now },
        condition: 'remaining = :sr AND allocatedQty = :sl', conditionValues: { ':sr': r.remaining, ':sl': r.allocatedQty },
      }) },
    ];
    if (a.deliveryMode === 'VOLUNTEER_DELIVERY') {
      items.push({ Update: buildUpdate(`JOB#${a.id}`, {
        set: { status: 'CANCELLED', gsi1pk: 'JOBS#CLOSED', updatedAt: now }, condition: 'attribute_exists(pk)',
      }) });
    }
    try { await transact(items); released = a; }
    catch (e) { if (!isConflict(e)) throw e; }
  }
  if (!released) throw new HttpError(409, 'This allocation keeps changing. Try again in a moment.');
  const a = released;
  await audit('ALLOCATION', actor, 'CANCEL_ALLOCATION', { allocationId, donationId: a.donationId, requestId: a.requestId, quantity: a.quantity, reason, by });
  const msg = `${a.quantity} × ${a.item.name} allocation was cancelled. ${reason}`;
  await notify(a.donorId, 'Allocation cancelled', msg, '/dashboard', 'ALLOCATION');
  await notify(a.recipientId, 'Allocation cancelled', msg, '/dashboard', 'ALLOCATION');
  if (a.volunteerId) await notify(a.volunteerId, 'Delivery cancelled', msg, '/dashboard', 'DELIVERY');
  // Offer the stock to everyone else first; the cancelled request is skipped for this donation.
  await allocateDonation(a.donationId, { exclude: new Set([a.requestId]), actor });
  return { id: allocationId, status: 'CANCELLED' };
}
