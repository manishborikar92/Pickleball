import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as delay } from 'node:timers/promises';
import test from 'node:test';
import request from 'supertest';
import { createAdminOperationsFixture, dateOffset, timeValue } from '../helpers/admin-operations-fixture.js';
import { createBookingsRepository } from '../../src/modules/bookings/bookings.repository.js';
import { createAdminCalendarRepository } from '../../src/modules/venues/admin-calendar.repository.js';
import { createAdminCourtsService } from '../../src/modules/venues/admin-courts.service.js';
import { toDateValue } from '../../src/modules/bookings/booking-time.js';
import { seedVenueCourts } from '../../prisma/seed-courts.mjs';

const api = '/api/v1';
const auth = (call, person) => call.set('Authorization', `Bearer ${person.token}`);
const change = (court, fields) => ({ expected_updated_at: court.updatedAt.toISOString(), ...fields });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

test('admin courts are venue scoped and preserve reservations and court identity', async (t) => {
  const fixture = await createAdminOperationsFixture();
  t.after(() => fixture.cleanUp());
  const { prisma, venue, today } = fixture;
  const admin = await fixture.person('super_admin');
  const manager = await fixture.person('manager');
  const staff = await fixture.person('staff');
  const customer = await fixture.person(null, 'customer_otp');
  const linkedOtp = await fixture.person('super_admin', 'customer_otp');
  const foreign = await createAdminOperationsFixture({ app: fixture.app });
  t.after(() => foreign.cleanUp());
  const foreignCourt = await foreign.court('Foreign Court');
  const http = request(fixture.app);
  const base = `${api}/admin/venues/${venue.id}`;
  const tomorrow = dateOffset(today, 1);
  const url = (id) => `${base}/courts/${id}`;
  const patch = (id, fields, person = admin) => auth(http.patch(url(id)), person).send(fields);
  const read = (id) => prisma.court.findUniqueOrThrow({ where: { id } });
  const available = async (date = tomorrow) => (await http.get(`${api}/venues/${venue.id}/availability`).query({ date }).expect(200)).body.data.courts;
  const selection = (ids, date = tomorrow, start = '14:00') => ({ court_ids: ids, slot_date: date, slot_start_times: [start] });
  const hold = (ids, person = customer) => auth(http.post(`${api}/bookings/hold`), person).send({ ...selection(ids), venue_id: venue.id });

  await t.test('strict permission, validation, identity, metadata and optimistic concurrency', async () => {
    const court = await fixture.court('Original');
    await http.get(`${base}/courts`).expect(401);
    await http.patch(url(court.id)).send(change(court, { name: 'Denied' })).expect(401);
    for (const person of [manager, staff, customer, linkedOtp]) {
      await auth(http.get(`${base}/courts`), person).expect(403);
      await patch(court.id, change(court, { name: 'Denied' }), person).expect(403);
    }
    await auth(http.get(`${api}/admin/venues/${foreign.venue.id}/courts`), admin).expect(403);
    await patch(foreignCourt.id, change(foreignCourt, { name: 'Foreign' })).expect(404);
    await patch(randomUUID(), change(court, { name: 'Missing' })).expect(404);
    await patch('bad-id', change(court, { name: 'Bad' })).expect(400);
    for (const input of [
      {}, { name: 'No revision' }, change(court, {}), change(court, { name: '  ' }),
      change(court, { name: 'x'.repeat(101) }), change(court, { surface_type: ' ' }),
      change(court, { surface_type: 'x'.repeat(51) }), change(court, { status: 'closed' }),
      change(court, { name: 'Court\0name' }), change(court, { surface_type: 'Hard\0' }),
      change(court, { cover_image_url: 'https://example.com/court.png' }),
      { name: 'Bad revision', expected_updated_at: '2026-12-01' },
    ]) await patch(court.id, input).expect(400);
    const list = await auth(http.get(`${base}/courts`), admin).expect(200);
    assert.equal(list.headers['cache-control'], 'no-store');
    assert.equal(list.body.data.find(({ id }) => id === court.id).updated_at, court.updatedAt.toISOString());
    const update = change(court, { name: ' Renamed ', surface_type: ' Hard ', status: 'maintenance' });
    const saved = await patch(court.id, update).expect(200);
    assert.equal(saved.body.data.name, 'Renamed');
    assert.equal(saved.body.data.surface_type, 'Hard');
    assert.equal(saved.body.data.status, 'maintenance');
    assert.equal(saved.body.data.cover_image_url, court.coverImageUrl);
    assert.notEqual(saved.body.data.updated_at, court.updatedAt.toISOString());
    const replay = await patch(court.id, update).expect(200);
    assert.equal(replay.body.data.updated_at, saved.body.data.updated_at);
    const stale = await patch(court.id, change(court, { name: 'Stale edit' })).expect(409);
    assert.equal(stale.body.data.code, 'COURT_UPDATE_CONFLICT');
    const conflict = await Promise.all([
      patch(court.id, { expected_updated_at: saved.body.data.updated_at, name: 'Writer A' }),
      patch(court.id, { expected_updated_at: saved.body.data.updated_at, name: 'Writer B' }),
    ]);
    assert.deepEqual(conflict.map(({ status }) => status).sort(), [200, 409]);
    assert.equal((await read(court.id)).name, conflict.find(({ status }) => status === 200).body.data.name);
    const cleared = await patch(court.id, change(await read(court.id), { surface_type: null, status: 'offline' })).expect(200);
    assert.equal(cleared.body.data.surface_type, null);
    assert.equal((await available()).some(({ court_id }) => court_id === court.id), false);
    await patch(court.id, change(await read(court.id), { status: 'active' })).expect(200);
    assert.ok((await available()).some(({ court_id }) => court_id === court.id));
    const publicVenue = await http.get(`${api}/venues/${venue.id}`).expect(200);
    const publicCourt = publicVenue.body.data.courts.find(({ id }) => id === court.id);
    assert.equal(publicCourt.name, (await read(court.id)).name);
    assert.equal(publicCourt.surface_type, null);
    assert.equal(publicCourt.updated_at, undefined);
    await prisma.court.update({ where: { id: court.id }, data: { deletedAt: new Date() } });
    await patch(court.id, change(await read(court.id), { name: 'Deleted' })).expect(404);
    const current = await auth(http.get(`${base}/courts`), admin).expect(200);
    assert.equal(current.body.data.some(({ id }) => id === court.id), false);
    const restricted = await fixture.person('super_admin');
    await prisma.adminCredential.update({ where: { userId: restricted.user.id }, data: { forcePasswordChange: true } });
    await patch(court.id, change(court, { name: 'Restricted' }), restricted).expect(403);
    await prisma.authSession.update({ where: { id: restricted.sessionId }, data: { status: 'revoked', revokedAt: new Date() } });
    await auth(http.get(`${base}/courts`), restricted).expect(401);
  });

  await t.test('active commitments block a closure; past, released and administrative intervals remain intact', async () => {
    const court = await fixture.court('Commitments');
    const second = await fixture.court('Multi-court');
    const unrelated = await fixture.court('Unrelated');
    const created = await hold([court.id, second.id]).expect(201);
    const bookingId = created.body.data.booking_id;
    const blocked = await patch(court.id, change(court, { name: 'Atomic failure', status: 'offline' })).expect(409);
    assert.equal(blocked.body.data.code, 'COURT_BOOKING_CONFLICT');
    assert.equal(blocked.body.data.booking_id, bookingId);
    assert.equal((await read(court.id)).name, court.name);
    assert.equal((await read(court.id)).status, 'active');
    await patch(second.id, change(second, { status: 'maintenance' })).expect(409);
    await patch(unrelated.id, change(unrelated, { status: 'offline' })).expect(200);
    await prisma.booking.update({ where: { id: bookingId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    await patch(court.id, change(court, { status: 'maintenance' })).expect(200);
    const stillHeld = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { slots: true } });
    assert.equal(stillHeld.status, 'pending_payment');
    assert.equal(stillHeld.slots.length, 2);
    await patch(court.id, change(await read(court.id), { status: 'active' })).expect(200);

    const bookSlot = async (status, date, from, to, bookingType = 'online') => {
      const slotDate = toDateValue(date), slotStartTime = timeValue(from), slotEndTime = timeValue(to);
      return prisma.booking.create({ data: {
        venueId: venue.id, userId: customer.user.id, slotDate, sessionStartTime: slotStartTime,
        sessionEndTime: slotEndTime, sessionDurationMins: 60, courtCount: 1, slotUnitCount: 1,
        status, bookingType, baseAmount: 500, totalAmount: 500,
        slots: { create: { courtId: court.id, slotDate, slotStartTime, slotEndTime, status, unitPrice: 500 } },
      } });
    };
    await bookSlot('confirmed', today, '01:00', '02:00');
    await bookSlot('completed', dateOffset(today, -1), '14:00', '15:00');
    await bookSlot('cancelled', tomorrow, '10:00', '11:00');
    const walkIn = await auth(http.post(`${base}/bookings/walk-in`), staff).set('Idempotency-Key', randomUUID()).send({
      ...selection([court.id], today, '12:00'), player_name: 'Walk-in player', player_phone: fixture.newPhone(),
      payment_method: 'cash', amount_paid: 500,
    }).expect(201);
    await patch(court.id, change(await read(court.id), { status: 'offline' })).expect(409);
    await prisma.$transaction([
      prisma.booking.update({ where: { id: walkIn.body.data.id }, data: { status: 'completed' } }),
      prisma.bookingSlot.updateMany({ where: { bookingId: walkIn.body.data.id }, data: { status: 'completed' } }),
    ]);
    const future = await bookSlot('confirmed', dateOffset(today, 30), '10:00', '11:00');
    const futureConflict = await patch(court.id, change(await read(court.id), { status: 'offline' })).expect(409);
    assert.equal(futureConflict.body.data.booking_id, future.id);
    await prisma.booking.delete({ where: { id: future.id } });
    const block = await auth(http.post(`${base}/bookings/block`), staff).set('Idempotency-Key', randomUUID()).send({
      ...selection([court.id], tomorrow, '18:00'), reason: 'Inspection',
    }).expect(201);
    await patch(court.id, change(await read(court.id), { status: 'offline' })).expect(200);
    assert.equal((await available()).some(({ court_id }) => court_id === court.id), false);
    await hold([court.id]).expect(400);
    await http.post(`${api}/bookings/price-preview`).send({ ...selection([court.id]), venue_id: venue.id }).expect(400);
    await auth(http.post(`${base}/bookings/walk-in/price-preview`), staff).send(selection([court.id], today, '15:00')).expect(400);
    await auth(http.post(`${base}/bookings/block`), staff).set('Idempotency-Key', randomUUID()).send({ ...selection([court.id]), reason: 'Denied' }).expect(400);
    await patch(court.id, change(await read(court.id), { status: 'active' })).expect(200);
    assert.equal((await available()).find(({ court_id }) => court_id === court.id).slots.find(({ start_time }) => start_time === '18:00').status, 'blocked');
    assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: block.body.data.id } })).status, 'admin_block');
  });

  await t.test('competing reservation writes and closure serialize at the venue lock', async () => {
    const payer = await fixture.person(null, 'customer_otp');
    const court = await fixture.court('Competing hold');
    const [closure, reservation] = await Promise.all([
      patch(court.id, change(court, { status: 'offline' })), hold([court.id], payer),
    ]);
    assert.ok((closure.status === 200 && reservation.status === 400) || (closure.status === 409 && reservation.status === 201));
    assert.equal((await read(court.id)).status, closure.status === 200 ? 'offline' : 'active');
    const walkCourt = await fixture.court('Competing walk-in');
    const [walkClosure, walk] = await Promise.all([
      patch(walkCourt.id, change(walkCourt, { status: 'maintenance' })),
      auth(http.post(`${base}/bookings/walk-in`), staff).set('Idempotency-Key', randomUUID()).send({
        ...selection([walkCourt.id], today, '13:00'), player_name: 'Walk-in race', player_phone: fixture.newPhone(), payment_method: 'cash', amount_paid: 500,
      }),
    ]);
    assert.ok((walkClosure.status === 200 && walk.status === 400) || (walkClosure.status === 409 && walk.status === 201));
    const blockCourt = await fixture.court('Competing block');
    const [blockClosure, block] = await Promise.all([
      patch(blockCourt.id, change(blockCourt, { status: 'offline' })),
      auth(http.post(`${base}/bookings/block`), staff).set('Idempotency-Key', randomUUID()).send({ ...selection([blockCourt.id]), reason: 'Race' }),
    ]);
    assert.equal(blockClosure.status, 200);
    assert.ok([201, 400].includes(block.status));
    assert.equal((await read(blockCourt.id)).status, 'offline');
  });

  const paymentFixture = async (court, walletCredits) => {
    const payer = await fixture.person(null, 'customer_otp');
    await prisma.user.update({ where: { id: payer.user.id }, data: { walletCredits } });
    const booking = await hold([court.id], payer).expect(201);
    const bookingId = booking.body.data.booking_id;
    await auth(http.post(`${api}/bookings/${bookingId}/waiver`), payer).send({ time_acknowledged: true, policy_accepted: true }).expect(200);
    return { payer, bookingId };
  };
  const waitForBookingLock = async (queryPattern) => {
    for (let attempt = 0; attempt < 60; attempt += 1) {
      const [waiting] = await prisma.$queryRaw`SELECT count(*)::int AS count FROM pg_stat_activity
        WHERE datname = current_database() AND wait_event_type = 'Lock' AND query LIKE ${queryPattern}`;
      if (waiting.count) return;
      await delay(25);
    }
    assert.fail(`Expected a booking row lock wait for ${queryPattern}`);
  };

  for (const mode of ['wallet', 'razorpay']) {
    await t.test(`${mode} confirmation started before expiry blocks a concurrent court closure`, async () => {
      const court = await fixture.court(`Payment race ${mode}`);
      const { payer, bookingId } = await paymentFixture(court, mode === 'wallet' ? 500 : 250);
      const repository = createBookingsRepository({ prisma });
      let capture;
      if (mode === 'razorpay') {
        const { payment } = await repository.reservePayment({ bookingId, userId: payer.user.id, useWalletCredits: true, clock: () => new Date() });
        const ref = payment.id.replaceAll('-', '');
        await prisma.payment.update({ where: { id: payment.id }, data: { razorpayOrderId: `order_${ref}`, status: 'initiated' } });
        capture = { paymentId: payment.id, capture: { orderId: `order_${ref}`, id: `pay_${ref}`, currency: 'INR', amount: 25000, method: 'upi', refundedAmount: 0 } };
      }
      // Model the confirmation's earlier clock reading while its write is still in flight.
      const expiry = new Date(Date.now() - 1000);
      await prisma.booking.update({ where: { id: bookingId }, data: { expiresAt: expiry } });
      const clock = () => new Date(expiry.getTime() - 1000);
      const entered = deferred(), release = deferred();
      const confirming = createBookingsRepository({ prisma, rewardIssuance: {
        issueForBooking: async () => { entered.resolve(); await release.promise; },
      } });
      const payment = mode === 'wallet'
        ? confirming.reservePayment({ bookingId, userId: payer.user.id, useWalletCredits: true, clock })
        : confirming.applyRazorpayCapture({ ...capture, bookingId, clock });
      await Promise.race([entered.promise, payment.then(() => assert.fail('Confirmation did not pause before commit'))]);
      const closure = patch(court.id, change(court, { status: 'offline' })).then((response) => response);
      try { await waitForBookingLock('%SELECT b.id FROM bookings b%'); }
      finally { release.resolve(); await Promise.allSettled([payment, closure]); }
      const [confirmed, rejected] = await Promise.all([payment, closure]);
      assert.equal(confirmed.booking.status, 'confirmed');
      assert.equal(rejected.status, 409);
      assert.equal(rejected.body.data.booking_id, bookingId);
      assert.equal((await read(court.id)).status, 'active');
      assert.equal(await prisma.walletTransaction.count({ where: { bookingId, type: 'credit_redeemed' } }), 1);
      assert.equal(await prisma.refund.count({ where: { payment: { bookingId } } }), 0);
    });
  }

  await t.test('closure wins over an expired hold and late capture restores credit exactly once', async () => {
    const court = await fixture.court('Expired capture');
    const { payer, bookingId } = await paymentFixture(court, 250);
    const bookings = createBookingsRepository({ prisma });
    const { payment } = await bookings.reservePayment({ bookingId, userId: payer.user.id, useWalletCredits: true, clock: () => new Date() });
    const ref = payment.id.replaceAll('-', '');
    await prisma.payment.update({ where: { id: payment.id }, data: { razorpayOrderId: `order_${ref}`, status: 'initiated' } });
    await prisma.booking.update({ where: { id: bookingId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const repository = createAdminCalendarRepository({ prisma });
    const entered = deferred(), release = deferred();
    const courts = createAdminCourtsService({ repository: {
      ...repository,
      lockPendingCourtBookings: async (...args) => { await repository.lockPendingCourtBookings(...args); entered.resolve(); await release.promise; },
    } });
    const closure = courts.updateCourt({ venueId: venue.id, courtId: court.id, input: change(court, { status: 'offline' }),
      principal: { subject: admin.user.id, sessionId: admin.sessionId, authMethod: 'admin_password' } });
    await Promise.race([entered.promise, closure.then(() => assert.fail('Closure did not acquire the booking lock'))]);
    const capture = { bookingId, paymentId: payment.id, clock: () => new Date(), capture: {
      orderId: `order_${ref}`, id: `pay_${ref}`, currency: 'INR', amount: 25000, method: 'upi', refundedAmount: 0,
    } };
    const paid = bookings.applyRazorpayCapture(capture);
    try { await waitForBookingLock('%SELECT id FROM bookings WHERE id = %FOR NO KEY UPDATE%'); }
    finally { release.resolve(); await Promise.allSettled([closure, paid]); }
    assert.equal((await closure).status, 'offline');
    assert.equal((await paid).booking.status, 'expired');
    await bookings.applyRazorpayCapture(capture);
    assert.equal(await prisma.refund.count({ where: { paymentId: payment.id, status: 'queued' } }), 1);
    assert.equal(await prisma.walletTransaction.count({ where: { bookingId, type: 'credit_issued' } }), 1);
    assert.equal(Number((await prisma.user.findUniqueOrThrow({ where: { id: payer.user.id } })).walletCredits), 250);
    assert.equal((await read(court.id)).status, 'offline');
  });
});

test('court seeding preserves operator-managed fields and relationships on repeated initialization', async (t) => {
  const fixture = await createAdminOperationsFixture();
  t.after(() => fixture.cleanUp());
  const { prisma, venue } = fixture;
  const admin = await fixture.person('super_admin');
  await seedVenueCourts(prisma, venue.id);
  const existing = await prisma.court.findFirstOrThrow({ where: { venueId: venue.id, displayOrder: 1 }, include: { schedules: true } });
  const url = `${api}/admin/venues/${venue.id}/courts/${existing.id}`;
  await auth(request(fixture.app).patch(url), admin).send(change(existing, { name: 'Renamed launch court', surface_type: null, status: 'offline' })).expect(200);
  await seedVenueCourts(prisma, venue.id);
  const courts = await prisma.court.findMany({ where: { venueId: venue.id }, orderBy: { displayOrder: 'asc' }, include: { schedules: true } });
  assert.equal(courts.length, 2);
  assert.equal(courts[0].id, existing.id);
  assert.equal(courts[0].name, 'Renamed launch court');
  assert.equal(courts[0].surfaceType, null);
  assert.equal(courts[0].status, 'offline');
  assert.deepEqual(courts[0].schedules.map(({ id }) => id), existing.schedules.map(({ id }) => id));
  await prisma.court.create({ data: { venueId: venue.id, name: 'Ambiguous position', environment: 'outdoor', displayOrder: 1 } });
  await assert.rejects(seedVenueCourts(prisma, venue.id), /Review the existing courts/);
  assert.equal((await prisma.court.findUniqueOrThrow({ where: { id: existing.id } })).status, 'offline');
});

test('court seeding adopts a uniquely unassigned legacy launch court and rejects ambiguous names', async (t) => {
  const fixture = await createAdminOperationsFixture();
  t.after(() => fixture.cleanUp());
  const { prisma, venue } = fixture;
  const original = await fixture.court('Court 1');
  await prisma.court.update({ where: { id: original.id }, data: { surfaceType: 'Legacy surface', status: 'maintenance' } });
  const duplicate = await fixture.court('Court 1');
  await assert.rejects(seedVenueCourts(prisma, venue.id), /Review the existing courts named Court 1/);
  await prisma.court.update({ where: { id: duplicate.id }, data: { name: 'Another court' } });
  await seedVenueCourts(prisma, venue.id);
  const launch = await prisma.court.findFirstOrThrow({ where: { venueId: venue.id, displayOrder: 1 }, include: { schedules: true } });
  assert.equal(launch.id, original.id);
  assert.equal(launch.surfaceType, 'Legacy surface');
  assert.equal(launch.status, 'maintenance');
  assert.equal(launch.schedules.length, 1);
  assert.equal(await prisma.court.count({ where: { venueId: venue.id, name: 'Court 1' } }), 1);
});
