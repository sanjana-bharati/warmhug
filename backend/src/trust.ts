import { config } from './config.ts';
import type { Item } from './store.ts';
import type { TrustTier } from './domain.ts';

/**
 * Reputation is earned only from completed transactions and ratings on them.
 * Admin demotion (`trustLocked`) caps the tier at VERIFIED until an admin lifts it.
 */
export function trustTier(p: Item, cfg = config.trust): TrustTier {
  if (p.verificationStatus !== 'VERIFIED' || p.suspended) return 'NEW';
  const completed = (p.completedDonations ?? 0) + (p.completedDeliveries ?? 0);
  const ratings = p.ratingCount ?? 0;
  const average = ratings ? (p.ratingSum ?? 0) / ratings : 0;
  if (!p.trustLocked && (p.openReports ?? 0) === 0 && completed >= cfg.trustedMinCompleted
    && ratings >= cfg.trustedMinRatings && average >= cfg.trustedMinAverage) return 'TRUSTED';
  if (completed >= cfg.verifiedMinCompleted) return 'VERIFIED';
  return 'NEW';
}

export const averageRating = (p: Item) => (p.ratingCount ? Math.round((p.ratingSum / p.ratingCount) * 10) / 10 : null);
