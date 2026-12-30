import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { createAdminOperationsFixture, dateOffset, timeValue } from '../helpers/admin-operations-fixture.js';
import { toDateValue } from '../../src/modules/bookings/booking-time.js';
import { createBookingsRepository } from '../../src/modules/bookings/bookings.repository.js';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';

const api = '/api/v1';
const auth = (call, person) => call.set('Authorization', `Bearer ${person.token}`);
const mutation = (call, person, key = randomUUID()) => auth(call, person).set('Idempotency-Key', key);
const layout = { day_of_week: [0, 1, 2, 3, 4, 5, 6], open_time: '00:00', close_time: '23:59', slot_duration_mins: 60 };

test('modified hours validate the affected courts and govern public availability and booking writes', async (t) => {
  const fixture = await createAdminOperationsFixture();
  t.after(() => fixture.cleanUp());
  const { venue, today } = fixture;
  const http = request(fixture.app);
  const base = `${api}/admin/venues/${venue.id}`;
  const manager = await fixture.person('manager');
  const customer = await fixture.person(null, 'customer_otp');
  const short = await fixture.court('60-minute court');
  const long = await fixture.court('90-minute court', { withSchedule: false });
  const unscheduled = await fixture.court('Unscheduled court', { withSchedule: false });
  const date = dateOffset(today, 1);
  const blockedDate = dateOffset(today, 2);
  const create = (exception) => auth(http.post(`${base}/exceptions`), manager).send(exception);
  const availability = (day) => http.get(`${api}/venues/${venue.id}/availability`).query({ date: day }).expect(200);
  const courtOn = (result, id) => result.body.data.courts.find(({ court_id }) => court_id === id);
  const booking = (path, courtId, day, startTime) => auth(http.post(`${api}/bookings/${path}`), customer).send({
    venue_id: venue.id, court_ids: [courtId], slot_date: day, slot_start_times: [startTime],
  });
  await auth(http.post(`${base}/schedules`), manager).send({ ...layout, court_id: long.id, slot_duration_mins: 90 }).expect(201);
  const regular = await availability(date);
  assert.equal(courtOn(regular, short.id).schedule.status, 'regular');
  assert.equal(courtOn(regular, unscheduled.id).schedule.unavailable_reason, 'no_usable_schedule');

  const modified = {
    exception_date: date, exception_type: 'modified_hours', open_time: '10:00', close_time: '11:00',
    reason: 'Private modified-hours note',
  };
  const tooShort = await create({ ...modified, court_id: long.id }).expect(400);
  assert.equal(tooShort.body.data.code, 'INVALID_MODIFIED_HOURS');
  assert.match(tooShort.body.data.errors[0].message, /90 minutes/);
  await create({ ...modified, close_time: '10:29' }).expect(400);
  await create({ exception_date: date, exception_type: 'closed', court_id: unscheduled.id }).expect(201);
  const saved = (await create(modified).expect(201)).body.data;
  assert.deepEqual(saved.courts_without_full_slot, [{ court_id: long.id, slot_duration_mins: 90 }]);
  const rejectedEdit = await auth(http.patch(`${base}/exceptions/${saved.id}`), manager)
    .send({ expected_updated_at: saved.updated_at, close_time: '10:59' }).expect(400);
  assert.equal(rejectedEdit.body.data.code, 'INVALID_MODIFIED_HOURS');

  const mixed = await availability(date);
  assert.equal(mixed.body.data.venue_closed, false);
  assert.doesNotMatch(JSON.stringify(mixed.body), /Private modified-hours note|courts_without_full_slot/);
  assert.deepEqual(courtOn(mixed, short.id).slots.map(({ start_time, end_time }) => [start_time, end_time]), [['10:00', '11:00']]);
  assert.deepEqual(courtOn(mixed, long.id).schedule, {
    status: 'unavailable', effective_hours: { open_time: '10:00', close_time: '11:00' }, unavailable_reason: 'window_too_short',
  });
  assert.equal(courtOn(mixed, unscheduled.id).schedule.status, 'closed');
  await booking('price-preview', short.id, date, '09:00').expect(409);
  await booking('hold', long.id, date, '10:00').expect(409);
  await booking('hold', short.id, date, '10:00').expect(201);

  await create({
    exception_date: blockedDate, court_id: short.id, exception_type: 'blocked', open_time: '10:15', close_time: '10:45',
  }).expect(201);
  const blocked = courtOn(await availability(blockedDate), short.id).slots.find(({ start_time }) => start_time === '10:00');
  assert.equal(blocked.status, 'blocked');
  assert.equal((await booking('hold', short.id, blockedDate, '10:00').expect(409)).body.data.code, 'SLOT_NOT_AVAILABLE');

  const fallback = { ...modified, exception_date: blockedDate, court_id: unscheduled.id };
  await create({ ...fallback, close_time: '10:59' }).expect(400);
  await create(fallback).expect(201);
  assert.equal(courtOn(await availability(blockedDate), unscheduled.id).slot_duration_mins, 60);
  await create({ exception_date: blockedDate, exception_type: 'closed', court_id: short.id }).expect(201);
  // The closed court and the court with its own override cannot qualify the venue-wide window.
  await create({ ...modified, exception_date: blockedDate }).expect(400);
  await create({ exception_date: blockedDate, exception_type: 'closed' }).expect(201);
  const venueClosed = await availability(blockedDate);
  assert.equal(venueClosed.body.data.venue_closed, true);
  assert.ok(venueClosed.body.data.courts.every(({ schedule, slots }) => schedule.status === 'closed' && !slots.length));
});

test('admin calendar and reservations enforce venue permissions and commit operational state', async (t) => {
  const fixture = await createAdminOperationsFixture();
  t.after(() => fixture.cleanUp());
  const { prisma, venue, today } = fixture;
  const http = request(fixture.app);
  const base = `${api}/admin/venues/${venue.id}`;
  const manager = await fixture.person('manager');
  const staff = await fixture.person('staff');
  const customer = await fixture.person(null, 'customer_otp');
  const court = await fixture.court('Operations Court', { withSchedule: false });
  const second = await fixture.court('Second Court');
  const other = await createAdminOperationsFixture({ app: fixture.app });
  t.after(() => other.cleanUp());
  const foreignCourt = await other.court('Foreign Court');
  const foreignSchedule = await prisma.schedule.findFirstOrThrow({ where: { courtId: foreignCourt.id } });
  const dates = { today, tomorrow: dateOffset(today, 1), later: dateOffset(today, 21) };
  const selection = (courtId, date, ...starts) => ({ court_ids: [courtId], slot_date: date, slot_start_times: starts });
  const walkIn = () => ({
    ...selection(court.id, today, '11:00'),
    player_name: 'Walk-In Player', player_phone: fixture.newPhone(), payment_method: 'cash', amount_paid: 500,
  });
  const available = (date) => http.get(`${api}/venues/${venue.id}/availability`).query({ date });
  const slotsAt = (result, id) => result.body.data.courts.find((row) => row.court_id === id).slots;

  await t.test('calendar writes are scoped, strict and reflected in public availability', async () => {
    await http.get(`${base}/schedules`).expect(401);
    await auth(http.get(`${base}/schedules`), customer).expect(403);
    await auth(http.get(`${base}/schedules`), staff).expect(403);
    await auth(http.post(`${base}/schedules`), staff).send({ ...layout, court_id: court.id }).expect(403);
    await auth(http.post(`${base}/schedules`), manager).send({ ...layout, court_id: foreignCourt.id }).expect(400);
    await auth(http.patch(`${base}/schedules/${foreignSchedule.id}`), manager).send({ expected_updated_at: foreignSchedule.updatedAt, slot_duration_mins: 30 }).expect(404);
    await auth(http.get(`${api}/admin/venues/${other.venue.id}/schedules`), manager).expect(403);
    await auth(http.post(`${base}/schedules`), manager).send({ ...layout, court_id: court.id, admin: true }).expect(400);
    const created = await auth(http.post(`${base}/schedules`), manager).send({ ...layout, court_id: court.id }).expect(201);
    const id = created.body.data.id;
    await auth(http.post(`${base}/schedules`), manager).send({ ...layout, court_id: court.id }).expect(409);
    await auth(http.patch(`${base}/schedules/${id}`), manager).send({ expected_updated_at: created.body.data.updated_at, close_time: '23:00' }).expect(200);
    const list = await auth(http.get(`${base}/schedules`), manager).expect(200);
    assert.equal(list.body.data.schedules.find((row) => row.id === id).close_time, '23:00');

    const effect = { exception_date: dates.tomorrow, exception_type: 'blocked', court_id: court.id, open_time: '11:30', close_time: '12:15' };
    const exception = { ...effect, reason: 'Private inspection note' };
    await auth(http.post(`${base}/exceptions`), manager).send({ ...exception, exception_date: '2026-02-29' }).expect(400);
    await auth(http.post(`${base}/exceptions`), manager).send({ ...exception, reason: 'Inspection\0note' }).expect(400);
    await auth(http.post(`${base}/exceptions`), manager).send({ ...exception, court_id: foreignCourt.id }).expect(400);
    await auth(http.post(`${base}/exceptions`), manager).send({ ...exception, exception_date: dateOffset(today, -1) }).expect(400);
    await auth(http.get(`${base}/exceptions`), staff).expect(403);
    await auth(http.post(`${base}/exceptions`), customer).send(exception).expect(403);
    const duplicate = await Promise.all([
      auth(http.post(`${base}/exceptions`), manager).send(exception),
      auth(http.post(`${base}/exceptions`), manager).send(exception),
    ]);
    assert.deepEqual(duplicate.map(({ status }) => status).sort(), [201, 409]);
    const exceptionId = duplicate.find(({ status }) => status === 201).body.data.id;
    const publicResponse = await available(dates.tomorrow).expect(200);
    assert.doesNotMatch(JSON.stringify(publicResponse.body), /Private inspection note/);
    const before = slotsAt(publicResponse, court.id);
    assert.equal(before.find((slot) => slot.start_time === '11:00').status, 'blocked');
    assert.equal(before.find((slot) => slot.start_time === '12:00').status, 'blocked');
    const changed = await auth(http.patch(`${base}/exceptions/${exceptionId}`), manager).send({
      expected_updated_at: duplicate.find(result => result.status === 201).body.data.updated_at,
      exception_type: 'modified_hours', open_time: '10:00', close_time: '14:00',
    }).expect(200);
    const after = slotsAt(await available(dates.tomorrow).expect(200), court.id);
    assert.equal(after[0].start_time, '10:00');
    const exceptions = await auth(http.get(`${base}/exceptions`), manager).query({ from: dates.tomorrow, limit: 1 }).expect(200);
    assert.equal(exceptions.body.meta.pagination.total, 1);
    const previous = duplicate.find(result => result.status === 201).body.data.updated_at;
    await auth(http.patch(`${base}/exceptions/${exceptionId}`), staff).send({ expected_updated_at: previous, reason: 'Test' }).expect(403);
    await auth(http.delete(`${base}/exceptions/${exceptionId}`), staff).query({ expected_updated_at: previous }).expect(403);
    await auth(http.delete(base + "/exceptions/" + exceptionId), manager).query({ expected_updated_at: previous }).expect(409);
    await auth(http.delete(base + "/exceptions/" + exceptionId), manager).query({ expected_updated_at: changed.body.data.updated_at }).expect(204);
    await auth(http.delete(`${base}/exceptions/${exceptionId}`), manager).query({ expected_updated_at: changed.body.data.updated_at }).expect(404);
    assert.equal(slotsAt(await available(dates.tomorrow).expect(200), court.id)[0].start_time, '00:00');
    const audit = await prisma.adminAuditEvent.findMany({ where: { venueId: venue.id, resourceId: exceptionId } });
    const modified = { ...effect, exception_type: 'modified_hours', open_time: '10:00', close_time: '14:00' };
    assert.equal(audit.length, 3);
    assert.deepEqual(audit.find(row => row.action === 'exception:create').metadata, { current: effect });
    assert.deepEqual(audit.find(row => row.action === 'exception:update').metadata, { previous: effect, current: modified });
    assert.deepEqual(audit.find(row => row.action === 'exception:delete').metadata, { previous: modified });
  });

  await t.test('stale partial time edits require review after a concurrent full-day closure', async () => {
    const created = (await auth(http.post(`${base}/exceptions`), manager).send({
      exception_date: dates.later, court_id: court.id, exception_type: 'blocked', open_time: '09:00', close_time: '10:00',
    }).expect(201)).body.data;
    const path = `${base}/exceptions/${created.id}`;
    const closed = (await auth(http.patch(path), manager).send({
      expected_updated_at: created.updated_at, exception_type: 'closed',
    }).expect(200)).body.data;
    assert.equal(closed.open_time, null);
    assert.equal(closed.close_time, null);
    const stale = await auth(http.patch(path), manager).send({
      expected_updated_at: created.updated_at, close_time: '11:00',
    }).expect(409);
    assert.equal(stale.body.data.code, 'STALE_ADMIN_EDIT');
    await auth(http.patch(path), manager).send({ expected_updated_at: closed.updated_at, close_time: '11:00' }).expect(400);
    await auth(http.delete(path), manager).query({ expected_updated_at: closed.updated_at }).expect(204);
  });

  await t.test('daily exception filters combine exact court scope, dates and pagination', async () => {
    const rows = [
      { court_id: court.id, exception_date: dates.tomorrow },
      { court_id: court.id, exception_date: dates.later },
      { court_id: second.id, exception_date: dates.tomorrow },
      { court_id: null, exception_date: dates.tomorrow },
    ];
    const created = [];
    for (const row of rows) {
      const result = await auth(http.post(`${base}/exceptions`), manager).send({ ...row, exception_type: 'closed' }).expect(201);
      created.push(result.body.data.id);
    }
    const list = (filters) => auth(http.get(`${base}/exceptions`), manager).query(filters);
    try {
      const all = await list({ from: dates.tomorrow, to: dates.tomorrow }).expect(200);
      assert.equal(all.body.meta.pagination.total, 3);
      assert.ok(all.body.data.some((row) => row.court_id === null));
      const combined = await list({ court_id: court.id, from: dates.tomorrow, to: dates.tomorrow }).expect(200);
      assert.deepEqual(combined.body.data.map(({ id }) => id), [created[0]]);
      const first = await list({ court_id: court.id, page: 1, limit: 1 }).expect(200);
      const secondPage = await list({ court_id: court.id, page: 2, limit: 1 }).expect(200);
      assert.deepEqual([first.body.data[0].id, secondPage.body.data[0].id], created.slice(0, 2));
      assert.equal(first.body.meta.pagination.total, 2);
      assert.equal(first.body.meta.pagination.hasNextPage, true);
      assert.equal(secondPage.body.meta.pagination.hasPreviousPage, true);
      const empty = await list({ court_id: foreignCourt.id }).expect(200);
      assert.deepEqual(empty.body.data, []);
      await list({ court_id: 'invalid' }).expect(400);
      await list({ from: dates.later, to: dates.tomorrow }).expect(400);
      await list({ page: 0 }).expect(400);
      await list({ limit: 101 }).expect(400);
    } finally {
      for (const id of created) {
        const row = await prisma.scheduleException.findUniqueOrThrow({ where: { id } });
        await auth(http.delete(`${base}/exceptions/${id}`), manager).query({ expected_updated_at: row.updatedAt.toISOString() }).expect(204);
      }
    }
  });

  await t.test('walk-in commits player, slots, cash, and outbox, with replay and no gateway refund', async () => {
    await prisma.notificationSetting.create({ data: { venueId: venue.id, reviewRequestsEnabled: true } });
    const input = walkIn();
    await auth(http.get(`${base}/bookings/availability`), staff).query({ date: today, kind: 'walk_in' }).expect(200);
    await auth(http.get(`${base}/bookings/availability`), staff).query({ date: dates.tomorrow, kind: 'walk_in' }).expect(400);
    await auth(http.post(`${base}/bookings/walk-in`), staff).send(input).expect(400);
    const preview = await auth(http.post(`${base}/bookings/walk-in/price-preview`), staff)
      .send(selection(court.id, today, '11:00')).expect(200);
    assert.equal(preview.body.data.price_breakdown.total, 500);
    const wrong = await mutation(http.post(`${base}/bookings/walk-in`), staff).send({ ...input, amount_paid: 499 }).expect(409);
    assert.equal(wrong.body.data.code, 'CASH_QUOTE_CHANGED');
    assert.equal(await prisma.user.count({ where: { phone: input.player_phone } }), 0);

    const key = randomUUID();
    const writes = await Promise.all([
      mutation(http.post(`${base}/bookings/walk-in`), staff, key).send(input),
      mutation(http.post(`${base}/bookings/walk-in`), staff, key).send(input),
    ]);
    assert.deepEqual(writes.map(({ status }) => status).sort(), [200, 201]);
    const id = writes[0].body.data.id;
    const saved = await prisma.booking.findUniqueOrThrow({
      where: { id }, include: { slots: true, user: true, payments: true, notifications: true },
    });
    assert.equal(saved.createdBy, staff.user.id);
    assert.equal(saved.user.isPhoneVerified, false);
    assert.equal(saved.user.onboardingCompletedAt, null);
    assert.equal(saved.slots[0].status, 'walk_in');
    assert.equal(saved.payments[0].gateway, 'cash');
    const audit = await prisma.adminAuditEvent.findMany({ where: { resourceId: id, action: 'booking:walk_in_created' } });
    assert.equal(audit.length, 1);
    assert.equal(audit[0].actorId, staff.user.id);
    assert.equal(audit[0].subjectUserId, saved.userId);
    assert.deepEqual(saved.notifications.map((row) => row.type), ['review_request']);
    const log = await auth(http.get(base + '/notifications'), staff)
      .query({ type: 'review_request', status: 'scheduled', page: 99, limit: 1 }).expect(200);
    assert.equal(log.body.meta.pagination.page, 1);
    assert.equal(log.body.meta.summary.scheduled, 1);
    assert.equal(log.body.data[0].booking_id, id);
    assert.equal(log.body.data[0].user.id, saved.userId);
    await mutation(http.post(`${base}/bookings/walk-in`), staff, key).send({ ...input, notes: 'Changed' }).expect(409);
    await auth(http.post(`${base}/payments/${saved.payments[0].id}/refunds`), manager).set('Idempotency-Key', randomUUID()).send({ amount_minor: 50000, reason: 'Cash cannot be refunded online' }).expect(409);
    assert.equal(slotsAt(await available(today).expect(200), court.id).find((slot) => slot.start_time === '11:00').status, 'booked');
    const closure = await auth(http.post(`${base}/exceptions`), manager).send({ exception_date: today, exception_type: 'closed' }).expect(409);
    assert.equal(closure.body.data.code, 'CALENDAR_BOOKING_CONFLICT');
    assert.equal(closure.body.data.booking_id, id);
    const modified = await auth(http.post(`${base}/exceptions`), manager).send({
      exception_date: today, exception_type: 'modified_hours', open_time: '14:00', close_time: '16:00',
    }).expect(409);
    assert.equal(modified.body.data.booking_id, id);
  });

  await t.test('customer holds, walk-ins and calendar edits cannot claim the same court time', async () => {
    const input = selection(second.id, today, '13:00');
    const candidates = await Promise.all([
      auth(http.post(`${api}/bookings/hold`), customer).send({ ...input, venue_id: venue.id }),
      mutation(http.post(`${base}/bookings/walk-in`), staff).send({ ...walkIn(), ...input }),
    ]);
    assert.deepEqual(candidates.map(({ status }) => status).sort(), [201, 409]);
    assert.equal(await prisma.bookingSlot.count({ where: { courtId: second.id, slotDate: toDateValue(today), slotStartTime: timeValue('13:00') } }), 1);
    const exception = { exception_date: dates.tomorrow, exception_type: 'closed', court_id: second.id };
    const [edit, book] = await Promise.all([
      auth(http.post(`${base}/exceptions`), manager).send(exception),
      auth(http.post(`${api}/bookings/hold`), customer).send({ ...selection(second.id, dates.tomorrow, '14:00'), venue_id: venue.id }),
    ]);
    assert.deepEqual([edit.status, book.status].sort(), [201, 409]);
    // The racing customer may already hold two slots. Exercise the calendar guard with a fresh customer.
    const holder = await fixture.person(null, 'customer_otp');
    const hold = await auth(http.post(`${api}/bookings/hold`), holder)
      .send({ ...selection(court.id, dates.tomorrow, '15:00'), venue_id: venue.id }).expect(201);
    const closure = await auth(http.post(`${base}/exceptions`), manager).send({
      exception_date: dates.tomorrow, exception_type: 'blocked', court_id: court.id, open_time: '15:45', close_time: '16:15',
    }).expect(409);
    assert.equal(closure.body.data.code, 'CALENDAR_BOOKING_CONFLICT');
    assert.equal(closure.body.data.booking_id, hold.body.data.booking_id);
    const modified = await auth(http.post(`${base}/exceptions`), manager).send({
      exception_date: dates.tomorrow, court_id: court.id, exception_type: 'modified_hours', open_time: '16:00', close_time: '17:00',
    }).expect(409);
    assert.equal(modified.body.data.booking_id, hold.body.data.booking_id);
  });

  await t.test('an independent connection rejects differently aligned active intervals', async () => {
    const slotDate = toDateValue(dates.tomorrow);
    const create = (start, end) => prisma.$transaction(async (tx) => {
      const slotStartTime = timeValue(start);
      const slotEndTime = timeValue(end);
      const booking = await tx.booking.create({ data: {
        venueId: venue.id, userId: manager.user.id, slotDate, sessionStartTime: slotStartTime, sessionEndTime: slotEndTime,
        sessionDurationMins: 60, courtCount: 1, slotUnitCount: 1, baseAmount: 500, totalAmount: 500,
        status: 'walk_in', bookingType: 'walk_in',
      } });
      await tx.bookingSlot.create({ data: {
        bookingId: booking.id, courtId: court.id, slotDate, slotStartTime, slotEndTime, status: 'walk_in', unitPrice: 500,
      } });
    });
    const results = await Promise.allSettled([create('16:00', '17:00'), create('16:30', '17:30')]);
    assert.equal(results.filter((result) => result.status === 'fulfilled').length, 1);
    assert.match(JSON.stringify(results.find((result) => result.status === 'rejected').reason), /booking_slots_no_overlap|23P01/);
  });

  await t.test('rollback restores the old hold and all side effects if an admin reservation fails', async () => {
    const repository = createBookingsRepository({
      prisma, rewardIssuance: { issueForBooking: async () => { throw new Error('Test reward failure'); } },
    });
    const slotDate = toDateValue(today);
    const slotStartTime = timeValue('16:00');
    const slotEndTime = timeValue('17:00');
    const baseBooking = {
      venueId: venue.id, userId: customer.user.id, slotDate, sessionStartTime: slotStartTime, sessionEndTime: slotEndTime,
      sessionDurationMins: 60, courtCount: 1, slotUnitCount: 1, baseAmount: 500, totalAmount: 500,
    };
    const expired = await prisma.booking.create({ data: {
      ...baseBooking, expiresAt: new Date(Date.now() - 10000), creditsApplied: 250,
    } });
    const slot = { courtId: court.id, slotDate, slotStartTime, slotEndTime, unitPrice: 500 };
    await prisma.bookingSlot.create({ data: { ...slot, bookingId: expired.id, status: 'pending_payment' } });
    const phone = fixture.newPhone();
    await assert.rejects(repository.withReservation(venue.id, (tx) => repository.createWalkIn({
      tx, booking: { ...baseBooking, status: 'walk_in', bookingType: 'walk_in' },
      slotUnits: [{ ...slot, status: 'walk_in' }], player: { name: 'Rollback Player', phone }, currency: 'INR', now: new Date(),
    })), /Test reward failure/);
    assert.equal(await prisma.user.count({ where: { phone } }), 0);
    assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: expired.id } })).status, 'pending_payment');
    assert.equal(await prisma.walletTransaction.count({ where: { bookingId: expired.id } }), 0);
    assert.equal(await prisma.bookingSlot.count({ where: { courtId: court.id, slotDate, slotStartTime } }), 1);
    await mutation(http.post(`${base}/bookings/walk-in`), staff).send({ ...walkIn(), ...selection(court.id, today, '16:00') }).expect(201);
    assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: expired.id } })).status, 'expired');
    assert.equal(await prisma.walletTransaction.count({ where: { bookingId: expired.id } }), 1);
  });

  await t.test('a late Razorpay payment racing a walk-in never resurrects the hold or duplicates a credit', async () => {
    const payer = await fixture.person(null, 'customer_otp');
    await prisma.user.update({ where: { id: payer.user.id }, data: { walletCredits: 250 } });
    const checkout = { ...selection(court.id, today, '18:00'), venue_id: venue.id };
    const hold = await auth(http.post(`${api}/bookings/hold`), payer).send(checkout).expect(201);
    const bookingId = hold.body.data.booking_id;
    await auth(http.post(`${api}/bookings/${bookingId}/waiver`), payer).send({
      time_acknowledged: true, policy_accepted: true,
    }).expect(200);
    const repository = createBookingsRepository({ prisma });
    const { payment } = await repository.reservePayment({
      bookingId, userId: payer.user.id, useWalletCredits: true, clock: () => new Date(),
    });
    const ref = payment.id.replaceAll('-', '');
    const orderId = `order_${ref}`;
    await prisma.payment.update({ where: { id: payment.id }, data: { razorpayOrderId: orderId, status: 'initiated' } });
    await prisma.booking.update({ where: { id: bookingId }, data: { expiresAt: new Date(Date.now() - 1000) } });
    const paid = repository.applyRazorpayCapture({
      bookingId, paymentId: payment.id, clock: () => new Date(),
      capture: { orderId, id: `pay_${ref}`, currency: 'INR', amount: 25000, method: 'upi', refundedAmount: 0 },
    });
    const blocked = mutation(http.post(`${base}/bookings/walk-in`), staff).send({ ...walkIn(), ...selection(court.id, today, '18:00') }).expect(201);
    await Promise.all([paid, blocked]);
    assert.equal(await prisma.refund.count({ where: { paymentId: payment.id, status: 'queued' } }), 1);
    await prisma.refund.deleteMany({ where: { paymentId: payment.id } });
    const stored = await prisma.booking.findUniqueOrThrow({ where: { id: bookingId }, include: { payments: true, slots: true } });
    assert.equal(stored.status, 'expired');
    assert.equal(stored.slots[0].status, 'expired');
    assert.equal(stored.payments[0].status, 'success');
    assert.equal(Number(stored.creditsApplied), 0);
    assert.equal(await prisma.walletTransaction.count({ where: { bookingId, type: 'credit_issued' } }), 1);
  });

  await t.test('an OTP identity created concurrently with a walk-in resolves to the same player', async () => {
    const phone = fixture.newPhone();
    const creates = await Promise.all([
      createAuthRepository({ prisma }).findOrCreateUserByPhone({ phone }),
      mutation(http.post(`${base}/bookings/walk-in`), staff).send({
        ...selection(court.id, today, '19:00'), player_phone: phone, player_name: 'Shared Player',
        payment_method: 'cash', amount_paid: 500,
      }).expect(201),
    ]);
    const [otp, walkInBooking] = creates;
    assert.equal(await prisma.user.count({ where: { phone } }), 1);
    assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: walkInBooking.body.data.id } })).userId, otp.user.id);
    assert.equal((await prisma.user.findUniqueOrThrow({ where: { phone } })).isPhoneVerified, true);
  });
});
