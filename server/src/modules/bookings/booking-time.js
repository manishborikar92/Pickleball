const pad = (value) => String(value).padStart(2, '0');

export const toDateOnly = (value) => {
  if (value instanceof Date) {
    return value.toISOString().slice(0, 10);
  }
  return String(value || '').slice(0, 10);
};

export const timeToMinutes = (value) => {
  if (value instanceof Date) {
    return value.getUTCHours() * 60 + value.getUTCMinutes();
  }

  const match = String(value || '').match(/^(\d{2}):(\d{2})/);
  if (!match) {
    return Number.NaN;
  }

  return Number(match[1]) * 60 + Number(match[2]);
};

export const minutesToTime = (minutes) => `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;

export const minutesToTimeDate = (minutes) => {
  const date = new Date('1970-01-01T00:00:00.000Z');
  date.setUTCHours(Math.floor(minutes / 60), minutes % 60, 0, 0);
  return date;
};

export const formatTime = (value) => minutesToTime(timeToMinutes(value));

export const addMinutesToTime = (value, durationMins) => minutesToTime(timeToMinutes(value) + durationMins);

export const getUtcDayOfWeek = (date) => {
  const parsed = new Date(`${toDateOnly(date)}T00:00:00.000Z`);
  return parsed.getUTCDay();
};

export const getDayName = (date) => (
  ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'][getUtcDayOfWeek(date)]
);

export const isCalendarDate = (value) => {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000-')) return false;
  const date = new Date(`${value}T00:00:00.000Z`);
  return Number.isFinite(date.getTime()) && toDateOnly(date) === value;
};

export const toDateValue = (date) => new Date(`${date}T00:00:00.000Z`);

export const venueLocalDateTime = (instant, timezone = 'UTC') => {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: timezone, year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
  }).formatToParts(instant);
  const value = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { date: `${value.year}-${value.month}-${value.day}`, time: `${value.hour}:${value.minute}` };
};

// The first instant of a local calendar date, including days with a DST shift
// at midnight. Search by local date so the next boundary need not be 24h away.
export const venueDayBounds = (instant, timezone) => {
  const { date } = venueLocalDateTime(instant, timezone);
  const nextDate = toDateValue(date);
  nextDate.setUTCDate(nextDate.getUTCDate() + 1);
  const startOfDate = (target) => {
    const nominal = toDateValue(target).getTime();
    let low = nominal - 36 * 3600e3;
    let high = nominal + 36 * 3600e3;
    while (low < high) {
      const mid = Math.floor((low + high) / 2);
      if (venueLocalDateTime(new Date(mid), timezone).date < target) low = mid + 1;
      else high = mid;
    }
    return new Date(low);
  };
  return { date, start: startOfDate(date), end: startOfDate(toDateOnly(nextDate)) };
};

export const intervalsOverlap = (startA, endA, startB, endB) => (
  timeToMinutes(startA) < timeToMinutes(endB) && timeToMinutes(startB) < timeToMinutes(endA)
);

export const roundMoney = (value) => Math.round((Number(value || 0) + Number.EPSILON) * 100) / 100;

export const getAdvanceWindow = ({ venue, now }) => {
  const local = venueLocalDateTime(now, venue.timezone);
  const beforeRollover = timeToMinutes(local.time) < timeToMinutes(venue.rolloverTime || '00:00');
  const visibleDays = Number(venue.advanceBookingDays ?? 1) - Number(beforeRollover);
  const last = toDateValue(local.date);
  last.setUTCDate(last.getUTCDate() + Math.max(0, visibleDays));
  return { today: local.date, last_bookable_date: toDateOnly(last) };
};

export const isDateWithinAdvanceWindow = ({ slotDate, venue, now }) => {
  const { today, last_bookable_date: last } = getAdvanceWindow({ venue, now });
  return isCalendarDate(slotDate) && slotDate >= today && slotDate <= last;
};

export const localDateTimeToUtc = (date, time, venueTimezone) => {
  const dateStr = toDateOnly(date);
  const timeStr = formatTime(time);
  const localISO = `${dateStr}T${timeStr}:00`;
  const localUtc = new Date(`${localISO}Z`);
  const formatter = new Intl.DateTimeFormat('en-US', { timeZone: venueTimezone, timeZoneName: 'longOffset' });
  const offset = (instant) => {
    const name = formatter.formatToParts(instant).find(({ type }) => type === 'timeZoneName')?.value;
    const match = name?.match(/GMT([+-])(\d+):?(\d+)?/);
    if (!match) return 0;
    return (match[1] === '+' ? 1 : -1) * (Number(match[2]) * 60 + Number(match[3] || 0)) * 60000;
  };
  const nominal = localUtc.getTime();
  const offsets = new Set([-36, 0, 36].map((hour) => offset(new Date(nominal + hour * 3600e3))));
  const candidates = [...offsets].map((value) => new Date(nominal - value)).sort((a, b) => a - b);
  if (candidates.length === 1) return candidates[0];
  // Repeated wall times resolve to the earlier instant. A skipped wall time
  // advances through the gap, keeping the venue's wall-clock date semantics.
  const target = `${dateStr}T${timeStr}`;
  return candidates.find((candidate) => {
    const local = venueLocalDateTime(candidate, venueTimezone);
    return `${local.date}T${local.time}` >= target;
  }) || candidates.at(-1);
};

/**
 * Resolves the session-start instant of a booking in UTC, from its slot date +
 * session start time + the venue timezone. Shared by the bookings lifecycle and
 * the notifications planner (T-24h / T-2h reminder offsets derive from this).
 */
export const getBookingStartUtc = (booking, venueTimezone) =>
  localDateTimeToUtc(booking.slotDate, formatTime(booking.sessionStartTime), venueTimezone);

/**
 * Resolves the session-end instant of a booking in UTC. Handles the overnight
 * case where the end time is on or before the start time (session crosses
 * midnight) by rolling the slot date forward a day. Shared by the bookings
 * lifecycle (`sweepCompletedBookings`, late-payment detection) and the
 * notifications planner (post-session review request targets this).
 */
export const getBookingEndUtc = (booking, venueTimezone) => {
  const endTimeStr = formatTime(booking.sessionEndTime);
  const startTimeStr = formatTime(booking.sessionStartTime);

  const startMins = timeToMinutes(startTimeStr);
  const endMins = timeToMinutes(endTimeStr);

  let date = booking.slotDate;
  if (endMins <= startMins) {
    const nextDay = new Date(booking.slotDate);
    nextDay.setUTCDate(nextDay.getUTCDate() + 1);
    date = nextDay;
  }

  return localDateTimeToUtc(date, endTimeStr, venueTimezone);
};
