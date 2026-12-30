import {
  formatTime,
  getAdvanceWindow,
  getUtcDayOfWeek,
  intervalsOverlap,
  localDateTimeToUtc,
  minutesToTime,
  timeToMinutes,
  toDateOnly,
  venueLocalDateTime,
} from '../bookings/booking-time.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/api-error.js';

export const occupyingStatuses = ['pending_payment', 'confirmed', 'walk_in'];

const isVenueClosure = (row) => !row.courtId && row.exceptionType === 'closed';

export const resolveCourtCalendar = ({ schedules, exceptions, courtId, date }) => {
  const weekday = getUtcDayOfWeek(date);
  const activeSchedules = schedules.filter((row) => row.courtId === courtId && row.isActive !== false);
  const matchingSchedules = activeSchedules.filter((row) => Array.isArray(row.dayOfWeek) && row.dayOfWeek.includes(weekday));
  const schedule = matchingSchedules[0];
  const applicable = exceptions.filter((row) => (
    (!row.courtId || row.courtId === courtId) && toDateOnly(row.exceptionDate) === date
  ));
  const hours = applicable.filter((row) => row.exceptionType !== 'blocked');
  const blocks = applicable.filter((row) => row.exceptionType === 'blocked');
  const invalid = activeSchedules.some((row) => !Array.isArray(row.dayOfWeek) || !row.dayOfWeek.length || row.dayOfWeek.some((day) => !Number.isInteger(day) || day < 0 || day > 6))
    || blocks.some((row) => !(timeToMinutes(row.closeTime) > timeToMinutes(row.openTime)))
    || matchingSchedules.length > 1
    || hours.filter((row) => !row.courtId).length > 1
    || hours.filter((row) => row.courtId === courtId).length > 1;
  const override = hours.find(isVenueClosure)
    || hours.find((row) => row.courtId === courtId)
    || hours.find((row) => !row.courtId);
  const window = override || schedule;
  const duration = schedule?.slotDurationMins ?? 60;
  const windowMins = timeToMinutes(window?.closeTime) - timeToMinutes(window?.openTime);
  const invalidWindow = window && override?.exceptionType !== 'closed' && (
    ![30, 60, 90, 120].includes(duration) || !(windowMins > 0)
  );
  const configurationInvalid = invalid || Boolean(invalidWindow);
  const closed = configurationInvalid || !window || override?.exceptionType === 'closed';
  return {
    openTime: window?.openTime,
    closeTime: window?.closeTime,
    closed,
    configurationInvalid,
    override,
    fitsFullSlot: !closed && windowMins >= duration,
    duration,
    blocks,
  };
};

const publicSchedule = (calendar) => {
  const closedByException = calendar.override?.exceptionType === 'closed';
  const unavailableReason = closedByException || calendar.fitsFullSlot ? null
    : calendar.closed ? 'no_usable_schedule' : 'window_too_short';
  return {
    status: closedByException ? 'closed' : unavailableReason ? 'unavailable'
      : calendar.override ? 'modified_hours' : 'regular',
    effective_hours: calendar.closed ? null : {
      open_time: formatTime(calendar.openTime),
      close_time: formatTime(calendar.closeTime),
    },
    unavailable_reason: unavailableReason,
  };
};

const hasBlockedInterval = ({ blocks }, start, end) => blocks.some((row) => (
  intervalsOverlap(start, end, row.openTime, row.closeTime)
));

// Existing bookings keep their stored intervals when the slot grid changes.
export const calendarAllowsInterval = (calendar, start, end) => (
  !calendar.closed
  && timeToMinutes(start) >= timeToMinutes(calendar.openTime)
  && timeToMinutes(end) <= timeToMinutes(calendar.closeTime)
  && !hasBlockedInterval(calendar, start, end)
);

const isLiveOccupancy = (slot, now) => (
  slot.status !== 'pending_payment' || !slot.booking?.expiresAt || slot.booking.expiresAt > now
);

const resolveSlotState = ({ venue, date, kind, now, bookings, calendar, start, end }) => {
  const matches = bookings.filter((row) => intervalsOverlap(start, end, row.slotStartTime, row.slotEndTime));
  if (matches.some((row) => ['confirmed', 'walk_in', 'completed'].includes(row.status))) return 'booked';
  if (hasBlockedInterval(calendar, start, end)) return 'blocked';
  if (matches.length) return 'pending';
  const expires = kind === 'walk_in' ? end : start;
  return now >= localDateTimeToUtc(date, expires, venue.timezone) ? 'past' : 'available';
};

export const buildVenueAvailability = ({ context, date, now, kind = 'customer', pricingService }) => {
  if (!context?.venue) throw new NotFoundError('Venue not found');
  const { venue, schedules = [], scheduleExceptions = [], bookingSlots = [], pricingRules = [] } = context;
  const bookingWindow = getAdvanceWindow({ venue, now });
  const customerDateInvalid = kind === 'customer' && (date < bookingWindow.today || date > bookingWindow.last_bookable_date);
  const walkInDateInvalid = kind === 'walk_in' && date !== venueLocalDateTime(now, venue.timezone).date;
  if (customerDateInvalid || walkInDateInvalid || date < bookingWindow.today) {
    throw new BadRequestError(
      kind === 'walk_in' ? 'Walk-ins are available for the venue’s current day' : 'Date is outside the booking window',
      { code: 'DATE_OUTSIDE_BOOKING_WINDOW' },
    );
  }

  const bookingsByCourt = new Map();
  for (const slot of bookingSlots) {
    if (!isLiveOccupancy(slot, now) || (slot.status === 'completed' && !['walk_in', 'overview'].includes(kind))) continue;
    if (!bookingsByCourt.has(slot.courtId)) bookingsByCourt.set(slot.courtId, []);
    bookingsByCourt.get(slot.courtId).push(slot);
  }

  const courts = (context.courts || []).filter((court) => court.status === 'active')
    .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0))
    .map((court) => {
      const calendar = resolveCourtCalendar({ schedules, exceptions: scheduleExceptions, courtId: court.id, date });
      if (kind !== 'customer' && calendar.configurationInvalid) {
        throw new ConflictError('Court calendar configuration is ambiguous or invalid', {
          code: 'INVALID_CALENDAR_CONFIGURATION', court_id: court.id, slot_date: date,
        });
      }
      const slots = [];
      if (calendar.fitsFullSlot) {
        const close = timeToMinutes(calendar.closeTime);
        for (let cursor = timeToMinutes(calendar.openTime); cursor + calendar.duration <= close; cursor += calendar.duration) {
          const start = minutesToTime(cursor);
          const end = minutesToTime(cursor + calendar.duration);
          const status = resolveSlotState({
            venue, date, kind, now, calendar, start, end, bookings: bookingsByCourt.get(court.id) || [],
          });
          const slot = { start_time: start, end_time: end, status };
          if (status === 'available' && kind !== 'overview') {
            slot.unit_price = pricingService.calculateUnitPrice({ court, slotDate: date, slotStartTime: start, pricingRules });
          }
          slots.push(slot);
        }
      }
      return {
        court_id: court.id, court_name: court.name, environment: court.environment,
        slot_duration_mins: calendar.duration, slots,
        ...(kind === 'customer' && { schedule: publicSchedule(calendar) }),
      };
    });

  return {
    date,
    booking_window: bookingWindow,
    ...(kind === 'customer' && {
      venue_closed: scheduleExceptions.some((row) => isVenueClosure(row) && toDateOnly(row.exceptionDate) === date),
    }),
    courts,
  };
};
