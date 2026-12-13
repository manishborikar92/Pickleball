import assert from 'node:assert/strict';
import test from 'node:test';
import { getAdvanceWindow, isCalendarDate } from '../../src/modules/bookings/booking-time.js';

test('venue-local midnight and rollover determine the customer advance window', () => {
  const venue = { timezone: 'Asia/Kolkata', rolloverTime: '08:00', advanceBookingDays: 7 };
  const window = (now) => getAdvanceWindow({ venue, now: new Date(now) });
  assert.deepEqual(window('2026-12-12T18:31:00Z'), { today: '2026-12-13', last_bookable_date: '2026-12-19' });
  assert.deepEqual(window('2026-12-13T02:30:00Z'), { today: '2026-12-13', last_bookable_date: '2026-12-20' });
  assert.equal(isCalendarDate('2028-02-29'), true);
  assert.equal(isCalendarDate('2026-02-29'), false);
  assert.equal(isCalendarDate('2026-13-01'), false);
});
