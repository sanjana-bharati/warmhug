import { config } from './config.ts';

export type Urgency = 'LOW' | 'MEDIUM' | 'HIGH';
export interface Supply { id: string; category: string; size: string; city: string; available: number }
export interface Need { id: string; category: string; size: string; city: string; remaining: number; urgency: Urgency }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Items people rarely size precisely; any size satisfies any request in these categories. */
const SIZELESS = new Set(['blankets', 'scarves', 'caps', 'other']);
const ANY_SIZE = new Set(['free', 'free size', 'one size', 'onesize', 'any', 'universal', 'n/a', 'na']);
const SIZE_ALIASES: Record<string, string> = {
  small: 's', medium: 'm', large: 'l', 'extra small': 'xs', 'extra large': 'xl', 'x-large': 'xl', 'xx-large': 'xxl', '2xl': 'xxl', '3xl': 'xxxl',
};
export const normaliseSize = (s: string) => {
  const k = s.trim().toLowerCase().replace(/\s+/g, ' ');
  return SIZE_ALIASES[k] ?? k;
};
export function sizeCompatible(category: string, a: string, b: string) {
  if (SIZELESS.has(category.trim().toLowerCase())) return true;
  const x = normaliseSize(a), y = normaliseSize(b);
  return x === y || ANY_SIZE.has(x) || ANY_SIZE.has(y);
}

/**
 * Original WarmConnect compatibility score (0..100), kept intact. Returns null for incompatible
 * pairs so they can never be recommended. Size matching now understands aliases and free sizes.
 */
export function score(d: Supply, r: Need) {
  if (!same(d.category, r.category) || !sizeCompatible(d.category, d.size, r.size) || d.available < 1 || r.remaining < 1) return null;
  const near = same(d.city, r.city);
  const fill = Math.min(d.available / r.remaining, 1);
  const urgency = { LOW: 0.3, MEDIUM: 0.6, HIGH: 1 }[r.urgency];
  return {
    donationId: d.id, requestId: r.id,
    score: Math.round(35 + 25 + (near ? 20 : 0) + 10 * fill + 10 * urgency),
    reasons: [`${d.category}, size ${d.size}`, near ? 'same city' : 'different city',
      `covers ${Math.round(fill * 100)}% of need`, `${r.urgency.toLowerCase()} urgency`],
  };
}

export const rank = (ds: Supply[], rs: Need[]) =>
  ds.flatMap(d => rs.map(r => score(d, r))).filter(m => m !== null).sort((a, b) => b.score - a.score);

/* ------------------------------------------------------------------------------------------- */
/* Fair allocation: decides WHO among compatible requests gets limited stock, deterministically. */

export interface Candidate extends Need { createdAt: string; recentReceipts: string[] }
export interface FairnessBreakdown {
  urgency: number; quantityFit: number; waiting: number; proximity: number; recentReceiptPenalty: number; total: number;
  waitingDays: number; recentReceiptCount: number;
}

export function fairness(d: Supply, r: Candidate, now: Date, cfg = config.fairness): FairnessBreakdown {
  const urgency = cfg.urgency[r.urgency];
  const quantityFit = Math.round(cfg.quantityFitMax * Math.min(d.available / r.remaining, 1) * 10) / 10;
  const waitingDays = Math.max(0, (now.getTime() - new Date(r.createdAt).getTime()) / 86_400_000);
  const waiting = Math.round(cfg.waitingMax * Math.min(waitingDays / cfg.waitingFullDays, 1) * 10) / 10;
  const proximity = same(d.city, r.city) ? cfg.proximity : 0;
  const since = now.getTime() - cfg.recentReceiptDays * 86_400_000;
  const recentReceiptCount = r.recentReceipts.filter(t => new Date(t).getTime() >= since).length;
  const recentReceiptPenalty = -Math.min(recentReceiptCount * cfg.recentReceiptPenalty, cfg.recentReceiptPenaltyCap);
  const total = Math.round((urgency + quantityFit + waiting + proximity + recentReceiptPenalty) * 10) / 10;
  return { urgency, quantityFit, waiting, proximity, recentReceiptPenalty, total, waitingDays: Math.floor(waitingDays), recentReceiptCount };
}

export interface Ranked { request: Candidate; fairness: FairnessBreakdown; match: number }

/** Highest fairness first; earliest request, then id, break ties. No randomness anywhere. */
export function rankForDonation(d: Supply, candidates: Candidate[], now: Date, cfg = config.fairness): Ranked[] {
  return candidates
    .filter(r => !cfg.sameCityOnly || same(d.city, r.city))
    .map(r => ({ request: r, s: score(d, r) }))
    .filter((x): x is { request: Candidate; s: NonNullable<ReturnType<typeof score>> } => x.s !== null)
    .map(({ request, s }) => ({ request, match: s.score, fairness: fairness(d, request, now, cfg) }))
    .sort((a, b) => b.fairness.total - a.fairness.total
      || a.request.createdAt.localeCompare(b.request.createdAt)
      || a.request.id.localeCompare(b.request.id));
}

/** Plans how many items each ranked request receives, never more than is available. */
export function plan(available: number, ranked: Ranked[]) {
  let left = available;
  return ranked.map((r, rankIndex) => {
    const quantity = Math.min(left, r.request.remaining);
    left -= quantity;
    return { ...r, rank: rankIndex + 1, quantity };
  });
}

export function explain(r: { fairness: FairnessBreakdown; quantity: number; rank: number }, total: number) {
  const f = r.fairness;
  const parts = [`${f.urgency} urgency`, `${f.quantityFit} quantity fit`, `${f.waiting} waiting (${f.waitingDays}d)`];
  if (f.proximity) parts.push(`${f.proximity} same city`);
  if (f.recentReceiptPenalty) parts.push(`${f.recentReceiptPenalty} recent receipts`);
  const head = r.quantity > 0
    ? `Allocated ${r.quantity}: ranked #${r.rank} of ${total} with fairness ${f.total}`
    : `Not allocated: ranked #${r.rank} of ${total} with fairness ${f.total}; higher-ranked requests used the available stock`;
  return `${head} (${parts.join(', ')}).`;
}
