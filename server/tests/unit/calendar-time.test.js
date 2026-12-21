import assert from 'node:assert/strict';
import test from 'node:test';
import { getAdvanceWindow, isCalendarDate, localDateTimeToUtc, venueDayBounds } from '../../src/modules/bookings/booking-time.js';

test('venue-local midnight and rollover determine the customer advance window', () => {
  const venue = { timezone: 'Asia/Kolkata', rolloverTime: '08:00', advanceBookingDays: 7 };
  const window = (now) => getAdvanceWindow({ venue, now: new Date(now) });
  assert.deepEqual(window('2026-12-12T18:31:00Z'), { today: '2026-12-13', last_bookable_date: '2026-12-19' });
  assert.deepEqual(window('2026-12-13T02:30:00Z'), { today: '2026-12-13', last_bookable_date: '2026-12-20' });
  assert.equal(isCalendarDate('2028-02-29'), true);
  assert.equal(isCalendarDate('2026-02-29'), false);
  assert.equal(isCalendarDate('2026-13-01'), false);
});

test('reporting boundaries follow local midnight including short and long DST days', () => {
  const bounds = (now, timezone) => {
    const { date, start, end } = venueDayBounds(new Date(now), timezone);
    return [date, start.toISOString(), end.toISOString()];
  };
  assert.deepEqual(bounds('2026-12-12T18:30:00Z', 'Asia/Kolkata'), [
    '2026-12-13', '2026-12-12T18:30:00.000Z', '2026-12-13T18:30:00.000Z',
  ]);
  assert.deepEqual(bounds('2026-03-08T12:00:00Z', 'America/New_York'), [
    '2026-03-08', '2026-03-08T05:00:00.000Z', '2026-03-09T04:00:00.000Z',
  ]);
  assert.deepEqual(bounds('2026-11-01T12:00:00Z', 'America/New_York'), [
    '2026-11-01', '2026-11-01T04:00:00.000Z', '2026-11-02T05:00:00.000Z',
  ]);
  assert.equal(localDateTimeToUtc('2026-03-08', '09:00', 'America/New_York').toISOString(), '2026-03-08T13:00:00.000Z');
  assert.equal(localDateTimeToUtc('2026-11-01', '01:30', 'America/New_York').toISOString(), '2026-11-01T05:30:00.000Z');
});
