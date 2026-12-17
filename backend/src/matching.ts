export type Urgency = 'LOW' | 'MEDIUM' | 'HIGH';
export interface Supply { id: string; category: string; size: string; city: string; available: number }
export interface Need { id: string; category: string; size: string; city: string; remaining: number; urgency: Urgency }

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/** Returns null for incompatible pairs, so they can never be recommended. */
export function score(d: Supply, r: Need) {
  if (!same(d.category, r.category) || !same(d.size, r.size) || d.available < 1 || r.remaining < 1) return null;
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
