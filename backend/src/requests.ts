import type { Ctx } from './context.ts';
import { deps } from './deps.ts';
import { config } from './config.ts';
import { HttpError, text, optionalText, int, oneOf } from './http.ts';
import { CATEGORIES, URGENCIES, RECEIVING, requestStatusFor } from './domain.ts';
import { get, query, queryAll, batchGet, put, update, transact, buildUpdate, nowIso, withRetry, type Item } from './store.ts';
import { allocateForRequest } from './allocation.ts';
import { normaliseSize } from './matching.ts';
import { notify } from './notify.ts';
import { audit } from './audit.ts';

const ACTIVE = ['PENDING_REVIEW', 'NEEDS_INFO', 'OPEN', 'PARTIALLY_ALLOCATED'];

export const requestView = (r: Item) => ({
  id: r.pk.slice(8), category: r.category, size: r.size, quantity: r.quantity, remaining: r.remaining,
  allocatedQty: r.allocatedQty ?? 0, completedQty: r.completedQty ?? 0, city: r.city, urgency: r.urgency, reason: r.reason,
  receivingMethod: r.receivingMethod, deliveryAddress: r.deliveryAddress, status: r.status, adminNote: r.adminNote,
  lastDecision: r.lastDecision, withdrawn: !!r.withdrawn, createdAt: r.createdAt, updatedAt: r.updatedAt,
});

function readFields(body: any, role: string) {
  const maxQty = role === 'NGO' ? config.requests.maxQuantityNgo : config.requests.maxQuantityIndividual;
  const receivingMethod = oneOf(body.receivingMethod, RECEIVING, 'receiving method');
  const deliveryAddress = optionalText(body.deliveryAddress, 'delivery address', 300);
  if (receivingMethod !== 'SELF_PICKUP' && !deliveryAddress) throw new HttpError(400, 'Please add the address where items should be delivered');
  return {
    category: oneOf(body.category, CATEGORIES, 'category'),
    size: text(body.size, 'size', 20),
    quantity: int(body.quantity, 'quantity', 1, maxQty),
    city: text(body.city, 'city', 60),
    urgency: oneOf(body.urgency, URGENCIES, 'urgency'),
    reason: text(body.reason, 'reason', 1000, 10),
    receivingMethod, deliveryAddress,
  };
}

export async function createRequest(ctx: Ctx, body: any) {
  const me = await ctx.requireRole('NGO', 'INDIVIDUAL');
  const f = readFields(body, me.role);
  const mine = await queryAll({ index: 'gsi2', pk: `OWNER#${me.userId}`, skPrefix: 'REQUEST#' }, 300);
  const active = mine.filter(r => ACTIVE.includes(r.status));
  const limit = me.role === 'NGO' ? config.requests.maxActiveNgo : config.requests.maxActiveIndividual;
  if (active.length >= limit) throw new HttpError(409, `You can have up to ${limit} active requests`);
  if (active.some(r => r.category === f.category && normaliseSize(r.size) === normaliseSize(f.size)))
    throw new HttpError(409, 'You already have an active request for this item and size');

  // Verified NGOs go live immediately; every individual request is reviewed by an admin first.
  const status = me.role === 'NGO' ? 'OPEN' : 'PENDING_REVIEW';
  const now = nowIso();
  const id = deps.id();
  await put({
    pk: `REQUEST#${id}`, gsi1pk: `REQUEST#${status}`, gsi1sk: now, gsi2pk: `OWNER#${me.userId}`, gsi2sk: `REQUEST#${now}`,
    requesterId: me.userId, requesterRole: me.role, ...f, remaining: f.quantity, allocatedQty: 0, completedQty: 0,
    status, createdAt: now, updatedAt: now,
  }, 'attribute_not_exists(pk)');
  if (status === 'OPEN') await allocateForRequest(id);
  const fresh = await get(`REQUEST#${id}`, true);
  return requestView(fresh!);
}

export async function myRequests(ctx: Ctx) {
  const me = await ctx.requireUser();
  const items = await queryAll({ index: 'gsi2', pk: `OWNER#${me.userId}`, skPrefix: 'REQUEST#' }, 200);
  return { items: items.map(requestView) };
}

/** Answers an admin's "needs more information" and puts the request back in the review queue. */
export async function respondToRequest(ctx: Ctx, id: string, body: any) {
  const me = await ctx.requireRole('NGO', 'INDIVIDUAL');
  const r = await get(`REQUEST#${id}`, true);
  if (!r || r.requesterId !== me.userId) throw new HttpError(404, 'Request not found');
  if (r.status !== 'NEEDS_INFO') throw new HttpError(409, 'This request is not waiting for more information');
  const f = readFields({ ...r, ...body }, me.role);
  const updated = await update(r.pk, {
    set: { ...f, remaining: f.quantity, status: 'PENDING_REVIEW', gsi1pk: 'REQUEST#PENDING_REVIEW', updatedAt: nowIso() },
    condition: '#st = :s', names: { '#st': 'status' }, conditionValues: { ':s': 'NEEDS_INFO' },
  });
  return requestView(updated);
}

export async function cancelRequest(ctx: Ctx, id: string) {
  const me = await ctx.requireUser();
  return withRetry(async () => {
    const r = await get(`REQUEST#${id}`, true);
    if (!r || r.requesterId !== me.userId) throw new HttpError(404, 'Request not found');
    if (!ACTIVE.includes(r.status)) throw new HttpError(409, 'This request can no longer be cancelled');
    const total = r.quantity - (r.remaining ?? 0);
    const status = total <= 0 ? 'CANCELLED' : requestStatusFor(total, 0, r.allocatedQty ?? 0, r.completedQty ?? 0);
    await transact([{ Update: buildUpdate(r.pk, {
      set: { status, remaining: 0, quantity: Math.max(total, 0), withdrawn: true, gsi1pk: `REQUEST#${status}`, updatedAt: nowIso() },
      condition: 'remaining = :seen AND #st = :st', names: { '#st': 'status' }, conditionValues: { ':seen': r.remaining, ':st': r.status },
    }) }]);
    return { id, status };
  });
}

export async function adminListRequests(ctx: Ctx, status = 'PENDING_REVIEW') {
  ctx.requireAdmin();
  const s = ['PENDING_REVIEW', 'NEEDS_INFO', 'OPEN', 'PARTIALLY_ALLOCATED', 'FULLY_ALLOCATED', 'COMPLETED', 'REJECTED', 'CANCELLED'].includes(status) ? status : 'PENDING_REVIEW';
  const { items } = await query({ pk: `REQUEST#${s}`, limit: 100, forward: s === 'PENDING_REVIEW' });
  const people = await batchGet(items.map(r => `USER#${r.requesterId}`));
  return {
    items: items.map(r => {
      const u = people.get(`USER#${r.requesterId}`);
      return { ...requestView(r), requester: u ? { displayName: u.displayName, email: u.email, role: u.role, verificationStatus: u.verificationStatus,
        receiptsCompleted: u.receiptsCompleted ?? 0 } : null };
    }),
  };
}

export async function adminDecideRequest(ctx: Ctx, id: string, body: any) {
  ctx.requireAdmin();
  const decision = oneOf(body.decision, ['APPROVE', 'REJECT', 'NEEDS_INFO'] as const, 'decision');
  const note = optionalText(body.note, 'note', 500);
  if (decision !== 'APPROVE' && !note) throw new HttpError(400, 'Please add a note for the requester');
  const status = { APPROVE: 'OPEN', REJECT: 'REJECTED', NEEDS_INFO: 'NEEDS_INFO' }[decision];
  let r: Item;
  try {
    r = await update(`REQUEST#${id}`, {
      set: { status, gsi1pk: `REQUEST#${status}`, adminNote: note, reviewedBy: ctx.userId, updatedAt: nowIso() },
      condition: '#st = :s', names: { '#st': 'status' }, conditionValues: { ':s': 'PENDING_REVIEW' },
    });
  } catch (e: any) {
    if (e?.name === 'ConditionalCheckFailedException') throw new HttpError(409, 'This request is not waiting for review');
    throw e;
  }
  await audit('ADMIN', ctx.userId!, `REQUEST_${decision}`, { requestId: id, note });
  const msg = { OPEN: 'Your request was approved and is now being matched.', REJECTED: 'Your request was not approved.', NEEDS_INFO: 'We need more information about your request.' }[status]!;
  await notify(r.requesterId, 'Request update', note ? `${msg} Note: ${note}` : msg, '/dashboard', 'REQUEST');
  if (status === 'OPEN') await allocateForRequest(id, ctx.userId!);
  return { id, status };
}
