import { test } from 'node:test';
import assert from 'node:assert/strict';
import { score, rank } from '../src/matching.ts';

const d = { id: 'd', category: 'Jackets', size: 'M', city: 'Pune', available: 2 };
const r = { id: 'r', category: 'Jackets', size: 'M', city: 'pune', remaining: 4, urgency: 'HIGH' as const };

test('weights add up', () => assert.equal(score(d, r)?.score, 95));
test('wrong size or category never matches', () => {
  assert.equal(score(d, { ...r, size: 'L' }), null);
  assert.equal(score(d, { ...r, category: 'Shoes' }), null);
});
test('nearer request ranks first', () =>
  assert.equal(rank([d], [{ ...r, id: 'far', city: 'Delhi' }, r])[0].requestId, 'r'));
