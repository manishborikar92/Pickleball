import { timeToMinutes } from './booking-time.js';
import { buildVenueAvailability, calendarAllowsInterval, resolveCourtCalendar } from '../venues/venue-calendar.js';
import { serializeCourt } from '../venues/venues.repository.js';

const customerStatuses = ['confirmed', 'walk_in', 'completed'];

function unionMinutes(intervals) {
  let minutes = 0;
  let lastEnd = 0;
  for (const [start, end] of intervals.sort((a, b) => a[0] - b[0])) {
    minutes += Math.max(0, end - Math.max(start, lastEnd));
    lastEnd = Math.max(lastEnd, end);
  }
  return minutes;
}

export function buildAdminOverview({ context, date, revenue, pending, bookings, now, serializeBooking }) {
  const { venue, courts, schedules, scheduleExceptions, bookingSlots } = context;
  const { courts: grid } = buildVenueAvailability({ context, date, now, kind: 'overview' });
  let capacity = 0;
  let reserved = 0;
  const slotsByCourt = new Map();
  for (const slot of bookingSlots) {
    if (!customerStatuses.includes(slot.status)) continue;
    if (!slotsByCourt.has(slot.courtId)) slotsByCourt.set(slot.courtId, []);
    slotsByCourt.get(slot.courtId).push(slot);
  }
  for (const court of grid) {
    const calendar = resolveCourtCalendar({ schedules, exceptions: scheduleExceptions, courtId: court.court_id, date });
    const reservations = slotsByCourt.get(court.court_id) || [];
    for (const slot of court.slots) {
      if (!calendarAllowsInterval(calendar, slot.start_time, slot.end_time)) continue;
      const start = timeToMinutes(slot.start_time);
      const end = timeToMinutes(slot.end_time);
      capacity += end - start;
      const intersections = reservations.map((reservation) => [
        Math.max(start, timeToMinutes(reservation.slotStartTime)),
        Math.min(end, timeToMinutes(reservation.slotEndTime)),
      ]).filter(([from, to]) => from < to);
      reserved += unionMinutes(intersections);
    }
  }
  return {
    venue: { id: venue.id, name: venue.name, timezone: venue.timezone, currency: venue.currency },
    date, as_of: now.toISOString(),
    stats: {
      revenue_today: revenue, utilization: capacity ? Math.round(reserved / capacity * 10000) / 100 : null,
      pending_holds: pending, active_courts: courts.filter(({ status }) => status === 'active').length,
      booking_count: bookings.filter(({ status, bookingType }) => bookingType !== 'admin_block' && customerStatuses.includes(status)).length,
      capacity_court_minutes: capacity, reserved_court_minutes: reserved,
    },
    courts: courts.map(serializeCourt),
    court_grid: grid,
    bookings: bookings.map(serializeBooking),
  };
}
