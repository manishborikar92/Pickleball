import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAdminOverview } from '../../src/modules/bookings/admin-overview.service.js';
import { cancellationCredit, bookingActions } from '../../src/modules/bookings/admin-booking-state.js';
import { readOverview } from '../../src/modules/bookings/admin-overview.repository.js';

const date = '2026-12-21';
const now = new Date('2026-12-21T03:30:00Z');
const venue = { id: 'v', name: 'Test', timezone: 'Asia/Kolkata', currency: 'INR' };
const court = (id, status = 'active') => ({ id, name: id, status, environment: 'indoor' });
const schedule = (courtId, duration) => ({
  courtId, dayOfWeek: [1], isActive: true, openTime: '08:00', closeTime: '12:00', slotDurationMins: duration,
});
const slot = (courtId, slotStartTime, slotEndTime, status, expiresAt) => ({
  courtId, slotStartTime, slotEndTime, status, booking: { expiresAt },
});

test('overview counts interval intersections, excludes closed capacity, and retains blocked and completed grid states', () => {
  const context = {
    venue, courts: [court('a'), court('b'), court('c', 'offline')],
    schedules: [schedule('a', 60), schedule('b', 30), schedule('c', 60)],
    scheduleExceptions: [{ courtId: 'b', exceptionDate: date, exceptionType: 'blocked', openTime: '09:15', closeTime: '09:45' }],
    bookingSlots: [
      slot('a', '08:30', '10:00', 'completed'),
      slot('a', '09:30', '10:30', 'confirmed'),
      slot('a', '10:30', '11:00', 'admin_block'),
      slot('b', '08:00', '08:30', 'walk_in'),
      slot('b', '10:00', '10:30', 'pending_payment', new Date(now.getTime() + 60000)),
      slot('b', '11:00', '11:30', 'pending_payment', now),
      slot('c', '08:00', '12:00', 'completed'),
    ],
  };
  const bookings = [
    { bookingType: 'online', status: 'completed' }, { bookingType: 'walk_in', status: 'walk_in' },
    { bookingType: 'admin_block', status: 'admin_block' }, { bookingType: 'online', status: 'cancelled' },
  ];
  const result = buildAdminOverview({ context, date, revenue: 415, pending: 1, bookings, now, serializeBooking: (row) => row });
  assert.deepEqual(result.stats, {
    revenue_today: 415, utilization: 35.71, pending_holds: 1, active_courts: 2, booking_count: 2,
    capacity_court_minutes: 420, reserved_court_minutes: 150,
  });
  const first = result.court_grid[0].slots;
  assert.equal(first[0].status, 'booked');
  const second = result.court_grid[1].slots;
  assert.equal(second.find(({ start_time }) => start_time === '09:00').status, 'blocked');
  assert.equal(second.find(({ start_time }) => start_time === '10:00').status, 'pending');
  assert.equal(second.find(({ start_time }) => start_time === '11:00').status, 'available');
  assert.equal(result.bookings.length, 4);
});

test('zero capacity is distinct from zero utilization', () => {
  const data = { context: { venue, courts: [], schedules: [], scheduleExceptions: [], bookingSlots: [] },
    now, date, revenue: 0, pending: 0, bookings: [], serializeBooking: (row) => row };
  assert.equal(buildAdminOverview(data).stats.utilization, null);
  data.context.courts.push(court('a'));
  data.context.schedules.push(schedule('a', 60));
  assert.equal(buildAdminOverview(data).stats.utilization, 0);
});

test('overview queries use a single snapshot, local timestamp bounds, capture cohort and live parent holds', async () => {
  const filters = {};
  const empty = { findMany: async () => [] };
  const tx = {
    venue: { findFirst: async ({ where }) => { filters.venue = where; return venue; } },
    payment: { aggregate: async ({ where }) => { filters[where.gateway] = where; return { _sum: { amount: where.gateway === 'cash' ? 100 : 500 } }; } },
    refund: { aggregate: async ({ where }) => { filters.refunds = where; return { _sum: { amount: '125.25' } }; } },
    booking: {
      count: async ({ where }) => { filters.pending = where; return 2; },
      findMany: async ({ where }) => { filters.bookings = where; return []; },
    },
    court: empty, schedule: empty, scheduleException: empty, bookingSlot: empty,
  };
  const db = { async $transaction(work, options) { assert.equal(options.isolationLevel, 'RepeatableRead'); return work(tx); } };
  const result = await readOverview({ db, venueId: 'v', now, bookingInclude: {} });
  const range = { gte: new Date('2026-12-20T18:30:00Z'), lt: new Date('2026-12-21T18:30:00Z') };
  assert.deepEqual(filters.razorpay, { gateway: 'razorpay', status: 'success', capturedAt: range, booking: { venueId: 'v' } });
  assert.deepEqual(filters.cash, { gateway: 'cash', status: 'success', createdAt: range, booking: { venueId: 'v' } });
  assert.deepEqual(filters.refunds, { status: 'processed', payment: filters.razorpay });
  assert.deepEqual(filters.pending, { venueId: 'v', status: 'pending_payment', expiresAt: { gt: now } });
  assert.deepEqual(filters.bookings, { venueId: 'v', slotDate: new Date(date) });
  assert.equal(result.revenue, 474.75);
  assert.equal(result.pending, 2);
});

const settled = (overrides = {}) => ({
  venue, bookingType: 'online', status: 'confirmed', slotDate: date,
  sessionStartTime: '10:00', sessionEndTime: '11:00', totalAmount: 1000,
  creditsApplied: 400,
  payments: [{ gateway: 'razorpay', status: 'success', currency: 'INR', amount: 600, appliedAt: now }],
  ...overrides,
});

test('cancellation returns the settled value including prior wallet funds and net of refunds', () => {
  assert.equal(cancellationCredit(settled()), 1000);
  assert.equal(cancellationCredit(settled({ creditsApplied: 1000, payments: [
    { gateway: 'wallet', status: 'success', currency: 'INR', amount: 0, appliedAt: now },
    { gateway: 'razorpay', status: 'success', currency: 'INR', amount: 400, appliedAt: null },
  ] })), 1000);
  const refunded = settled();
  refunded.payments[0].refunds = [{ status: 'processed', amount: 70 }, { status: 'failed', amount: 5 }];
  assert.equal(cancellationCredit(refunded), 930);
  const free = settled({ totalAmount: 0, creditsApplied: 0, payments: [
    { gateway: 'wallet', status: 'success', currency: 'INR', amount: 0, appliedAt: now },
  ] });
  assert.equal(cancellationCredit(free), 0);
  assert.equal(cancellationCredit(settled({ bookingType: 'walk_in', status: 'walk_in', creditsApplied: 0,
    payments: [{ gateway: 'cash', status: 'success', currency: 'INR', amount: 1000 }] })), 1000);
  assert.throws(() => cancellationCredit(settled({ payments: [] })), /settlement/);
  const pending = settled();
  pending.payments[0].refunds = [{ status: 'pending', amount: 70 }];
  assert.throws(() => cancellationCredit(pending), /settlement/);
});

test('booking action eligibility is strictly before local start, with blocks releasable until end', () => {
  const booking = settled();
  assert.equal(bookingActions(booking, new Date('2026-12-21T04:29:59.999Z')).cancellation_credit, 1000);
  assert.equal(bookingActions(booking, new Date('2026-12-21T04:30:00Z')).cancellation_credit, null);
  assert.equal(bookingActions({ ...booking, status: 'completed' }, now).cancellation_credit, null);
  const block = settled({ bookingType: 'admin_block', status: 'admin_block', payments: [] });
  assert.equal(bookingActions(block, new Date('2026-12-21T05:00:00Z')).can_release, true);
  assert.equal(bookingActions(block, new Date('2026-12-21T05:30:00Z')).can_release, false);
});
