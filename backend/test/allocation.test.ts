/** Scenario 6 — fair allocation, overselling and race conditions. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, call, ok, admin, profile, verified, liveDonation, request, mine } from './harness.ts';
import { allocateDonation } from '../src/allocation.ts';
import { get } from '../src/store.ts';

test('competing requests are ranked by urgency, fit, waiting time and recent receipts; stock is never oversold', async () => {
  const w = setup();
  await profile('donor', 'DONOR');
  await profile('donor2', 'DONOR');
  for (const u of ['ngoA', 'ngoB', 'ngoC']) await verified(w, u, 'NGO', 'Pune', u);

  // Requests arrive while there is no stock.
  w.clock.now = new Date('2026-11-20T10:00:00Z');
  const old = await request('ngoA', { quantity: 2, urgency: 'LOW' });            // waited 11 days
  w.clock.now = new Date('2026-11-30T10:00:00Z');
  const urgent = await request('ngoB', { quantity: 2, urgency: 'HIGH' });        // waited 1 day
  const medium = await request('ngoC', { quantity: 2, urgency: 'MEDIUM' });
  w.clock.now = new Date('2026-12-01T10:00:00Z');

  // ngoC received items very recently, so it carries a small penalty.
  const recent = await liveDonation('donor2', { quantity: 1, category: 'Gloves', size: 'Any' });
  await request('ngoC', { quantity: 1, category: 'Gloves', size: 'Any', urgency: 'HIGH' });
  const ga = (await mine('ngoC')).find((a: any) => a.item.category === 'Gloves');
  await ok('donor2', 'POST /allocations/{id}/status', { id: ga.id, body: { status: 'ACCEPTED' } });
  await ok('ngoC', 'POST /allocations/{id}/confirm', { id: ga.id, body: { code: (await mine('donor2')).find((a: any) => a.id === ga.id).handoverCode } });
  assert.ok(recent);

  // Only 3 jackets for 6 requested.
  const donationId = await liveDonation('donor', { quantity: 3 });
  const reqs = Object.fromEntries((await Promise.all(['ngoA', 'ngoB', 'ngoC'].map(async u => [u, (await ok(u, 'GET /requests/mine')).items.find((r: any) => r.category === 'Jackets')]))));

  assert.equal(reqs.ngoB.allocatedQty, 2, 'HIGH urgency served first and fully');
  assert.equal(reqs.ngoB.lastDecision.rank, 1);
  const second = reqs.ngoA.allocatedQty ? reqs.ngoA : reqs.ngoC;
  assert.equal(second.allocatedQty, 1, 'remaining single item goes to the next-ranked request');
  const total = ['ngoA', 'ngoB', 'ngoC'].reduce((s, u) => s + reqs[u].allocatedQty, 0);
  assert.equal(total, 3, 'exactly the available quantity was allocated');
  const loser = [reqs.ngoA, reqs.ngoC].find(r => r.allocatedQty === 0);
  assert.match(loser.lastDecision.explanation, /^Not allocated: ranked #3 of 3/);
  assert.ok(loser.lastDecision.fairness.total < second.lastDecision.fairness.total);
  // Breakdown is recorded and explains itself.
  const b = reqs.ngoB.lastDecision.fairness;
  assert.equal(b.urgency, 40);
  assert.equal(b.proximity, 10);
  assert.equal(reqs.ngoC.lastDecision.fairness.recentReceiptPenalty, -5);
  assert.equal(reqs.ngoA.lastDecision.fairness.waitingDays, 11);

  const d = await get(`DONATION#${donationId}`, true);
  assert.equal(d!.available, 0);
  assert.equal(d!.allocatedQty, 3);
  assert.equal(d!.status, 'FULLY_ALLOCATED');
  assert.equal((await ok(null, 'GET /donations')).items.length, 0, 'fully allocated stock leaves the marketplace');
  assert.ok(old && urgent && medium);
});

test('parallel allocation runs on the same donation never oversell', async () => {
  const w = setup();
  await profile('donor', 'DONOR');
  const users = Array.from({ length: 8 }, (_, i) => `ngo${i}`);
  for (const u of users) { await verified(w, u, 'NGO', 'Pune', u); await request(u, { quantity: 2, urgency: i(u) % 2 ? 'HIGH' : 'LOW' }); }
  function i(u: string) { return Number(u.slice(3)); }
  const d = await liveDonation('donor', { quantity: 5 }); // approval already ran the engine once
  // Hammer it with more concurrent runs anyway.
  await Promise.all(Array.from({ length: 6 }, () => allocateDonation(d)));
  const donation = await get(`DONATION#${d}`, true);
  const allocations = [...w.db.items.values()].filter(x => x.pk.startsWith('ALLOCATION#') && x.donationId === d);
  const given = allocations.reduce((s, a) => s + a.quantity, 0);
  assert.equal(given, 5);
  assert.equal(donation!.available, 0);
  assert.equal(donation!.allocatedQty, 5);
  for (const u of users) {
    const r = (await ok(u, 'GET /requests/mine')).items[0];
    assert.ok(r.remaining >= 0 && r.remaining + r.allocatedQty === 2, `${u} quantities stay consistent`);
  }
});

test('a write that loses a race is retried against fresh data (simulated interleaving)', async () => {
  const w = setup();
  await profile('donor', 'DONOR');
  await verified(w, 'ngoA', 'NGO');
  await verified(w, 'ngoB', 'NGO');
  const r = await request('ngoA', { quantity: 3, urgency: 'HIGH' });
  const d = await liveDonation('donor', { quantity: 1 }); // ngoA takes the single item and still needs 2
  assert.equal((await ok('ngoA', 'GET /requests/mine')).items[0].allocatedQty, 1);

  // Second donation of 2. Just before the first allocation transaction commits, another writer
  // grabs one unit directly. The engine must notice the conflict, re-read and allocate only 1.
  const d2 = await (async () => {
    let interfered = false;
    w.db.beforeWrite = async (op, input) => {
      if (op !== 'Transact' || interfered) return;
      const upd = input.TransactItems.find((t: any) => t.Update?.Key.pk.startsWith('DONATION#') && t.Update.UpdateExpression.includes('allocationIds'));
      if (!upd) return;
      interfered = true;
      const pk = upd.Update.Key.pk;
      const cur = w.db.items.get(pk)!;
      w.db.items.set(pk, { ...cur, available: cur.available - 1, allocatedQty: (cur.allocatedQty ?? 0) + 1 });
    };
    const id = await liveDonation('donor', { quantity: 2, name: 'Second batch' });
    w.db.beforeWrite = undefined;
    assert.ok(interfered, 'the race was actually injected');
    return id;
  })();
  const after = await get(`DONATION#${d2}`, true);
  assert.equal(after!.available, 0, 'no unit was double-allocated');
  const fromD2 = [...w.db.items.values()].filter(x => x.pk.startsWith('ALLOCATION#') && x.donationId === d2);
  assert.equal(fromD2.reduce((s, a) => s + a.quantity, 0), 1, 'engine allocated only what was really left');
  assert.ok(r && d);
});

test('cancellation returns stock and re-offers it to the next request; admin override is recorded', async () => {
  const w = setup();
  await profile('donor', 'DONOR');
  await verified(w, 'ngoA', 'NGO');
  await verified(w, 'ngoB', 'NGO');
  await request('ngoA', { quantity: 2, urgency: 'HIGH' });
  const rb = await request('ngoB', { quantity: 2, urgency: 'LOW' });
  const d = await liveDonation('donor', { quantity: 2 });
  const [a] = await mine('ngoA');
  assert.equal(a.quantity, 2);
  assert.equal((await call('ngoB', 'POST /allocations/{id}/cancel', { id: a.id, body: { reason: 'nope' } })).status, 404, 'outsiders cannot touch it');
  await ok('ngoA', 'POST /allocations/{id}/cancel', { id: a.id, body: { reason: 'Already received from elsewhere' } });
  const [b] = await mine('ngoB');
  assert.equal(b.quantity, 2, 'stock moved to the next request');
  assert.equal((await mine('ngoA'))[0].status, 'CANCELLED');

  // Admin moves it back with a recorded reason.
  await admin('POST /admin/allocations/{id}/cancel', { id: b.id, body: { reason: 'Correcting a mistaken cancellation' } });
  const ra = (await ok('ngoA', 'GET /requests/mine')).items[0];
  const board = await admin('GET /admin/allocation-board');
  const live = board.donations.find((x: any) => x.id === d);
  if (live) await admin('POST /admin/allocations', { body: { donationId: d, requestId: ra.id, quantity: live.available, reason: 'Original recipient confirmed need' } });
  const hist = await admin('GET /admin/allocation-history');
  assert.ok(hist.allocation.some((h: any) => h.action === 'CANCEL_ALLOCATION'));
  assert.ok(hist.allocation.some((h: any) => h.action === 'AUTO_ALLOCATION'));
  const donation = await get(`DONATION#${d}`, true);
  assert.equal(donation!.available + donation!.allocatedQty, 2, 'quantities always add up');
  assert.ok(rb);
});

test('donor withdraws unallocated stock; failed delivery is reopened by an admin', async () => {
  const w = setup();
  await profile('donor', 'DONOR');
  await verified(w, 'ngo', 'NGO');
  await request('ngo', { quantity: 1 });
  const d = await liveDonation('donor', { quantity: 4 });
  const res = await ok('donor', 'POST /donations/{id}/cancel', { id: d });
  assert.equal(res.status, 'FULLY_ALLOCATED', '3 withdrawn, 1 still on its way');
  const [a] = await mine('donor');
  await ok('donor', 'POST /allocations/{id}/status', { id: a.id, body: { status: 'ACCEPTED' } });
  await ok('ngo', 'POST /allocations/{id}/problem', { id: a.id, body: { type: 'NO_SHOW', note: 'Donor did not arrive' } });
  assert.equal((await mine('ngo'))[0].status, 'FAILED');
  await admin('POST /admin/allocations/{id}/resolve', { id: a.id, body: { action: 'REOPEN', note: 'Rescheduled for Monday' } });
  assert.equal((await mine('ngo'))[0].status, 'MATCHED');
  assert.equal((await admin('GET /admin/issues')).items.length, 0);
});
