import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { createAdminOperationsFixture, dateOffset, timeValue } from '../helpers/admin-operations-fixture.js';
import { getBookingStartUtc, toDateValue, venueDayBounds } from '../../src/modules/bookings/booking-time.js';
import { createBookingsRepository } from '../../src/modules/bookings/bookings.repository.js';
import { createNotificationsRepository } from '../../src/modules/notifications/notifications.repository.js';

const auth = (call, person) => call.auth(person.token, { type: 'bearer' });
const mutation = (call, person, key = randomUUID()) => auth(call, person).set('Idempotency-Key', key);
const api = '/api/v1';

test('venue overview and cancellation preserve the live calendar and ledger', async (t) => {
  const fixture = await createAdminOperationsFixture();
  let other;
  t.after(async () => {
    if (other) await other.cleanUp();
    await fixture.cleanUp();
  });
  const { prisma, venue, today } = fixture;
  const manager = await fixture.person('manager');
  const staff = await fixture.person('staff');
  const player = await fixture.person(null, 'customer_otp');
  const court = await fixture.court('Main');
  const second = await fixture.court('Second');
  other = await createAdminOperationsFixture({ app: fixture.app });
  const foreignCourt = await other.court('Foreign');
  const http = request(fixture.app);
  const base = `${api}/admin/venues/${venue.id}`;
  const tomorrow = dateOffset(today, 1);
  const now = new Date();
  const day = venueDayBounds(now, venue.timezone);
  const selection = (courtId, date, start) => ({ court_ids: [courtId], slot_date: date, slot_start_times: [start] });
  const available = async (courtId, date, start) => {
    const { body } = await http.get(`${api}/venues/${venue.id}/availability`).query({ date }).expect(200);
    return body.data.courts.find(({ court_id }) => court_id === courtId).slots.find(({ start_time }) => start_time === start).status;
  };
  const createBooking = async ({ start, end, status = 'confirmed', total = 500, credits = 0,
    type = 'online', date = today, courtId = court.id, userId = player.user.id, venueId = venue.id, expiresAt, gateway, capturedAt = now }) => {
    const slotDate = toDateValue(date);
    const result = await prisma.booking.create({ data: {
      venueId, userId, slotDate, bookingType: type, status, expiresAt, sessionStartTime: timeValue(start), sessionEndTime: timeValue(end),
      sessionDurationMins: 60, courtCount: 1, slotUnitCount: 1, baseAmount: total, totalAmount: total, creditsApplied: credits,
      slots: { create: { courtId, slotDate, slotStartTime: timeValue(start), slotEndTime: timeValue(end), status, unitPrice: total } },
    } });
    if (!gateway) return { booking: result };
    const ref = randomUUID().replaceAll('-', '');
    const payment = await prisma.payment.create({ data: {
      bookingId: result.id, gateway, amount: gateway === 'wallet' ? 0 : total - credits, status: 'success',
      currency: 'INR', appliedAt: status === 'expired' ? null : now,
      ...(gateway === 'razorpay' ? { receipt: ref, razorpayOrderId: `order_${ref}`, razorpayPaymentId: `pay_${ref}`, capturedAt } : {}),
    } });
    return { booking: result, payment };
  };
  const cancel = (id, admin = manager, key = randomUUID(), reason = 'Facility closure') => (
    mutation(http.post(`${base}/bookings/${id}/cancel`), admin, key).send({ reason })
  );
  const overview = async () => (await auth(http.get(`${base}/overview`), manager).expect(200)).body.data;
  const refund = (payment, amount, status = 'processed') => prisma.refund.create({ data: {
    paymentId: payment.id, razorpayPaymentId: payment.razorpayPaymentId,
    razorpayRefundId: `rf_${randomUUID().replaceAll('-', '')}`, amount, status, reason: 'Test refund',
    processedAt: status === 'processed' ? now : null,
  } });

  await t.test('revenue uses capture cohort and cash; overview counts completed activity and active holds', async () => {
    await http.get(`${base}/overview`).expect(401);
    await auth(http.get(`${base}/overview`), player).expect(403);
    await auth(http.get(`${api}/admin/venues/${other.venue.id}/overview`), manager).expect(403);
    const empty = await overview();
    assert.equal(empty.stats.revenue_today, 0);
    assert.equal(empty.stats.utilization, 0);
    const completed = await createBooking({ start: '07:00', end: '08:00', status: 'completed', gateway: 'razorpay' });
    await refund(completed.payment, 25);
    await refund(completed.payment, 35);
    await refund(completed.payment, 15, 'failed');
    const earlier = await createBooking({ start: '06:00', end: '07:00', status: 'completed', gateway: 'razorpay', capturedAt: new Date(day.start.getTime() - 1) });
    await refund(earlier.payment, 50);
    await createBooking({ start: '08:00', end: '09:00', status: 'completed', type: 'walk_in', gateway: 'cash' });
    await createBooking({ start: '12:00', end: '13:00', status: 'pending_payment', expiresAt: new Date(Date.now() + 600000), date: tomorrow });
    await createBooking({ start: '13:00', end: '14:00', status: 'pending_payment', expiresAt: new Date(Date.now() - 1000), date: tomorrow });
    await createBooking({ start: '06:00', end: '07:00', status: 'completed', gateway: 'razorpay', venueId: other.venue.id, courtId: foreignCourt.id, userId: (await other.person(null, 'customer_otp')).user.id });
    const data = await overview();
    assert.equal(data.stats.revenue_today, 940);
    assert.equal(data.stats.pending_holds, 1);
    assert.equal(data.stats.booking_count, 3);
    assert.equal(data.stats.reserved_court_minutes, 180);
    assert.equal(data.stats.active_courts, 2);
    assert.equal(data.court_grid.find(({ court_id }) => court_id === court.id).slots.find(({ start_time }) => start_time === '07:00').status, 'booked');
    assert.equal(data.bookings.length, 3);
    const list = query => auth(http.get(base + '/bookings'), manager).query(query).expect(200);
    const booked = await list({ group: 'booked_sessions', from: today, to: today, limit: 1, page: 99 });
    assert.equal(booked.body.meta.pagination.total, data.stats.booking_count);
    assert.equal(booked.body.meta.pagination.page, 3);
    assert.equal((await list({ group: 'live_holds' })).body.meta.pagination.total, data.stats.pending_holds);
    assert.equal((await list({ booking_type: 'walk_in' })).body.data.length, 1);
    await auth(http.get(base + '/bookings'), manager).query({ booking_type: 'walk_in', status: 'confirmed' }).expect(400);
  });

  await t.test('cash cancellation is atomic, idempotent and voids booking messages', async () => {
    await prisma.notificationSetting.create({ data: { venueId: venue.id, reviewRequestsEnabled: true } });
    const phone = fixture.newPhone();
    const walkIn = await mutation(http.post(`${base}/bookings/walk-in`), staff).send({
      ...selection(court.id, today, '11:00'), player_phone: phone, player_name: 'Cash Player', payment_method: 'cash', amount_paid: 500,
    }).expect(201);
    const id = walkIn.body.data.id;
    await cancel(id, staff).expect(403);
    const key = randomUUID();
    const both = await Promise.all([cancel(id, manager, key), cancel(id, manager, key)]);
    assert.deepEqual(both.map(({ status }) => status), [200, 200], JSON.stringify(both.map(({ body }) => body)));
    assert.deepEqual(both.map(({ body }) => body.data.replay).sort(), [false, true]);
    assert.equal(both[0].body.data.credit_issued, 500);
    const saved = await prisma.booking.findUniqueOrThrow({ where: { id }, include: { user: true, slots: true, notifications: true, walletTransactions: true } });
    assert.equal(saved.status, 'cancelled');
    assert.equal(saved.slots[0].status, 'cancelled');
    assert.equal(Number(saved.user.walletCredits), 500);
    assert.equal(saved.walletTransactions.length, 1);
    assert.equal(saved.walletTransactions[0].issuedBy, manager.user.id);
    assert.ok(saved.notifications.length);
    assert.ok(saved.notifications.every(({ status }) => status === 'cancelled'));
    await cancel(id, manager, key, 'Different reason').expect(409);
    await cancel(id).expect(409);
    assert.equal(await available(court.id, today, '11:00'), 'available');
    assert.equal((await overview()).stats.revenue_today, 1440);
    assert.equal(await prisma.adminAuditEvent.count({ where: { resourceId: id, action: 'booking:cancelled' } }), 1);
  });

  await t.test('mixed payment, wallet-only and free bookings credit the approved settled value', async () => {
    const mixed = await createBooking({ start: '14:00', end: '15:00', credits: 200, gateway: 'razorpay' });
    await refund(mixed.payment, 50);
    const wallets = await Promise.all([cancel(mixed.booking.id), cancel(mixed.booking.id)]);
    assert.deepEqual(wallets.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(wallets.find(({ status }) => status === 200).body.data.credit_issued, 450);
    const wallet = await createBooking({ start: '15:00', end: '16:00', credits: 500, gateway: 'wallet' });
    assert.equal((await cancel(wallet.booking.id).expect(200)).body.data.credit_issued, 500);
    const free = await createBooking({ start: '16:00', end: '17:00', total: 0, gateway: 'wallet' });
    const key = randomUUID();
    assert.equal((await cancel(free.booking.id, manager, key).expect(200)).body.data.wallet_transaction_id, null);
    assert.equal((await cancel(free.booking.id, manager, key).expect(200)).body.data.replay, true);
    assert.equal(await prisma.walletTransaction.count({ where: { bookingId: free.booking.id } }), 0);
    assert.equal(Number((await prisma.user.findUniqueOrThrow({ where: { id: player.user.id } })).walletCredits), 950);
  });

  await t.test('state, exact cutoff, foreign associations and rollback are enforced', async () => {
    const completed = await createBooking({ start: '10:00', end: '11:00', status: 'completed', gateway: 'wallet', credits: 500 });
    await cancel(completed.booking.id).expect(409);
    const booking = (await createBooking({ start: '17:00', end: '18:00', credits: 500, gateway: 'wallet' })).booking;
    const repository = createBookingsRepository({ prisma });
    await prisma.authSession.update({ where: { id: manager.sessionId }, data: { expiresAt: new Date(Date.now() + 86400000) } });
    const context = { venueId: venue.id, id: booking.id, principal: { subject: manager.user.id, sessionId: manager.sessionId, authMethod: 'admin_password' },
      requestKey: randomUUID(), reason: 'Closure', requestId: 'test-cancellation' };
    await assert.rejects(repository.cancelAdminBooking({ ...context, clock: () => getBookingStartUtc(booking, venue.timezone) }),
      (error) => error.details.code === 'BOOKING_ALREADY_STARTED');
    await prisma.user.update({ where: { id: player.user.id }, data: { walletCredits: 99999999.99 } });
    await cancel(booking.id).expect(409);
    assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: booking.id } })).status, 'confirmed');
    assert.equal(await prisma.walletTransaction.count({ where: { bookingId: booking.id } }), 0);
    await prisma.user.update({ where: { id: player.user.id }, data: { walletCredits: 950 } });
    // An inconsistent child count must roll back the transition.
    await prisma.booking.update({ where: { id: booking.id }, data: { slotUnitCount: 2 } });
    await cancel(booking.id).expect(409);
    assert.equal((await prisma.bookingSlot.findFirstOrThrow({ where: { bookingId: booking.id } })).status, 'confirmed');
    await prisma.booking.update({ where: { id: booking.id }, data: { slotUnitCount: 1 } });
    await createBooking({ start: '07:00', end: '08:00', status: 'completed', venueId: other.venue.id, courtId: foreignCourt.id });
    await cancel(booking.id).expect(403);
    const list = await auth(http.get(`${base}/bookings`).query({ status: 'confirmed' }), manager).expect(200);
    assert.equal(list.body.data.find(({ id }) => id === booking.id).cancellation_credit, null);
    await auth(http.post(`${api}/admin/venues/${other.venue.id}/bookings/${booking.id}/cancel`), manager).set('Idempotency-Key', randomUUID()).send({ reason: 'Closure' }).expect(403);
  });

  await t.test('court-specific timed exceptions and venue-wide closures reduce capacity', async () => {
    const baseline = await overview();
    const create = (input) => http.post(base + '/exceptions').send({ exception_date: today, ...input });
    const timed = { court_id: second.id, exception_type: 'blocked', open_time: '16:15', close_time: '16:45' };
    await auth(create(timed), staff).expect(403);
    const exception = (await auth(create(timed), manager).expect(201)).body.data;
    const changed = await overview();
    assert.equal(changed.stats.capacity_court_minutes, baseline.stats.capacity_court_minutes - 60);
    assert.equal(changed.stats.reserved_court_minutes, baseline.stats.reserved_court_minutes);
    const percentage = 100 * changed.stats.reserved_court_minutes / changed.stats.capacity_court_minutes;
    assert.equal(changed.stats.utilization, Number(percentage.toFixed(2)));
    assert.equal(await available(second.id, today, '16:00'), 'blocked');
    assert.notEqual(await available(court.id, today, '16:00'), 'blocked');
    const selectionOnClosure = selection(second.id, today, '16:00');
    await auth(http.post(base + '/bookings/walk-in/price-preview'), staff).send(selectionOnClosure).expect(409);
    await auth(http.post(api + '/bookings/hold'), player).send({ ...selectionOnClosure, venue_id: venue.id }).expect(409);
    await auth(http.delete(base + '/exceptions/' + exception.id), manager)
      .query({ expected_updated_at: exception.updated_at }).expect(204);
    assert.equal((await overview()).stats.capacity_court_minutes, baseline.stats.capacity_court_minutes);

    const hours = (await auth(create({
      court_id: second.id, exception_type: 'modified_hours', open_time: '10:00', close_time: '12:30',
    }), manager).expect(201)).body.data;
    const shortened = await overview();
    assert.equal(shortened.stats.capacity_court_minutes, baseline.stats.capacity_court_minutes - 21 * 60);
    assert.equal(shortened.stats.reserved_court_minutes, baseline.stats.reserved_court_minutes);
    await auth(http.delete(base + '/exceptions/' + hours.id), manager)
      .query({ expected_updated_at: hours.updated_at }).expect(204);

    const closedDate = dateOffset(today, 2);
    const closed = await auth(http.post(base + '/exceptions'), manager).send({
      court_id: null, exception_date: closedDate, exception_type: 'closed',
    }).expect(201);
    const publicResponse = await http.get(api + '/venues/' + venue.id + '/availability').query({ date: closedDate }).expect(200);
    assert.ok(publicResponse.body.data.courts.length >= 2);
    assert.ok(publicResponse.body.data.courts.every(({ slots }) => slots.length === 0));
    await auth(http.delete(base + '/exceptions/' + closed.body.data.id), manager)
      .query({ expected_updated_at: closed.body.data.updated_at }).expect(204);
  });

  await t.test('voiding a claimed notification prevents retry resurrection', async () => {
    const booking = (await createBooking({ start: '19:00', end: '20:00', credits: 500, gateway: 'wallet', userId: (await fixture.person(null, 'customer_otp')).user.id })).booking;
    const row = await prisma.notification.create({ data: { bookingId: booking.id, venueId: venue.id, userId: booking.userId,
      type: 'reminder_t2h', status: 'sending', scheduledFor: now } });
    await cancel(booking.id).expect(200);
    const notifications = createNotificationsRepository({ prisma });
    assert.equal(await notifications.findClaimed(row.id), null);
    await notifications.releaseToScheduled({ id: row.id });
    assert.equal(await notifications.markFailed({ id: row.id, error: 'network', attempts: 0, now }), 'cancelled');
    assert.equal((await prisma.notification.findUniqueOrThrow({ where: { id: row.id } })).status, 'cancelled');
  });
});
