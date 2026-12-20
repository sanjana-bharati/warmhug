/** Ratings, private thank-you notes and reports — all tied to real, completed transactions. */
import type { Ctx } from './context.ts';
import { deps } from './deps.ts';
import { HttpError, text, optionalText, int, oneOf } from './http.ts';
import { get, put, query, queryAll, update, transact, buildUpdate, isConflict, nowIso, type Item } from './store.ts';
import { partyOf, rateTargets } from './delivery.ts';
import { refreshTrust } from './profiles.ts';
import { notify } from './notify.ts';
import { audit } from './audit.ts';

export async function rate(ctx: Ctx, id: string, body: any) {
  await ctx.requireUser();
  const a = await get(`ALLOCATION#${id}`, true);
  const party = a && partyOf(a, ctx.userId);
  if (!a || !party || party === 'ADMIN') throw new HttpError(404, 'Delivery not found');
  if (a.status !== 'COMPLETED') throw new HttpError(409, 'You can rate once the handover is completed');
  const target = oneOf(body.target, ['DONOR', 'VOLUNTEER'] as const, 'who you are rating');
  if (!rateTargets(a, party).includes(target)) throw new HttpError(403, 'You cannot rate this person for this delivery');
  const stars = int(body.score, 'rating', 1, 5);
  const comment = optionalText(body.comment, 'comment', 500);
  const rateeId = target === 'DONOR' ? a.donorId : a.volunteerId;
  const key = `${party}:${target}`;
  const now = nowIso();
  try {
    // Deterministic key + attribute_not_exists: a second rating for the same pair is impossible.
    await transact([
      { Put: { TableName: deps.table, ConditionExpression: 'attribute_not_exists(pk)', Item: {
        pk: `RATING#${a.id}#${ctx.userId}#${target}`, allocationId: a.id, raterId: ctx.userId, raterRole: party, rateeId, target,
        score: stars, comment, itemName: a.item.name, createdAt: now, gsi1pk: `PARTY#${rateeId}`, gsi1sk: `RATING#${now}`,
      } } },
      { Update: buildUpdate(a.pk, { raw: ['ratedBy.#k = :t'], names: { '#k': key, '#st': 'status' }, values: { ':t': now }, condition: '#st = :c', conditionValues: { ':c': 'COMPLETED' } }) },
      { Update: buildUpdate(`USER#${rateeId}`, { add: { ratingSum: stars, ratingCount: 1 }, condition: 'attribute_exists(pk)' }) },
    ]);
  } catch (e) {
    if (isConflict(e)) throw new HttpError(409, 'You have already rated this person for this delivery');
    throw e;
  }
  await refreshTrust(rateeId);
  await notify(rateeId, 'You received a rating', `${stars}★ for ${a.item.name}${comment ? `: “${comment}”` : ''}`, '/dashboard', 'RATING');
  return { allocationId: a.id, target, score: stars };
}

export async function myRatings(ctx: Ctx) {
  const me = await ctx.requireUser();
  const items = await queryAll({ pk: `PARTY#${me.userId}`, skPrefix: 'RATING#' }, 100);
  return { items: items.filter(r => !r.hidden).map(r => ({ id: r.pk, score: r.score, comment: r.comment, raterRole: r.raterRole, target: r.target, itemName: r.itemName, createdAt: r.createdAt })) };
}

export async function sendThankYou(ctx: Ctx, id: string, body: any) {
  await ctx.requireUser();
  const a = await get(`ALLOCATION#${id}`, true);
  if (!a || partyOf(a, ctx.userId) !== 'RECIPIENT') throw new HttpError(404, 'Delivery not found');
  if (a.status !== 'COMPLETED') throw new HttpError(409, 'You can send a note once you have received the items');
  const message = text(body.message, 'message', 1000, 2);
  const now = nowIso();
  try {
    await transact([
      { Put: { TableName: deps.table, ConditionExpression: 'attribute_not_exists(pk)', Item: {
        pk: `NOTE#${a.id}`, allocationId: a.id, donorId: a.donorId, recipientId: a.recipientId, recipientLabel: a.recipientLabel,
        itemName: a.item.name, message, hidden: false, createdAt: now,
        gsi1pk: `PARTY#${a.donorId}`, gsi1sk: `NOTE#${now}`, gsi2pk: `PARTY#${a.recipientId}`, gsi2sk: `NOTE#${now}`,
      } } },
      { Update: buildUpdate(a.pk, { set: { thankYouSent: true } }) },
    ]);
  } catch (e) {
    if (isConflict(e)) throw new HttpError(409, 'You already sent a thank-you note for this delivery');
    throw e;
  }
  await notify(a.donorId, 'A thank-you note for you', `${a.recipientLabel} wrote to thank you for ${a.item.name}.`, '/dashboard', 'THANKS');
  return { allocationId: a.id };
}

/** Notes are visible only to the donor who received them and the recipient who wrote them (and admins via reports). */
export async function myNotes(ctx: Ctx) {
  const me = await ctx.requireUser();
  const [received, sent] = await Promise.all([
    queryAll({ pk: `PARTY#${me.userId}`, skPrefix: 'NOTE#' }, 100),
    queryAll({ index: 'gsi2', pk: `PARTY#${me.userId}`, skPrefix: 'NOTE#' }, 100),
  ]);
  const view = (n: Item, direction: 'received' | 'sent') => ({ id: n.allocationId, direction, message: n.hidden ? null : n.message, hidden: !!n.hidden,
    from: n.recipientLabel, itemName: n.itemName, createdAt: n.createdAt });
  return { items: [...received.map(n => view(n, 'received')), ...sent.map(n => view(n, 'sent'))].sort((x, y) => y.createdAt.localeCompare(x.createdAt)) };
}

const REPORT_TYPES = ['DONATION', 'NOTE', 'ALLOCATION', 'RATING'] as const;

export async function createReport(ctx: Ctx, body: any) {
  const me = await ctx.requireUser();
  const targetType = oneOf(body.targetType, REPORT_TYPES, 'report type');
  const targetId = text(body.targetId, 'target', 200);
  const reason = text(body.reason, 'reason', 1000, 5);
  let targetUserId: string | undefined;
  if (targetType === 'DONATION') {
    const d = await get(`DONATION#${targetId}`);
    if (!d) throw new HttpError(404, 'Donation not found');
    targetUserId = d.donorId;
  } else if (targetType === 'NOTE') {
    const n = await get(`NOTE#${targetId}`);
    if (!n || (n.donorId !== me.userId && n.recipientId !== me.userId)) throw new HttpError(404, 'Note not found');
    targetUserId = n.donorId === me.userId ? n.recipientId : n.donorId;
  } else if (targetType === 'ALLOCATION') {
    const a = await get(`ALLOCATION#${targetId}`);
    if (!a || !partyOf(a, me.userId)) throw new HttpError(404, 'Delivery not found');
    const against = oneOf(body.against, ['DONOR', 'RECIPIENT', 'VOLUNTEER'] as const, 'who you are reporting');
    targetUserId = { DONOR: a.donorId, RECIPIENT: a.recipientId, VOLUNTEER: a.volunteerId }[against];
    if (!targetUserId || targetUserId === me.userId) throw new HttpError(400, 'Choose another participant to report');
  } else {
    const r = await get(targetId.startsWith('RATING#') ? targetId : `RATING#${targetId}`);
    if (!r || r.rateeId !== me.userId) throw new HttpError(404, 'Rating not found');
    targetUserId = r.raterId;
  }
  const now = nowIso();
  try {
    await put({
      pk: `REPORT#${targetType}#${targetId}#${me.userId}`, gsi1pk: 'REPORT#OPEN', gsi1sk: now, reporterId: me.userId,
      targetType, targetId, targetUserId, reason, status: 'OPEN', createdAt: now,
    }, 'attribute_not_exists(pk)');
  } catch (e) {
    if (isConflict(e)) throw new HttpError(409, 'You already reported this');
    throw e;
  }
  if (targetUserId) { await update(`USER#${targetUserId}`, { add: { openReports: 1 } }); await refreshTrust(targetUserId); }
  return { status: 'OPEN' };
}

export async function adminReports(ctx: Ctx) {
  ctx.requireAdmin();
  const { items } = await query({ pk: 'REPORT#OPEN', limit: 100, forward: true });
  return {
    items: await Promise.all(items.map(async r => {
      const target = r.targetUserId ? await get(`USER#${r.targetUserId}`) : undefined;
      let content: unknown = null;
      if (r.targetType === 'NOTE') content = (await get(`NOTE#${r.targetId}`))?.message;
      if (r.targetType === 'RATING') { const x = await get(r.targetId.startsWith('RATING#') ? r.targetId : `RATING#${r.targetId}`); content = x && { score: x.score, comment: x.comment }; }
      if (r.targetType === 'DONATION') { const d = await get(`DONATION#${r.targetId}`); content = d && { name: d.name, status: d.status, description: d.description }; }
      return { id: r.pk, targetType: r.targetType, targetId: r.targetId, reason: r.reason, createdAt: r.createdAt, content,
        targetUser: target ? { userId: target.userId, displayName: target.displayName, email: target.email, role: target.role,
          trustTier: target.trustTier, openReports: target.openReports ?? 0, suspended: !!target.suspended } : null };
    })),
  };
}

const ACTIONS = ['DISMISS', 'RESOLVE', 'HIDE_CONTENT', 'DEMOTE', 'SUSPEND'] as const;

export async function resolveReport(ctx: Ctx, body: any) {
  ctx.requireAdmin();
  const id = text(body.id, 'report', 400);
  const action = oneOf(body.action, ACTIONS, 'action');
  const note = text(body.note, 'note', 500, 3);
  const r = await get(id, true);
  if (!r || !id.startsWith('REPORT#') || r.status !== 'OPEN') throw new HttpError(409, 'This report is already closed');
  await update(r.pk, {
    set: { status: action === 'DISMISS' ? 'DISMISSED' : 'RESOLVED', gsi1pk: `REPORT#${action === 'DISMISS' ? 'DISMISSED' : 'RESOLVED'}`,
      action, note, resolvedBy: ctx.userId, resolvedAt: nowIso() },
    condition: '#st = :o', names: { '#st': 'status' }, conditionValues: { ':o': 'OPEN' },
  });
  const uid = r.targetUserId;
  if (uid) await update(`USER#${uid}`, { add: { openReports: -1 } });
  if (action === 'HIDE_CONTENT') await hideContent(r);
  if (uid && action === 'DEMOTE') await update(`USER#${uid}`, { set: { trustLocked: true } });
  if (uid && action === 'SUSPEND') await update(`USER#${uid}`, { set: { suspended: true, suspendedReason: note } });
  if (uid) await refreshTrust(uid);
  await audit('ADMIN', ctx.userId!, `REPORT_${action}`, { reportId: id, targetUserId: uid, note });
  await notify(r.reporterId, 'Your report was reviewed', `Thank you. Outcome: ${action.toLowerCase().replace('_', ' ')}.`, '/dashboard', 'MODERATION');
  if (uid && ['DEMOTE', 'SUSPEND', 'HIDE_CONTENT'].includes(action)) await notify(uid, 'Moderation update', note, '/dashboard', 'MODERATION');
  return { id, action };
}

async function hideContent(r: Item) {
  if (r.targetType === 'NOTE') await update(`NOTE#${r.targetId}`, { set: { hidden: true } });
  if (r.targetType === 'RATING') {
    const pk = r.targetId.startsWith('RATING#') ? r.targetId : `RATING#${r.targetId}`;
    const rating = await get(pk, true);
    if (rating && !rating.hidden) {
      await update(pk, { set: { hidden: true } });
      await update(`USER#${rating.rateeId}`, { add: { ratingSum: -rating.score, ratingCount: -1 } });
      await refreshTrust(rating.rateeId);
    }
  }
  if (r.targetType === 'DONATION') {
    const d = await get(`DONATION#${r.targetId}`, true);
    if (d && ['PENDING', 'AVAILABLE', 'PARTIALLY_ALLOCATED'].includes(d.status)) {
      const total = (d.quantity ?? d.available) - (d.available ?? 0);
      const status = total <= 0 ? 'CANCELLED' : (d.allocatedQty ?? 0) > 0 ? 'FULLY_ALLOCATED' : 'COMPLETED';
      await update(d.pk, { set: { status, available: 0, quantity: total, withdrawn: true, gsi1pk: `DONATION#${status}`, moderated: true } });
    }
  }
}
