import type { Ctx } from './context.ts';
import { HttpError, text, int, oneOf } from './http.ts';
import { count, get, query, update, batchGet, nowIso } from './store.ts';
import { MATCHABLE_DONATION, MATCHABLE_REQUEST } from './domain.ts';
import { writeAllocation, releaseAllocation } from './allocation.ts';
import { impact } from './stats.ts';
import { refreshTrust, ownProfile } from './profiles.ts';
import { notify } from './notify.ts';
import { audit } from './audit.ts';

export async function overview(ctx: Ctx) {
  ctx.requireAdmin();
  const [pendingVerifications, pendingRequests, pendingDonations, openReports, openIssues, openJobs, liveDonations, openRequests, stats] = await Promise.all([
    count('gsi1', 'VERIFICATION#PENDING'), count('gsi1', 'REQUEST#PENDING_REVIEW'), count('gsi1', 'DONATION#PENDING'),
    count('gsi1', 'REPORT#OPEN'), count('gsi1', 'ISSUE#OPEN'), count('gsi1', 'JOBS#OPEN'),
    count('gsi1', 'DONATION#AVAILABLE'), count('gsi1', 'REQUEST#OPEN'), impact(),
  ]);
  return { queues: { pendingVerifications, pendingRequests, pendingDonations, openReports, openIssues, openJobs }, live: { liveDonations, openRequests }, impact: stats };
}

export async function listUsers(ctx: Ctx, event: any) {
  ctx.requireAdmin();
  const cursor = event.queryStringParameters?.cursor ? JSON.parse(Buffer.from(event.queryStringParameters.cursor, 'base64url').toString()) : undefined;
  const page = await query({ index: 'gsi2', pk: 'USERS', limit: 50, cursor });
  return {
    items: page.items.map(p => ({ ...ownProfile(p, false), openReports: p.openReports ?? 0, trustLocked: !!p.trustLocked })),
    cursor: page.cursor && Buffer.from(JSON.stringify(page.cursor)).toString('base64url'),
  };
}

export async function moderateUser(ctx: Ctx, userId: string, body: any) {
  ctx.requireAdmin();
  const action = oneOf(body.action, ['SUSPEND', 'UNSUSPEND', 'DEMOTE', 'RESTORE_TRUST'] as const, 'action');
  const note = text(body.note, 'reason', 500, 3);
  const p = await get(`USER#${userId}`, true);
  if (!p) throw new HttpError(404, 'User not found');
  const set = { SUSPEND: { suspended: true, suspendedReason: note }, UNSUSPEND: { suspended: false, suspendedReason: null },
    DEMOTE: { trustLocked: true }, RESTORE_TRUST: { trustLocked: false } }[action];
  await update(p.pk, { set: { ...set, updatedAt: nowIso() } });
  await refreshTrust(userId);
  await audit('ADMIN', ctx.userId!, `USER_${action}`, { userId, note });
  await notify(userId, 'Account update', `${action === 'SUSPEND' ? 'Your account was suspended' : action === 'UNSUSPEND' ? 'Your account was reinstated' : 'Your trust level changed'}: ${note}`, '/dashboard', 'MODERATION');
  return { userId, action };
}

export async function allocationHistory(ctx: Ctx) {
  ctx.requireAdmin();
  const [alloc, admin] = await Promise.all([query({ pk: 'AUDIT#ALLOCATION', limit: 60 }), query({ pk: 'AUDIT#ADMIN', limit: 60 })]);
  const view = (x: any) => ({ id: x.pk, kind: x.kind, actor: x.actor, action: x.action, details: x.details, createdAt: x.createdAt });
  return { allocation: alloc.items.map(view), admin: admin.items.map(view) };
}

/** Admin override: allocate a specific quantity of a donation to a specific request, with a recorded reason. */
export async function manualAllocate(ctx: Ctx, body: any) {
  ctx.requireAdmin();
  const donationId = text(body.donationId, 'donation', 80);
  const requestId = text(body.requestId, 'request', 80);
  const quantity = int(body.quantity, 'quantity', 1, 500);
  const reason = text(body.reason, 'reason', 500, 5);
  const [d, r] = await Promise.all([get(`DONATION#${donationId}`, true), get(`REQUEST#${requestId}`, true)]);
  if (!d || !MATCHABLE_DONATION.includes(d.status)) throw new HttpError(409, 'That donation has no available stock');
  if (!r || !MATCHABLE_REQUEST.includes(r.status)) throw new HttpError(409, 'That request is not open');
  const people = await batchGet([`USER#${r.requesterId}`]);
  const a = await writeAllocation(d, r, quantity, { reason: `Admin override: ${reason}`, source: 'ADMIN', actor: ctx.userId!, recipientProfile: people.get(`USER#${r.requesterId}`) })
    .catch(e => { if (['TransactionCanceledException'].includes(e?.name)) throw new HttpError(409, 'Stock or need changed. Refresh and try again.'); throw e; });
  await audit('ALLOCATION', ctx.userId!, 'ADMIN_ALLOCATION', { donationId, requestId, quantity, reason, allocationId: a.id });
  await notify(a.donorId, 'Your donation was matched', `${quantity} × ${a.item.name} matched with ${a.recipientLabel}.`, '/dashboard', 'MATCH');
  await notify(a.recipientId, 'Items allocated to you', `${quantity} × ${a.item.name} has been allocated to your request.`, '/dashboard', 'MATCH');
  return { id: a.id, status: a.status };
}

export async function adminCancelAllocation(ctx: Ctx, id: string, body: any) {
  ctx.requireAdmin();
  const reason = text(body.reason, 'reason', 500, 5);
  return releaseAllocation(id, `Admin override: ${reason}`, ctx.userId!, 'ADMIN');
}

/** Live stock and open needs, so an admin can choose override targets. */
export async function allocationBoard(ctx: Ctx) {
  ctx.requireAdmin();
  const [d, r1, r2] = await Promise.all([
    query({ pk: 'DONATION#AVAILABLE', limit: 100 }), query({ pk: 'REQUEST#OPEN', limit: 100 }), query({ pk: 'REQUEST#PARTIALLY_ALLOCATED', limit: 100 }),
  ]);
  return {
    donations: d.items.filter(x => x.available > 0).map(x => ({ id: x.pk.slice(9), name: x.name, category: x.category, size: x.size, city: x.city, available: x.available })),
    requests: [...r1.items, ...r2.items].map(x => ({ id: x.pk.slice(8), category: x.category, size: x.size, city: x.city, remaining: x.remaining, urgency: x.urgency,
      requesterRole: x.requesterRole, createdAt: x.createdAt, lastDecision: x.lastDecision })),
  };
}
