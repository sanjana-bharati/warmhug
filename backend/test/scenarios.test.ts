/** End-to-end scenarios from the brief, run through the real handler and the in-memory table. */
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setup, call, ok, admin, profile, verified, donate, liveDonation, request, mine, ADMIN } from './harness.ts';

test('Scenario 1 — donor: register, upload, AI suggestion, submit, review, marketplace', async () => {
  setup();
  assert.equal((await call('donor', 'POST /donations', { body: {} })).status, 428, 'profile is required first');
  const me = await profile('donor', 'DONOR');
  assert.equal(me.profile.verificationStatus, 'VERIFIED');
  assert.equal(me.profile.trustTier, 'NEW');

  const { key } = await ok('donor', 'POST /uploads/presigned-url', { body: { contentType: 'image/jpeg' } });
  assert.match(key, /^uploads\/donor\//);
  const ai = await ok('donor', 'POST /ai/recognize-clothing', { body: { imageKey: key } });
  assert.equal(ai.category, 'Jackets');
  assert.equal(ai.confidence, 'high');

  const d = await ok('donor', 'POST /donations', { body: { name: 'Edited name', category: 'Jackets', size: 'L', condition: 'Like New', quantity: 2,
    city: 'Pune', description: 'Donor-edited description', imageKey: key, fulfilment: 'DROPOFF', pickupAddress: 'Flat 2, Pune' } });
  assert.equal(d.status, 'PENDING', 'new donors are always reviewed');
  assert.equal((await call('donor', 'POST /donations', { body: { name: 'x', category: 'Jackets', size: 'L', condition: 'Good', quantity: 1, city: 'Pune', description: 'again', imageKey: key } })).status, 409, 'same photo twice');

  assert.equal((await ok(null, 'GET /donations')).items.length, 0, 'not public before approval');
  const pending = await admin('GET /admin/pending-donations');
  assert.equal(pending.items.length, 1);
  assert.equal(pending.items[0].aiSuggestion.itemName, 'Navy puffer jacket');
  await admin('POST /donations/{id}/approve', { id: d.id, body: { approve: true } });

  const market = await ok(null, 'GET /donations');
  assert.equal(market.items.length, 1);
  const card = market.items[0];
  assert.equal(card.name, 'Edited name');
  assert.equal(card.available, 2);
  assert.ok(card.imageUrl.startsWith('https://signed.example/'));
  for (const secret of ['pickupAddress', 'donorId', 'imageKey', 'review', 'aiSuggestion', 'gsi1pk']) assert.ok(!(secret in card), `${secret} must not be public`);

  const mineList = await ok('donor', 'GET /donations/mine');
  assert.equal(mineList.items[0].status, 'AVAILABLE');
  assert.equal((await ok(null, 'GET /impact')).itemsDonated, 2);
  assert.ok((await ok('donor', 'GET /notifications')).items.some((n: any) => n.title === 'Donation approved'));
});

test('Scenario 2 — NGO: verification (AI-assisted auto-approval), request, allocation, handover, receipt', async () => {
  const w = setup();
  await profile('donor', 'DONOR');
  const donationId = await liveDonation('donor', { quantity: 5 });

  await profile('ngo', 'NGO');
  assert.equal((await call('ngo', 'POST /requests', { body: {} })).status, 403, 'unverified NGO cannot request');
  const v = await verified(w, 'ngo', 'NGO', 'Pune', 'Warm Hands Trust');
  assert.equal(v.status, 'VERIFIED', 'clear high-confidence NGO is auto-approved');
  assert.deepEqual(w.groups, [['ngo', 'NGO']], 'Cognito group kept in sync');

  const r = await request('ngo', { quantity: 3, urgency: 'HIGH', receivingMethod: 'DONOR_DROPOFF', deliveryAddress: 'Shelter, 9 Camp Road' });
  assert.equal(r.status, 'FULLY_ALLOCATED', 'verified NGO request goes live and is matched immediately');
  assert.match(r.lastDecision.explanation, /Allocated 3/);

  const [donorView] = await mine('donor');
  assert.equal(donorView.recipientLabel, 'Warm Hands Trust');
  assert.equal(donorView.handover.dropAddress, undefined, 'address hidden until the donor accepts');
  await ok('donor', 'POST /allocations/{id}/status', { id: donorView.id, body: { status: 'ACCEPTED' } });
  await ok('donor', 'POST /allocations/{id}/status', { id: donorView.id, body: { status: 'HANDOVER_ARRANGED', note: 'Saturday 11am at the shelter gate' } });
  const accepted = (await mine('donor'))[0];
  assert.equal(accepted.handover.dropAddress, 'Shelter, 9 Camp Road');
  assert.match(accepted.handoverCode, /^\d{6}$/);
  assert.equal((await mine('ngo'))[0].handoverCode, undefined, 'recipient never sees the code');

  await ok('donor', 'POST /allocations/{id}/status', { id: donorView.id, body: { status: 'ON_THE_WAY' } });
  assert.equal((await call('donor', 'POST /allocations/{id}/confirm', { id: donorView.id, body: { code: accepted.handoverCode } })).status, 403, 'only the recipient confirms');
  await ok('ngo', 'POST /allocations/{id}/confirm', { id: donorView.id, body: { code: accepted.handoverCode } });

  const done = (await mine('ngo'))[0];
  assert.equal(done.status, 'COMPLETED');
  assert.deepEqual(done.timeline.map((t: any) => t.status), ['MATCHED', 'ACCEPTED', 'HANDOVER_ARRANGED', 'ON_THE_WAY', 'RECEIVED', 'COMPLETED']);
  const donation = (await ok('donor', 'GET /donations/mine')).items.find((d: any) => d.id === donationId);
  assert.equal(donation.available, 2);
  assert.equal(donation.completedQty, 3);
  assert.equal(donation.status, 'PARTIALLY_ALLOCATED');
  const stats = await ok(null, 'GET /impact');
  assert.equal(stats.essentialsDistributed, 3);
  assert.equal(stats.recipientsHelped, 1);
  assert.equal(stats.ngosSupported, 1);
  assert.equal((await ok('ngo', 'GET /requests/mine')).items[0].status, 'COMPLETED');
});

test('Scenario 3 — individual: admin approval for verification and request, self pickup, code lockout', async () => {
  setup();
  await profile('donor', 'DONOR');
  await liveDonation('donor', { quantity: 1, size: 'Free size', category: 'Blankets', name: 'Wool blanket' });

  await profile('ind', 'INDIVIDUAL', 'Pune', 'Meera Devi');
  const { key } = await ok('ind', 'POST /uploads/presigned-url', { body: { contentType: 'image/png', purpose: 'verification' } });
  assert.match(key, /^private\/verification\/ind\//);
  const res = await ok('ind', 'POST /verification', { body: { fullName: 'Meera Devi', city: 'Pune', circumstances: 'Need blankets for winter nights', documentKeys: [key] } });
  assert.equal(res.status, 'PENDING', 'individuals are never auto-approved');
  const queue = await admin('GET /admin/verifications');
  assert.equal(queue.items[0].documents[0], `https://signed.example/${key}`);
  assert.equal((await call('ind', 'GET /admin/verifications')).status, 403);
  assert.equal((await call(ADMIN, 'POST /admin/verifications/{id}/decision', { id: 'ind', body: { decision: 'REJECT' }, admin: true })).status, 400, 'rejection needs a note');
  await admin('POST /admin/verifications/{id}/decision', { id: 'ind', body: { decision: 'APPROVE' } });

  const r = await request('ind', { category: 'Blankets', size: 'Any', quantity: 1, urgency: 'HIGH' });
  assert.equal(r.status, 'PENDING_REVIEW');
  assert.equal((await mine('ind')).length, 0, 'not matched before approval');
  await admin('POST /admin/requests/{id}/decision', { id: r.id, body: { decision: 'APPROVE' } });
  const [a] = await mine('ind');
  assert.equal(a.deliveryMode, 'SELF_PICKUP');
  assert.equal(a.recipient.displayName, 'Meera (individual in need)', 'donor-facing label uses first name only');

  assert.equal((await call('ind', 'POST /allocations/{id}/confirm', { id: a.id, body: { code: '000000' } })).status, 409, 'not before donor accepts');
  await ok('donor', 'POST /allocations/{id}/status', { id: a.id, body: { status: 'ACCEPTED' } });
  const pickup = (await mine('ind'))[0];
  assert.equal(pickup.handover.pickupAddress, '4 Lake View, Pune', 'recipient sees pickup address only once accepted');
  for (let i = 0; i < 5; i++) assert.equal((await call('ind', 'POST /allocations/{id}/confirm', { id: a.id, body: { code: '999999' } })).status, 400);
  assert.equal((await call('ind', 'POST /allocations/{id}/confirm', { id: a.id, body: { code: '999999' } })).status, 423, 'locked after repeated wrong codes');
  assert.equal((await admin('GET /admin/issues')).items[0].type, 'CODE_LOCKED');
  await admin('POST /admin/allocations/{id}/resolve', { id: a.id, body: { action: 'CLOSE', note: 'Verified by phone' } });
  const code = (await mine('donor'))[0].handoverCode;
  await ok('ind', 'POST /allocations/{id}/confirm', { id: a.id, body: { code } });
  assert.equal((await mine('ind'))[0].status, 'COMPLETED');
});

test('Scenario 4 — volunteer: job board, single acceptance under concurrency, delivery, release and reassignment', async () => {
  const w = setup();
  await profile('donor', 'DONOR');
  await liveDonation('donor', { quantity: 2, fulfilment: 'VOLUNTEER_PICKUP' });
  await verified(w, 'ngo', 'NGO');
  await verified(w, 'v1', 'VOLUNTEER', 'Pune', 'Ravi Kumar');
  await verified(w, 'v2', 'VOLUNTEER', 'Pune', 'Sam Lee');
  assert.equal((await call('v1', 'POST /requests', { body: {} })).status, 403, 'volunteers cannot request donations');

  await request('ngo', { quantity: 2, receivingMethod: 'VOLUNTEER_DELIVERY', deliveryAddress: 'Shelter, 9 Camp Road' });
  const jobs = await ok('v1', 'GET /jobs', { qs: { city: 'pune' } });
  assert.equal(jobs.items.length, 1);
  assert.ok(!('dropAddress' in jobs.items[0]) && !JSON.stringify(jobs.items[0]).includes('Camp Road'), 'no addresses on the public job board');
  const jobId = jobs.items[0].id;

  const [r1, r2] = await Promise.all([call('v1', 'POST /jobs/{id}/accept', { id: jobId }), call('v2', 'POST /jobs/{id}/accept', { id: jobId })]);
  assert.deepEqual([r1.status, r2.status].sort(), [200, 409], 'exactly one volunteer wins');
  const winner = r1.status === 200 ? 'v1' : 'v2';
  const loser = winner === 'v1' ? 'v2' : 'v1';
  assert.equal((await mine(loser)).length, 0, 'the other volunteer sees nothing');
  assert.equal((await ok(loser, 'GET /jobs')).items.length, 0);

  // Winner releases; job reopens; the other volunteer takes it.
  await ok(winner, 'POST /jobs/{id}/release', { id: jobId, body: { reason: 'Vehicle broke down' } });
  assert.equal((await mine(winner)).length, 0);
  await ok(loser, 'POST /jobs/{id}/accept', { id: jobId });
  const vView = (await mine(loser))[0];
  assert.equal(vView.handover.pickupAddress, '4 Lake View, Pune');
  assert.equal(vView.handover.dropAddress, 'Shelter, 9 Camp Road');
  assert.equal(vView.handover.recipientContact.phone, '+91 98765 43210');
  assert.equal((await call('donor', 'POST /allocations/{id}/status', { id: jobId, body: { status: 'ON_THE_WAY' } })).status, 403, 'donor cannot move a volunteer delivery');
  await ok(loser, 'POST /allocations/{id}/status', { id: jobId, body: { status: 'HANDOVER_ARRANGED', note: 'Pickup 5pm today' } });
  await ok(loser, 'POST /allocations/{id}/status', { id: jobId, body: { status: 'ON_THE_WAY' } });
  assert.equal((await mine('donor'))[0].handoverCode, undefined, 'donor does not hold the code in volunteer mode');
  await ok('ngo', 'POST /allocations/{id}/confirm', { id: jobId, body: { code: vView.handoverCode } });

  const history = await mine(loser);
  assert.equal(history[0].status, 'COMPLETED', 'delivery history keeps completed jobs');
  assert.equal((await ok(loser, 'GET /me')).profile.completedDeliveries, 1);
  assert.equal((await ok(null, 'GET /impact')).volunteerDeliveries, 1);
});

test('Scenario 5 — admin: overview, request info loop, reports and suspension, user moderation', async () => {
  const w = setup();
  await profile('donor', 'DONOR');
  const d = await donate('donor');
  await verified(w, 'ind', 'INDIVIDUAL');
  const r = await request('ind', { quantity: 1 });
  const overview = await admin('GET /admin/overview');
  assert.equal(overview.queues.pendingDonations, 1);
  assert.equal(overview.queues.pendingRequests, 1);
  assert.equal((await call('donor', 'GET /admin/overview')).status, 403);

  await admin('POST /admin/requests/{id}/decision', { id: r.id, body: { decision: 'NEEDS_INFO', note: 'How many children?' } });
  assert.equal((await ok('ind', 'GET /requests/mine')).items[0].adminNote, 'How many children?');
  await ok('ind', 'POST /requests/{id}/respond', { id: r.id, body: { reason: 'Two children aged 4 and 7 need jackets' } });
  assert.equal((await admin('GET /admin/requests')).items[0].reason, 'Two children aged 4 and 7 need jackets');

  await admin('POST /donations/{id}/approve', { id: d.id, body: { approve: true } });
  await ok('ind', 'POST /reports', { body: { targetType: 'DONATION', targetId: d.id, reason: 'Photo looks like a stock image' } });
  assert.equal((await call('ind', 'POST /reports', { body: { targetType: 'DONATION', targetId: d.id, reason: 'Again please' } })).status, 409, 'one report per person per target');
  const reports = await admin('GET /admin/reports');
  assert.equal(reports.items[0].targetUser.openReports, 1);
  await admin('POST /admin/reports/resolve', { body: { id: reports.items[0].id, action: 'SUSPEND', note: 'Confirmed misuse' } });
  assert.equal((await call('donor', 'POST /donations', { body: {} })).status, 403, 'suspended accounts are blocked');
  assert.equal((await ok('donor', 'GET /me')).profile.suspended, true);
  await admin('POST /admin/users/{id}/moderate', { id: 'donor', body: { action: 'UNSUSPEND', note: 'Appeal accepted' } });
  assert.equal((await ok('donor', 'GET /me')).profile.suspended, false);
  assert.ok((await admin('GET /admin/users')).items.length >= 2);
  assert.ok((await admin('GET /admin/allocation-history')).admin.some((x: any) => x.action === 'REPORT_SUSPEND'));
});

test('Scenario 7 — ratings, private thank-you notes, duplicate prevention and trust tiers', async () => {
  const w = setup();
  await profile('donor', 'DONOR');
  await verified(w, 'ngo', 'NGO');
  for (let i = 0; i < 5; i++) {
    await liveDonation('donor', { quantity: 1, size: 'M', name: `Jacket ${i}` });
    const r = await request('ngo', { quantity: 1, size: 'M' });
    const a = (await mine('donor')).find((x: any) => x.requestId === r.id);
    await ok('donor', 'POST /allocations/{id}/status', { id: a.id, body: { status: 'ACCEPTED' } });
    const code = (await mine('donor')).find((x: any) => x.id === a.id).handoverCode;
    assert.equal((await call('ngo', 'POST /allocations/{id}/rating', { id: a.id, body: { target: 'DONOR', score: 5 } })).status, 409, 'cannot rate before completion');
    await ok('ngo', 'POST /allocations/{id}/confirm', { id: a.id, body: { code } });
    await ok('ngo', 'POST /allocations/{id}/rating', { id: a.id, body: { target: 'DONOR', score: 5, comment: 'Lovely' } });
    assert.equal((await call('ngo', 'POST /allocations/{id}/rating', { id: a.id, body: { target: 'DONOR', score: 1 } })).status, 409, 'duplicate rating');
    assert.equal((await call('ngo', 'POST /allocations/{id}/rating', { id: a.id, body: { target: 'VOLUNTEER', score: 5 } })).status, 403, 'no volunteer on this delivery');
    if (i === 0) {
      assert.equal((await ok('donor', 'GET /me')).profile.trustTier, 'VERIFIED');
      await ok('ngo', 'POST /allocations/{id}/thank-you', { id: a.id, body: { message: 'Thank you, the children loved them!' } });
      assert.equal((await call('ngo', 'POST /allocations/{id}/thank-you', { id: a.id, body: { message: 'Again' } })).status, 409);
      const notes = await ok('donor', 'GET /notes/mine');
      assert.equal(notes.items[0].message, 'Thank you, the children loved them!');
      assert.equal((await ok('stranger', 'GET /notes/mine').catch(() => ({ items: [] }))).items.length, 0);
    }
    // Requests are deduplicated per category+size, so the old one must be done first.
  }
  const me = (await ok('donor', 'GET /me')).profile;
  assert.equal(me.completedDonations, 5);
  assert.equal(me.rating, 5);
  assert.equal(me.trustTier, 'TRUSTED');
  // Trusted donors with high AI confidence skip manual review (random() stub = 0.99 > spot-check rate).
  const fast = await donate('donor', { size: 'L' });
  assert.equal(fast.status, 'AVAILABLE');
  assert.equal((await ok('donor', 'GET /ratings/mine')).items.length, 5);
});

test('Security — roles cannot be self-assigned, foreign uploads rejected, admin routes guarded', async () => {
  setup();
  assert.equal((await call('x', 'PUT /me', { body: { displayName: 'X', city: 'Pune', role: 'ADMIN' } })).status, 400);
  await profile('x', 'NGO');
  assert.equal((await ok('x', 'GET /me')).profile.verificationStatus, 'NOT_SUBMITTED', 'requested role is not granted');
  await profile('y', 'DONOR');
  const { key } = await ok('y', 'POST /uploads/presigned-url', { body: { contentType: 'image/jpeg' } });
  assert.equal((await call('x', 'POST /ai/recognize-clothing', { body: { imageKey: key } })).status, 403);
  assert.equal((await call('y', 'POST /uploads/presigned-url', { body: { contentType: 'application/pdf' } })).status, 400, 'PDFs only for verification');
  for (const route of ['GET /admin/pending-donations', 'GET /admin/users', 'GET /admin/reports', 'GET /admin/issues', 'GET /admin/allocation-board'])
    assert.equal((await call('y', route)).status, 403, route);
  assert.equal((await call(null, 'GET /me')).status, 401);
  assert.equal((await call('y', 'POST /donations/{id}/approve', { id: 'abc', body: { approve: true } })).status, 403);
  assert.equal((await call('y', 'GET /nope')).status, 404);
  assert.equal((await call('y', 'POST /allocations/{id}/cancel', { id: '../../x', body: {} })).status, 400, 'path ids are validated');
});

test('AI unavailable — recognition degrades gracefully and verification goes to manual review', async () => {
  const w = setup();
  w.ai.fail = true;
  await profile('d', 'DONOR');
  const { key } = await ok('d', 'POST /uploads/presigned-url', { body: { contentType: 'image/jpeg' } });
  assert.equal((await call('d', 'POST /ai/recognize-clothing', { body: { imageKey: key } })).status, 502);
  const res = await verified(w, 'n', 'NGO');
  assert.equal(res.status, 'PENDING');
  assert.equal((await admin('GET /admin/verifications', { qs: { status: 'VERIFIED' } })).items[0].flag, 'AI_UNAVAILABLE');
});
