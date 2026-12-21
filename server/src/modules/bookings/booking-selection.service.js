import {
  isDateWithinAdvanceWindow,
  localDateTimeToUtc,
  timeToMinutes,
} from './booking-time.js';
import { BadRequestError, ConflictError } from '../../utils/api-error.js';

const normalizeUniqueSorted = (values) => [...new Set(values)].sort();

export const createBookingSelectionService = ({ clock = () => new Date() } = {}) => ({
  validateSelection({
    venue,
    courts = [],
    availability,
    input,
    kind = 'customer',
    now = clock(),
  }) {
    const courtIds = normalizeUniqueSorted(input.court_ids || []);
    const slotStartTimes = normalizeUniqueSorted(input.slot_start_times || []);

    if (courtIds.length === 0) {
      throw new BadRequestError('At least one court is required', { code: 'COURTS_REQUIRED' });
    }

    if (slotStartTimes.length === 0) {
      throw new BadRequestError('At least one slot is required', { code: 'SLOTS_REQUIRED' });
    }

    if (kind === 'customer' && !isDateWithinAdvanceWindow({ slotDate: input.slot_date, venue, now })) {
      throw new BadRequestError('Date is outside the booking window', { code: 'DATE_OUTSIDE_BOOKING_WINDOW' });
    }

    for (const slotStartTime of kind === 'walk_in' ? [] : slotStartTimes) {
      const slotStartUtc = localDateTimeToUtc(input.slot_date, slotStartTime, venue.timezone);
      if (now >= slotStartUtc) {
        throw new BadRequestError(`Slot starting at ${slotStartTime} is in the past`, { code: 'SLOT_IN_PAST' });
      }
    }

    const selectedCourts = courtIds.map((courtId) => {
      const court = courts.find((item) => item.id === courtId);
      if (!court || court.venueId !== venue.id || court.status !== 'active') {
        throw new BadRequestError('One or more courts are invalid', { code: 'INVALID_COURT' });
      }
      return court;
    });

    const ranges = courtIds.map((courtId) => {
      const courtAvailability = availability.courts.find((court) => court.court_id === courtId);
      if (!courtAvailability) {
        throw new BadRequestError('Court availability was not found', { code: 'INVALID_COURT' });
      }
      return slotStartTimes.map((time) => courtAvailability.slots.find((slot) => slot.start_time === time));
    });

    const reference = ranges[0];
    const slotDurationMins = timeToMinutes(reference[0]?.end_time) - timeToMinutes(reference[0]?.start_time);
    for (const [courtIndex, range] of ranges.entries()) {
      for (const [index, slot] of range.entries()) {
        const previous = range[index - 1];
        if (previous && previous.end_time !== slotStartTimes[index]) {
          throw new BadRequestError('Selected slots must be consecutive', { code: 'SLOTS_NOT_CONSECUTIVE' });
        }
        if (!slot || slot.status !== 'available') {
          throw new ConflictError(`Slot ${slotStartTimes[index]} is not available`, {
            code: 'SLOT_NOT_AVAILABLE', court_id: courtIds[courtIndex], slot_start_time: slotStartTimes[index],
          });
        }
        if (slot.end_time !== reference[index].end_time) {
          throw new BadRequestError('Select matching slot times across all courts', { code: 'INCOMPATIBLE_SLOT_GRIDS' });
        }
        if (![30, 60, 90, 120].includes(slotDurationMins)
          || timeToMinutes(slot.end_time) - timeToMinutes(slot.start_time) !== slotDurationMins) {
          throw new BadRequestError('Select matching slot times across all courts', { code: 'INCOMPATIBLE_SLOT_GRIDS' });
        }
      }
    }

    return {
      courts: selectedCourts,
      slotStartTimes,
      slotDurationMins,
    };
  },
});
