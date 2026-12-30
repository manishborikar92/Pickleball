import { auditConfiguration, nextRevision, requireManagementPermission } from '../../shared/admin-management.js';
import { Permissions } from '../../shared/auth-constants.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/api-error.js';
import logger from '../../utils/logger.js';
import {
  formatTime, intervalsOverlap, localDateTimeToUtc, minutesToTimeDate,
  timeToMinutes, toDateOnly, toDateValue, venueLocalDateTime,
} from '../bookings/booking-time.js';
import { calendarAllowsInterval, resolveCourtCalendar } from './venue-calendar.js';

const timeValue = (value) => minutesToTimeDate(timeToMinutes(value));
const replace = (rows, id, next) => [...rows.filter((row) => row.id !== id), ...(next ? [next] : [])];
const overlapsWeekday = (a, b) => a.isActive && b.isActive && (a.dayOfWeek || []).some((day) => (b.dayOfWeek || []).includes(day));
const isTimedBlock = (row) => row.exceptionType === 'blocked';

const serializeSchedule = (row) => ({
  id: row.id, updated_at: row.updatedAt,
  court_id: row.courtId,
  day_of_week: row.dayOfWeek || [],
  open_time: formatTime(row.openTime),
  close_time: formatTime(row.closeTime),
  slot_duration_mins: row.slotDurationMins,
  is_active: row.isActive,
});

const exceptionEffect = (row) => ({
  court_id: row.courtId,
  exception_date: toDateOnly(row.exceptionDate),
  exception_type: row.exceptionType,
  open_time: row.openTime && formatTime(row.openTime),
  close_time: row.closeTime && formatTime(row.closeTime),
});

const serializeException = (row) => ({
  id: row.id, updated_at: row.updatedAt,
  ...exceptionEffect(row),
  reason: row.reason,
});

const audit = ({ operation, venueId, actorId, requestId, resourceId }) => {
  logger.info('Admin calendar changed', { operation, venueId, actorId, requestId, resourceId });
};

const assertFutureDate = (date, today) => {
  if (date < today) throw new BadRequestError('Past exceptions can only be viewed', { code: 'EXCEPTION_IN_PAST' });
};

const validateModifiedHours = ({ proposal, courts, schedules, exceptions }) => {
  const date = toDateOnly(proposal.exceptionDate);
  const calendars = courts.map(({ id }) => ({
    id, calendar: resolveCourtCalendar({ courtId: id, date, schedules, exceptions }),
  })).filter(({ calendar }) => calendar.override === proposal);

  if (!calendars.some(({ calendar }) => calendar.fitsFullSlot)) {
    const [target] = calendars;
    const message = proposal.courtId && target && !target.calendar.closed
      ? `Leave at least ${target.calendar.duration} minutes for one full slot on this court.`
      : calendars.length ? 'Leave enough time for at least one full slot on an affected court.'
        : 'No active courts would use these modified hours on this date.';
    throw new BadRequestError('These modified hours cannot be saved', {
      code: 'INVALID_MODIFIED_HOURS', errors: [{ path: 'close_time', message }],
    });
  }
  return calendars.filter(({ calendar }) => !calendar.fitsFullSlot).map(({ id, calendar }) => ({
    court_id: id, slot_duration_mins: calendar.duration,
  }));
};

const assertCommitments = ({ rows, schedules, exceptions, nextSchedules, nextExceptions, timezone, now }) => {
  const calendars = new Map();
  for (const row of rows) {
    const date = toDateOnly(row.slotDate);
    if (localDateTimeToUtc(date, row.slotEndTime, timezone) <= now) continue;
    const key = `${row.courtId}:${date}`;
    if (!calendars.has(key)) {
      const scope = { courtId: row.courtId, date };
      calendars.set(key, [
        resolveCourtCalendar({ ...scope, schedules, exceptions }),
        resolveCourtCalendar({ ...scope, schedules: nextSchedules, exceptions: nextExceptions }),
      ]);
    }
    const [before, after] = calendars.get(key);
    if ((before.configurationInvalid || calendarAllowsInterval(before, row.slotStartTime, row.slotEndTime))
      && !calendarAllowsInterval(after, row.slotStartTime, row.slotEndTime)) {
      throw new ConflictError('This calendar change conflicts with an existing booking or hold', {
        code: 'CALENDAR_BOOKING_CONFLICT', booking_id: row.bookingId, court_id: row.courtId,
        slot_date: date, start_time: formatTime(row.slotStartTime), end_time: formatTime(row.slotEndTime),
      });
    }
  }
};

export const createAdminCalendarService = ({ repository, clock = () => new Date() }) => {
  const validateCourt = async (tx, venueId, courtId) => {
    if (!courtId) return null;
    const court = await repository.findCourt(tx, venueId, courtId);
    if (!court) {
      throw new BadRequestError('Select a court at this venue', { code: 'INVALID_COURT' });
    }
    return court;
  };

  return {
    async listSchedules({ venueId }) {
      const venue = await repository.listSchedules(venueId);
      const warnings = venue.schedules.filter((row, index) => venue.schedules.slice(0, index)
        .some((prior) => prior.courtId === row.courtId && overlapsWeekday(prior, row)));
      return {
        venue_id: venue.id, timezone: venue.timezone, rollover_time: formatTime(venue.rolloverTime),
        today: venueLocalDateTime(clock(), venue.timezone).date,
        courts: venue.courts, schedules: venue.schedules.map(serializeSchedule),
        overlapping_schedule_ids: warnings.map(({ id }) => id),
      };
    },

    async listExceptions({ venueId, query }) {
      const { rows, pagination } = await repository.listExceptions(venueId, query);
      return { rows: rows.map(serializeException), pagination };
    },

    async saveSchedule({ venueId, principal, actorId, requestId, id, input }) {
      const saved = await repository.edit(venueId, async (tx, { timezone }) => {
        const startDate = toDateValue(venueLocalDateTime(clock(), timezone).date);
        const all = await repository.findSchedules(tx, venueId, input.court_id);
        const current = id && all.find((row) => row.id === id);
        if (id && !current) throw new NotFoundError('Schedule not found');
        const data = {
          venueId, courtId: current?.courtId ?? input.court_id,
          dayOfWeek: [...(input.day_of_week ?? current?.dayOfWeek ?? [])].sort((a, b) => a - b),
          openTime: input.open_time ? timeValue(input.open_time) : current.openTime,
          closeTime: input.close_time ? timeValue(input.close_time) : current.closeTime,
          slotDurationMins: input.slot_duration_mins ?? current?.slotDurationMins ?? 60,
          isActive: input.is_active ?? current?.isActive ?? true,
        };
        await validateCourt(tx, venueId, data.courtId);
        const windowMins = timeToMinutes(data.closeTime) - timeToMinutes(data.openTime);
        if (!data.dayOfWeek.length || windowMins <= 0 || (data.isActive && windowMins < data.slotDurationMins)) {
          throw new BadRequestError('Set closing after opening and leave room for a full slot', { code: 'INVALID_OPERATING_HOURS' });
        }
        const schedules = all.filter((row) => row.courtId === data.courtId);
        if (schedules.some((row) => row.id !== id && overlapsWeekday(row, data))) {
          throw new ConflictError('This court already has active hours for one or more selected weekdays', { code: 'SCHEDULE_OVERLAP' });
        }
        const scope = { startDate, courtIds: [data.courtId] };
        await repository.lockPendingBookings(tx, venueId, scope);
        const now = clock();
        await requireManagementPermission(tx, principal, venueId, Permissions.EDIT_SCHEDULE, now);
        if (current) data.updatedAt = nextRevision(current, input.expected_updated_at, now);
        const rows = await repository.findCommitments(tx, venueId, { ...scope, now });
        if (rows.length) {
          const dates = [...new Set(rows.map((row) => toDateOnly(row.slotDate)))].map(toDateValue);
          const exceptions = await repository.findExceptions(tx, venueId, startDate, dates);
          assertCommitments({
            rows, schedules, exceptions, timezone, now,
            nextSchedules: replace(schedules, id, { ...data, id }), nextExceptions: exceptions,
          });
        }
        const result = await repository.saveSchedule(tx, id, data);
        await auditConfiguration(tx, { principal, venueId, requestId }, id ? 'schedule:update' : 'schedule:create', result.id);
        return result;
      });
      audit({ operation: id ? 'schedule:update' : 'schedule:create', venueId, actorId, requestId, resourceId: saved.id });
      return serializeSchedule(saved);
    },

    async changeException({ venueId, principal, actorId, requestId, id, input, remove = false, expected }) {
      const saved = await repository.edit(venueId, async (tx, { timezone }) => {
        const now = clock();
        const today = venueLocalDateTime(now, timezone).date;
        const current = id && await repository.findException(tx, venueId, id);
        if (id && !current) throw new NotFoundError('Exception not found');
        if (current) assertFutureDate(toDateOnly(current.exceptionDate), today);
        // Check the revision under the venue lock before merging a partial edit into changed values.
        const revision = current && nextRevision(current, remove ? expected : input.expected_updated_at, now);
        let data;
        let court;
        if (!remove) {
          const date = input.exception_date ?? toDateOnly(current?.exceptionDate);
          assertFutureDate(date, today);
          data = {
            venueId,
            courtId: input.court_id === undefined ? current?.courtId ?? null : input.court_id,
            exceptionDate: toDateValue(date),
            exceptionType: input.exception_type ?? current?.exceptionType,
            reason: input.reason === undefined ? current?.reason ?? null : input.reason,
            openTime: input.open_time ? timeValue(input.open_time) : current?.openTime,
            closeTime: input.close_time ? timeValue(input.close_time) : current?.closeTime,
          };
          court = await validateCourt(tx, venueId, data.courtId);
          if (data.exceptionType === 'closed') {
            if (input.open_time || input.close_time) throw new BadRequestError('A closure has no opening or closing time');
            data.openTime = null;
            data.closeTime = null;
          } else if (!(timeToMinutes(data.openTime) < timeToMinutes(data.closeTime))) {
            throw new BadRequestError('Enter an end time after the start time', { code: 'INVALID_EXCEPTION_HOURS' });
          }
        }
        const scopes = [current, data].filter(Boolean);
        const dates = [...new Set(scopes.map((row) => toDateOnly(row.exceptionDate)))].map(toDateValue);
        const courtIds = scopes.every((row) => row.courtId) ? [...new Set(scopes.map((row) => row.courtId))] : undefined;
        const exceptions = await repository.findExceptions(tx, venueId, undefined, dates);
        const overlap = data && exceptions.find((row) => row.id !== id && row.courtId === data.courtId
          && toDateOnly(row.exceptionDate) === toDateOnly(data.exceptionDate)
          && isTimedBlock(row) === isTimedBlock(data)
          && (!isTimedBlock(data) || intervalsOverlap(row.openTime, row.closeTime, data.openTime, data.closeTime)));
        if (overlap) {
          const message = isTimedBlock(overlap)
            ? `A timed closure from ${formatTime(overlap.openTime)} to ${formatTime(overlap.closeTime)} already applies to this date and scope.`
            : 'This date and scope already have a full-day closure or modified hours. Edit the existing exception.';
          throw new ConflictError(message, { code: 'EXCEPTION_OVERLAP' });
        }
        await repository.lockPendingBookings(tx, venueId, { dates, courtIds });
        const checkedAt = clock();
        await requireManagementPermission(tx, principal, venueId, Permissions.EDIT_SCHEDULE, checkedAt);
        for (const row of scopes) assertFutureDate(toDateOnly(row.exceptionDate), venueLocalDateTime(checkedAt, timezone).date);
        if (current && data) data.updatedAt = revision;
        const rows = await repository.findCommitments(tx, venueId, { dates, courtIds, now: checkedAt });
        const proposal = data && { ...data, id };
        const nextExceptions = replace(exceptions, id, proposal);
        const modifiedHours = proposal?.exceptionType === 'modified_hours';
        const courtsWithoutFullSlot = [];
        if (rows.length || modifiedHours) {
          const schedules = await repository.findSchedules(tx, venueId, courtIds?.length === 1 ? courtIds[0] : undefined);
          if (modifiedHours) {
            // Validate court-specific hours even when a venue closure temporarily takes precedence.
            const courts = court ? [court] : await repository.findActiveCourts(tx, venueId);
            courtsWithoutFullSlot.push(...validateModifiedHours({
              proposal, courts, schedules, exceptions: court ? [proposal] : nextExceptions,
            }));
          }
          assertCommitments({ rows, schedules, exceptions, timezone, nextSchedules: schedules, nextExceptions, now: checkedAt });
        }
        const result = remove ? await repository.deleteException(tx, id)
          : await repository.saveException(tx, id, id ? data : { ...data, createdBy: actorId });
        const action = remove ? 'exception:delete' : id ? 'exception:update' : 'exception:create';
        await auditConfiguration(tx, { principal, venueId, requestId }, action, result.id, {
          ...(current && { previous: exceptionEffect(current) }),
          ...(!remove && { current: exceptionEffect(result) }),
        });
        return { result, courtsWithoutFullSlot };
      });
      audit({
        operation: remove ? 'exception:delete' : id ? 'exception:update' : 'exception:create',
        venueId, actorId, requestId, resourceId: saved.result.id,
      });
      return remove ? null : {
        ...serializeException(saved.result),
        ...(saved.courtsWithoutFullSlot.length && { courts_without_full_slot: saved.courtsWithoutFullSlot }),
      };
    },
  };
};
