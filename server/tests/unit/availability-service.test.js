import assert from 'node:assert/strict';
import test from 'node:test';

import { createVenuesService } from '../../src/modules/venues/venues.service.js';
import { createBookingPricingService } from '../../src/modules/bookings/booking-pricing.service.js';

const time = (value) => new Date(`1970-01-01T${value}:00.000Z`);

const venue = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Besa, Nagpur',
  timezone: 'Asia/Kolkata',
  rolloverTime: time('08:00'),
  advanceBookingDays: 7,
  isActive: true,
};

const courts = [
  {
    id: '22222222-2222-4222-8222-222222222221',
    venueId: venue.id,
    name: 'Court 1',
    environment: 'outdoor',
    status: 'active',
    displayOrder: 1,
    basePrice: { amount: 500 },
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    venueId: venue.id,
    name: 'Court 2',
    environment: 'outdoor',
    status: 'active',
    displayOrder: 2,
    basePrice: { amount: 550 },
  },
];

const schedules = courts.map((court) => ({
  id: `schedule-${court.displayOrder}`,
  venueId: venue.id,
  courtId: court.id,
  dayOfWeek: [0, 1, 2, 3, 4, 5, 6],
  openTime: time('09:00'),
  closeTime: time('12:00'),
  slotDurationMins: 60,
  isActive: true,
}));

function createService(overrides = {}) {
  return createVenuesService({
    repository: {
      async getAvailabilityContext() {
        return {
          venue,
          courts,
          schedules,
          scheduleExceptions: [],
          bookingSlots: [],
          pricingRules: [],
          ...overrides,
        };
      },
    },
    pricingService: createBookingPricingService({ taxRate: 0 }),
    clock: () => new Date('2026-06-17T04:00:00.000Z'),
  });
}

test('availability generates slots from active schedules with server unit prices', async () => {
  const service = createService();

  const result = await service.getAvailability({
    venueId: venue.id,
    date: '2026-06-18',
  });

  assert.equal(result.date, '2026-06-18');
  assert.equal(result.venue_closed, false);
  assert.deepEqual(result.courts[0].schedule, {
    status: 'regular', effective_hours: { open_time: '09:00', close_time: '12:00' }, unavailable_reason: null,
  });
  assert.equal(result.courts[0].slot_duration_mins, 60);
  assert.equal(result.courts.length, 2);
  assert.deepEqual(result.courts[0].slots.map((slot) => slot.start_time), ['09:00', '10:00', '11:00']);
  assert.equal(result.courts[0].slots[0].status, 'available');
  assert.equal(result.courts[0].slots[0].unit_price, 500);
  assert.equal(result.courts[1].slots[0].unit_price, 550);
});

test('an available slot with a missing or invalid rate fails the venue response for priced workflows', async () => {
  for (const basePrice of [null, { amount: 0 }, { amount: -50 }]) {
    const service = createService({ courts: [courts[0], { ...courts[1], basePrice }] });
    const input = { venueId: venue.id, date: '2026-06-17' };
    for (const kind of ['customer', 'walk_in']) {
      await assert.rejects(service.getAvailability({ ...input, kind }), (error) =>
        error.details.code === 'INVALID_PRICE_CONFIGURATION' && error.details.court_id === courts[1].id);
    }
    assert.equal((await service.getAvailability({ ...input, kind: 'overview' })).courts.length, 2);
  }
  const closed = createService({ courts: [courts[0], { ...courts[1], basePrice: null }], schedules: [schedules[0]] });
  const unscheduled = (await closed.getAvailability({ venueId: venue.id, date: '2026-06-18' })).courts[1];
  assert.deepEqual(unscheduled.slots, []);
  assert.deepEqual(unscheduled.schedule, { status: 'unavailable', effective_hours: null, unavailable_reason: 'no_usable_schedule' });
});

test('ambiguous schedules make only the affected court unavailable to customers', async () => {
  const service = createService({ schedules: [...schedules, { ...schedules[0], id: 'duplicate' }] });
  const args = { venueId: venue.id, date: '2026-06-18' };
  const result = await service.getAvailability(args);
  assert.deepEqual(result.courts[0].slots, []);
  assert.deepEqual(result.courts[0].schedule, { status: 'unavailable', effective_hours: null, unavailable_reason: 'no_usable_schedule' });
  assert.equal(result.courts[1].slots[0].status, 'available');
  await assert.rejects(service.getAvailability({ ...args, kind: 'overview' }), (error) => error.details.code === 'INVALID_CALENDAR_CONFIGURATION');
});

test('availability overlays booking slot states without exposing expired holds as pending', async () => {
  const service = createService({
    bookingSlots: [
      {
        courtId: courts[0].id,
        slotStartTime: time('09:00'),
        slotEndTime: time('10:00'),
        status: 'confirmed',
        booking: { status: 'confirmed', expiresAt: null },
      },
      {
        courtId: courts[0].id,
        slotStartTime: time('10:00'),
        slotEndTime: time('11:00'),
        status: 'pending_payment',
        booking: { status: 'pending_payment', expiresAt: new Date('2026-06-17T05:00:00.000Z') },
      },
      {
        courtId: courts[0].id,
        slotStartTime: time('11:00'),
        slotEndTime: time('12:00'),
        status: 'pending_payment',
        booking: { status: 'pending_payment', expiresAt: new Date('2026-06-17T03:00:00.000Z') },
      },
    ],
  });

  const result = await service.getAvailability({
    venueId: venue.id,
    date: '2026-06-18',
  });

  const statuses = result.courts[0].slots.map((slot) => slot.status);
  assert.deepEqual(statuses, ['booked', 'pending', 'available']);
});

test('availability applies closed and modified-hours exceptions by court', async () => {
  const service = createService({
    scheduleExceptions: [
      {
        venueId: venue.id,
        courtId: courts[0].id,
        exceptionDate: new Date('2026-06-18T00:00:00.000Z'),
        exceptionType: 'closed',
      },
      {
        venueId: venue.id,
        courtId: courts[1].id,
        exceptionDate: new Date('2026-06-18T00:00:00.000Z'),
        exceptionType: 'modified_hours',
        openTime: time('10:00'),
        closeTime: time('12:00'),
      },
    ],
  });

  const result = await service.getAvailability({
    venueId: venue.id,
    date: '2026-06-18',
  });

  assert.deepEqual(result.courts[0].slots, []);
  assert.equal(result.courts[0].schedule.status, 'closed');
  assert.equal(result.courts[0].schedule.effective_hours, null);
  assert.equal(result.venue_closed, false);
  assert.deepEqual(result.courts[1].schedule, {
    status: 'modified_hours', effective_hours: { open_time: '10:00', close_time: '12:00' }, unavailable_reason: null,
  });
  assert.deepEqual(result.courts[1].slots.map((slot) => slot.start_time), ['10:00', '11:00']);
});

test('one modified window can fit a full slot on only some courts', async () => {
  const date = '2026-06-18';
  const service = createService({
    schedules: [schedules[0], { ...schedules[1], slotDurationMins: 90 }],
    scheduleExceptions: [{
      exceptionDate: new Date(date + 'T00:00:00Z'), exceptionType: 'modified_hours',
      openTime: time('10:00'), closeTime: time('11:20'), reason: 'Private maintenance note',
    }],
  });
  const result = await service.getAvailability({ venueId: venue.id, date });
  const [short, long] = result.courts;
  assert.deepEqual(short.slots, [{ start_time: '10:00', end_time: '11:00', status: 'available', unit_price: 500 }]);
  assert.deepEqual(long.slots, []);
  assert.deepEqual(long.schedule, {
    status: 'unavailable', effective_hours: { open_time: '10:00', close_time: '11:20' }, unavailable_reason: 'window_too_short',
  });
  assert.doesNotMatch(JSON.stringify(result), /Private maintenance note/);
});

test('availability overrides same-day past slots to status past', async () => {
  const service = createVenuesService({
    repository: {
      async getAvailabilityContext() {
        return {
          venue,
          courts: [courts[0]],
          schedules: [schedules[0]],
          scheduleExceptions: [],
          bookingSlots: [],
          pricingRules: [],
        };
      },
    },
    pricingService: createBookingPricingService({ taxRate: 0 }),
    // 09:30 AM IST corresponds to 2026-06-17T04:00:00.000Z
    clock: () => new Date('2026-06-17T04:00:00.000Z'),
  });

  const result = await service.getAvailability({
    venueId: venue.id,
    date: '2026-06-17',
  });

  const slots = result.courts[0].slots;
  assert.equal(slots[0].start_time, '09:00');
  assert.equal(slots[0].status, 'past');
  assert.equal(slots[1].start_time, '10:00');
  assert.equal(slots[1].status, 'available');
});

test('timed blocks and regridded bookings cover intersecting slots, including mismatched starts', async () => {
  const date = new Date('2026-06-18T00:00:00Z');
  const service = createService({
    schedules: [schedules[0]],
    scheduleExceptions: [
      { exceptionDate: date, exceptionType: 'modified_hours', openTime: time('08:00'), closeTime: time('13:00') },
      { courtId: courts[0].id, exceptionDate: date, exceptionType: 'modified_hours', openTime: time('09:00'), closeTime: time('12:00') },
      { exceptionDate: date, exceptionType: 'blocked', openTime: time('10:45'), closeTime: time('11:00') },
    ],
    bookingSlots: [{ courtId: courts[0].id, slotStartTime: time('09:30'), slotEndTime: time('10:00'), status: 'walk_in' }],
  });

  const result = await service.getAvailability({ venueId: venue.id, date: '2026-06-18' });
  assert.deepEqual(result.courts[0].slots.map((slot) => [slot.start_time, slot.status]), [
    ['09:00', 'booked'], ['10:00', 'blocked'], ['11:00', 'available'],
  ]);
  const closure = createService({
    scheduleExceptions: [
      { courtId: courts[0].id, exceptionDate: date, exceptionType: 'modified_hours', openTime: time('10:00'), closeTime: time('12:00') },
      { exceptionDate: date, exceptionType: 'closed' },
    ],
  });
  const closed = await closure.getAvailability({ venueId: venue.id, date: '2026-06-18' });
  assert.equal(closed.venue_closed, true);
  assert.ok(closed.courts.every(({ slots, schedule }) => !slots.length && schedule.status === 'closed' && !schedule.effective_hours));
});

test('walk-in availability accepts in-progress slots unless an earlier session occupied part of the interval', async () => {
  const args = { venueId: venue.id, date: '2026-06-17', kind: 'walk_in' };
  const [court] = (await createService().getAvailability(args)).courts;
  assert.equal(court.slots[0].status, 'available');
  const occupied = createService({
    bookingSlots: [{ courtId: courts[0].id, slotStartTime: time('09:00'), slotEndTime: time('09:30'), status: 'completed' }],
  });
  assert.equal((await occupied.getAvailability(args)).courts[0].slots[0].status, 'booked');
});
