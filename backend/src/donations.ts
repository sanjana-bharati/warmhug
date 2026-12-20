import type { Ctx } from './context.ts';
import { deps } from './deps.ts';
import { config } from './config.ts';
import { HttpError, text, optionalText, int, oneOf } from './http.ts';
import { CATEGORIES, CONDITIONS, FULFILMENT, donationPartition, donationStatusFor } from './domain.ts';
import { get, query, batchGet, update, transact, buildUpdate, nowIso, withRetry, type Item } from './store.ts';
import { ownImageKey, storedRecognition } from './ai.ts';
import { allocateDonation, donationTotal } from './allocation.ts';
import { notify } from './notify.ts';
import { audit } from './audit.ts';
import { addStats } from './stats.ts';
import { publicProfile } from './profiles.ts';

/** Public marketplace card: an allow-list, so private fields (address, donor id, review notes) never leak. */
export async function card(d: Item, donor?: Item) {
  return {
    id: d.pk.slice(9), name: d.name, category: d.category, size: d.size, condition: d.condition, city: d.city,
    description: d.description, colour: d.colour, available: d.available ?? 0, quantity: donationTotal(d),
    status: d.status === 'CLAIMED' ? 'FULLY_ALLOCATED' : d.status, fulfilment: d.fulfilment ?? 'DROPOFF',
    availabilityNote: d.availabilityNote, createdAt: d.createdAt,
    donorTrust: donor?.trustTier ?? 'NEW',
    imageUrl: d.imageKey ? await deps.signGet(d.imageKey) : null,
  };
}

/** The donor's own view adds private and progress fields. */
async function ownCard(d: Item) {
  return {
    ...(await card(d)), allocatedQty: d.allocatedQty ?? 0, completedQty: d.completedQty ?? 0,
    pickupAddress: d.pickupAddress, review: d.review, reviewNote: d.reviewNote, withdrawn: !!d.withdrawn,
    aiSuggestion: d.aiSuggestion, allocationIds: d.allocationIds ?? [],
  };
}

export async function createDonation(ctx: Ctx, body: any) {
  const donor = await ctx.requireUser();
  const category = oneOf(body.category, CATEGORIES, 'category');
  const condition = oneOf(body.condition, CONDITIONS, 'condition');
  const fulfilment = body.fulfilment === undefined ? 'DROPOFF' : oneOf(body.fulfilment, FULFILMENT, 'fulfilment');
  const pickupAddress = optionalText(body.pickupAddress, 'pickup address', 300);
  if (fulfilment === 'VOLUNTEER_PICKUP' && !pickupAddress) throw new HttpError(400, 'Please add a pickup address for the volunteer');
  const imageKey = ownImageKey(body.imageKey, donor.userId);
  if (!(await deps.objectExists(imageKey))) throw new HttpError(400, 'Your photo upload did not finish. Please upload it again.');
  const quantity = int(body.quantity, 'quantity', 1, 500);

  const ai = await storedRecognition(imageKey, donor.userId);
  const reasons: string[] = [];
  if (donor.trustTier !== 'TRUSTED') reasons.push(donor.trustTier === 'VERIFIED' ? 'Routine review for verified donors' : 'First donations are reviewed by our team');
  else {
    if (!ai) reasons.push('No AI check on this photo');
    else if (ai.confidence !== 'high') reasons.push(`AI confidence was ${ai.confidence}`);
    if ((donor.openReports ?? 0) > 0) reasons.push('Open reports on this account');
    if (deps.random() < config.trust.spotCheckRate) reasons.push('Random spot-check');
  }
  if (ai && ai.isWinterItem === false) reasons.push('AI did not recognise a winter item');
  if (ai && ai.category && ai.category !== category) reasons.push(`AI suggested ${ai.category}`);
  const status = reasons.length ? 'PENDING' : 'AVAILABLE';

  const now = nowIso();
  const id = deps.id();
  const item: Item = {
    pk: `DONATION#${id}`, gsi1pk: donationPartition(status), gsi1sk: now, gsi2pk: `OWNER#${donor.userId}`, gsi2sk: `DONATION#${now}`,
    createdAt: now, updatedAt: now, donorId: donor.userId, status,
    name: text(body.name, 'item name', 120), category, size: text(body.size, 'size', 20), condition,
    city: text(body.city, 'city', 60), description: text(body.description, 'description', 1000),
    colour: optionalText(body.colour, 'colour', 40), quantity, available: quantity, allocatedQty: 0, completedQty: 0,
    imageKey, fulfilment, pickupAddress, availabilityNote: optionalText(body.availabilityNote, 'availability', 300),
    aiSuggestion: ai ?? undefined, review: reasons.length ? { reasons } : { reasons: [], autoApproved: true },
  };
  // The image marker makes re-submitting the same photo a conflict instead of a duplicate donation.
  await transact([
    { Put: { TableName: deps.table, Item: item, ConditionExpression: 'attribute_not_exists(pk)' } },
    { Put: { TableName: deps.table, Item: { pk: `IMAGEUSE#${imageKey}`, donationId: id, createdAt: now }, ConditionExpression: 'attribute_not_exists(pk)' } },
  ]).catch(e => {
    if (e?.name === 'TransactionCanceledException') throw new HttpError(409, 'This photo was already used for a donation');
    throw e;
  });
  if (status === 'AVAILABLE') {
    await addStats({ itemsDonated: quantity, donationsListed: 1 });
    await notify(donor.userId, 'Donation is live', `${item.name} skipped review thanks to your trusted status and is now available.`, '/dashboard', 'DONATION');
    await allocateDonation(id);
  }
  return { id, status, review: item.review };
}

/** Public marketplace: live stock (available or partly allocated), newest first, optional filters. */
export async function listDonations(event: any) {
  const qs = event.queryStringParameters ?? {};
  const category = typeof qs.category === 'string' && qs.category !== 'All' ? qs.category : '';
  const search = typeof qs.q === 'string' ? qs.q.trim().toLowerCase().slice(0, 60) : '';
  const city = typeof qs.city === 'string' ? qs.city.trim().toLowerCase().slice(0, 60) : '';
  let cursor = qs.cursor ? JSON.parse(Buffer.from(qs.cursor, 'base64url').toString()) : undefined;
  const found: Item[] = [];
  for (let page = 0; page < 6 && found.length < 12; page++) {
    const res = await query({ pk: 'DONATION#AVAILABLE', limit: 24, cursor });
    found.push(...res.items.filter(d => (d.available ?? 0) > 0
      && (!category || d.category === category)
      && (!city || String(d.city).toLowerCase().includes(city))
      && (!search || `${d.name} ${d.description} ${d.category} ${d.colour ?? ''}`.toLowerCase().includes(search))));
    cursor = res.cursor;
    if (!cursor) break;
  }
  const donors = await batchGet(found.map(d => `USER#${d.donorId}`));
  return {
    items: await Promise.all(found.map(d => card(d, donors.get(`USER#${d.donorId}`)))),
    cursor: cursor && Buffer.from(JSON.stringify(cursor)).toString('base64url'),
  };
}

export async function myDonations(ctx: Ctx) {
  const me = await ctx.requireUser();
  const { items } = await query({ index: 'gsi2', pk: `OWNER#${me.userId}`, skPrefix: 'DONATION#', limit: 100 });
  return { items: await Promise.all(items.map(ownCard)) };
}

export async function adminPendingDonations(ctx: Ctx) {
  ctx.requireAdmin();
  const { items } = await query({ pk: 'DONATION#PENDING', limit: 50, forward: true });
  const donors = await batchGet(items.map(d => `USER#${d.donorId}`));
  return {
    items: await Promise.all(items.map(async d => {
      const u = donors.get(`USER#${d.donorId}`);
      return { ...(await ownCard(d)), donor: u ? { ...publicProfile(u), email: u.email, openReports: u.openReports ?? 0 } : null };
    })),
  };
}

/** Existing route and body ({ approve: boolean }) kept; an optional note is now recorded. */
export async function reviewDonation(ctx: Ctx, id: string, body: any) {
  ctx.requireAdmin();
  const approve = body.approve === true;
  const note = optionalText(body.note, 'note', 500);
  const status = approve ? 'AVAILABLE' : 'REJECTED';
  const now = nowIso();
  let d: Item;
  try {
    d = await update(`DONATION#${id}`, {
      set: { status, gsi1pk: donationPartition(status), reviewNote: note, reviewedBy: ctx.userId, reviewedAt: now, updatedAt: now },
      condition: '#st = :pending', names: { '#st': 'status' }, conditionValues: { ':pending': 'PENDING' },
    });
  } catch (e: any) {
    if (e?.name === 'ConditionalCheckFailedException') throw new HttpError(409, 'This donation was already reviewed');
    throw e;
  }
  await audit('ADMIN', ctx.userId!, approve ? 'DONATION_APPROVED' : 'DONATION_REJECTED', { donationId: id, note });
  await notify(d.donorId, approve ? 'Donation approved' : 'Donation not approved',
    approve ? `${d.name} is now live in the marketplace.` : `${d.name} was not approved.${note ? ` ${note}` : ''}`, '/dashboard', 'DONATION');
  if (approve) {
    await addStats({ itemsDonated: donationTotal(d), donationsListed: 1 });
    await allocateDonation(id, { actor: ctx.userId! });
  }
  return { id, status };
}

/** The donor withdraws whatever has not been allocated yet. Allocated items continue to their recipients. */
export async function cancelDonation(ctx: Ctx, id: string) {
  const me = await ctx.requireUser();
  return withRetry(async () => {
    const d = await get(`DONATION#${id}`, true);
    if (!d || d.donorId !== me.userId) throw new HttpError(404, 'Donation not found');
    if (!['PENDING', 'AVAILABLE', 'PARTIALLY_ALLOCATED'].includes(d.status)) throw new HttpError(409, 'This donation can no longer be withdrawn');
    const total = donationTotal(d) - (d.available ?? 0);
    const status = total <= 0 ? 'CANCELLED' : donationStatusFor(total, 0, d.allocatedQty ?? 0, d.completedQty ?? 0);
    await transact([{ Update: buildUpdate(d.pk, {
      set: { status, available: 0, quantity: total, withdrawn: true, gsi1pk: donationPartition(status), updatedAt: nowIso() },
      condition: 'available = :seen AND #st = :st', names: { '#st': 'status' }, conditionValues: { ':seen': d.available, ':st': d.status },
    }) }]);
    return { id, status };
  });
}
