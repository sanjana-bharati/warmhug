import type { Ctx } from './context.ts';
import { HttpError, text, optionalText, oneOf, phone } from './http.ts';
import { APPLY_ROLES } from './domain.ts';
import { get, put, update, nowIso, type Item } from './store.ts';
import { trustTier, averageRating } from './trust.ts';

/** What the signed-in user sees about themselves. */
export const ownProfile = (p: Item, isAdmin: boolean) => ({
  userId: p.userId, email: p.email, displayName: p.displayName, city: p.city, phone: p.phone,
  role: p.role, verificationStatus: p.verificationStatus, trustTier: p.trustTier ?? 'NEW',
  isAdmin, suspended: !!p.suspended, suspendedReason: p.suspendedReason,
  rating: averageRating(p), ratingCount: p.ratingCount ?? 0,
  completedDonations: p.completedDonations ?? 0, completedDeliveries: p.completedDeliveries ?? 0,
  receiptsCompleted: p.receiptsCompleted ?? 0, createdAt: p.createdAt,
});

/** What other participants may see: never phone, email or address. */
export const publicProfile = (p: Item | undefined) => p ? {
  displayName: p.role === 'INDIVIDUAL' ? firstName(p.displayName) : p.displayName,
  role: p.role, trustTier: p.trustTier ?? 'NEW', rating: averageRating(p), ratingCount: p.ratingCount ?? 0,
} : null;

export const firstName = (name: unknown) => String(name ?? '').trim().split(/\s+/)[0] || 'Member';

export async function getMe(ctx: Ctx) {
  if (!ctx.userId) throw new HttpError(401, 'Please sign in');
  const p = await ctx.profile();
  return { profile: p ? ownProfile(p, ctx.isAdmin) : null, isAdmin: ctx.isAdmin, email: ctx.email };
}

/**
 * Creates or edits the caller's profile. A requested role is only a request: DONOR is active at
 * once (email is already verified by Cognito); NGO, INDIVIDUAL and VOLUNTEER need verification.
 * A verified NGO/volunteer/individual cannot switch role on their own.
 */
export async function saveMe(ctx: Ctx, body: any) {
  if (!ctx.userId) throw new HttpError(401, 'Please sign in');
  const existing = await ctx.profile();
  if (existing?.suspended) throw new HttpError(403, 'Your account is suspended');
  const displayName = text(body.displayName, 'name', 80);
  const city = text(body.city, 'city', 60);
  const contact = phone(body.phone);
  const bio = optionalText(body.bio, 'bio', 300);
  const now = nowIso();

  let role = existing?.role;
  let verificationStatus = existing?.verificationStatus;
  if (body.role !== undefined && body.role !== existing?.role) {
    const requested = oneOf(body.role, APPLY_ROLES, 'role');
    if (existing && existing.role !== 'DONOR' && existing.verificationStatus === 'VERIFIED')
      throw new HttpError(409, 'Verified accounts cannot change role. Contact an admin.');
    role = requested;
    verificationStatus = requested === 'DONOR' ? 'VERIFIED' : 'NOT_SUBMITTED';
  }
  if (!role) throw new HttpError(400, 'Please choose how you want to use WarmHug');

  if (!existing) {
    const item: Item = {
      pk: `USER#${ctx.userId}`, gsi2pk: 'USERS', gsi2sk: now, userId: ctx.userId, email: ctx.email,
      displayName, city, phone: contact, bio, role, verificationStatus, createdAt: now, updatedAt: now,
      ratingSum: 0, ratingCount: 0, completedDonations: 0, completedDeliveries: 0, receiptsCompleted: 0, openReports: 0,
    };
    item.trustTier = trustTier(item);
    await put(item, 'attribute_not_exists(pk)');
    return { profile: ownProfile(item, ctx.isAdmin) };
  }
  const next = { ...existing, displayName, city, phone: contact, bio, role, verificationStatus };
  const updated = await update(existing.pk, {
    set: { displayName, city, phone: contact ?? null, bio: bio ?? null, role, verificationStatus, updatedAt: now, trustTier: trustTier(next) },
  });
  return { profile: ownProfile(updated, ctx.isAdmin) };
}

/** Recomputes and stores a user's trust tier; returns the new tier. */
export async function refreshTrust(userId: string) {
  const p = await get(`USER#${userId}`, true);
  if (!p) return null;
  const tier = trustTier(p);
  if (tier !== p.trustTier) await update(p.pk, { set: { trustTier: tier } });
  return tier;
}
