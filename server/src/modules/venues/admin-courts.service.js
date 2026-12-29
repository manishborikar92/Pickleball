import { ConflictError, NotFoundError } from '../../utils/api-error.js';
import logger from '../../utils/logger.js';
import { Permissions } from '../../shared/auth-constants.js';
import { auditConfiguration, requireManagementPermission } from '../../shared/admin-management.js';
import { formatTime, localDateTimeToUtc, toDateOnly, toDateValue, venueLocalDateTime } from '../bookings/booking-time.js';
import { requireBaseRate } from './base-prices.js';
import { serializeCourt } from './venues.repository.js';

const adminCourt = (court) => ({ ...serializeCourt(court), updated_at: court.updatedAt });
const editableFields = { name: 'name', surface_type: 'surfaceType', status: 'status' };

export const createAdminCourtsService = ({ repository, clock = () => new Date(), authorize = requireManagementPermission }) => ({
  async listCourts({ venueId }) {
    return (await repository.listCourts(venueId)).map(adminCourt);
  },

  async updateCourt({ venueId, courtId, input, principal, requestId }) {
    const result = await repository.edit(venueId, async (tx, { timezone }) => {
      await authorize(tx, principal, venueId, Permissions.MANAGE_COURTS, clock());
      const current = await repository.findCourt(tx, venueId, courtId);
      if (!current) throw new NotFoundError('Court not found');

      const changes = Object.fromEntries(Object.entries(editableFields)
        .filter(([key, field]) => input[key] !== undefined && input[key] !== current[field])
        .map(([key, field]) => [field, input[key]]));
      if (!Object.keys(changes).length) return { court: current };
      if (new Date(input.expected_updated_at).getTime() !== current.updatedAt.getTime()) {
        throw new ConflictError('This court was updated by another operator. Reload its details and review your changes.', {
          code: 'COURT_UPDATE_CONFLICT', court_id: courtId,
        });
      }

      if (changes.status === 'active') requireBaseRate(current);
      if (changes.status && changes.status !== 'active') {
        const startDate = toDateValue(venueLocalDateTime(clock(), timezone).date);
        await repository.lockPendingBookings(tx, venueId, { courtIds: [courtId], startDate });
        await authorize(tx, principal, venueId, Permissions.MANAGE_COURTS, clock());
        const now = clock();
        const commitments = await repository.findCommitments(tx, venueId, {
          startDate, courtIds: [courtId], now,
        });
        const conflict = commitments.find((slot) => localDateTimeToUtc(toDateOnly(slot.slotDate), slot.slotEndTime, timezone) > now);
        if (conflict) {
          throw new ConflictError('This court has an existing booking or active hold.', {
            code: 'COURT_BOOKING_CONFLICT', booking_id: conflict.bookingId, court_id: courtId,
            slot_date: toDateOnly(conflict.slotDate), start_time: formatTime(conflict.slotStartTime),
            end_time: formatTime(conflict.slotEndTime),
          });
        }
      }

      // Prisma's timestamp is exposed at millisecond precision. Advance it
      // even when two serialized writes occur within the same millisecond.
      const updatedAt = new Date(Math.max(clock().getTime(), current.updatedAt.getTime() + 1));
      const court = await repository.updateCourt(tx, courtId, { ...changes, updatedAt });
      await auditConfiguration(tx, { principal, venueId, requestId }, 'court:update', courtId, {
        fields: Object.keys(changes), ...(changes.status && { from: current.status, to: changes.status }),
      });
      return { court, changes, previousStatus: current.status };
    });

    if (result.changes) {
      logger.info('Admin court changed', {
        venueId, courtId, actorId: principal.subject, requestId,
        fields: Object.keys(result.changes), previousStatus: result.previousStatus, status: result.court.status,
      });
    }
    return adminCourt(result.court);
  },
});
