import { buildUpdate, get, update } from './store.ts';

export const STATS_KEY = 'STATS#GLOBAL';
export const STAT_FIELDS = ['itemsDonated', 'donationsListed', 'donationsCompleted', 'allocationsCompleted', 'essentialsDistributed',
  'recipientsHelped', 'ngosSupported', 'volunteerDeliveries'] as const;
export type StatField = typeof STAT_FIELDS[number];

export const statsUpdate = (delta: Partial<Record<StatField, number>>) => buildUpdate(STATS_KEY, { add: delta as Record<string, number> });

export async function addStats(delta: Partial<Record<StatField, number>>) {
  if (Object.keys(delta).length) await update(STATS_KEY, { add: delta as Record<string, number> });
}

/** Public impact numbers. Every counter is incremented only by a real approval or completed handover. */
export async function impact() {
  const s = (await get(STATS_KEY)) ?? {};
  return Object.fromEntries(STAT_FIELDS.map(k => [k, Number(s[k] ?? 0)])) as Record<StatField, number>;
}
