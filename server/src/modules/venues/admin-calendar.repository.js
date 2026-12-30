import { Prisma } from '@prisma/client';
import { getPrisma } from '../../lib/prisma.js';
import { NotFoundError } from '../../utils/api-error.js';
import { buildPagination } from '../../utils/pagination.js';
import { toDateValue } from '../bookings/booking-time.js';
import { withVenueCalendarLock } from './venue-calendar-lock.js';

const courtOrder = [{ displayOrder: 'asc' }, { id: 'asc' }];
const exceptionOrder = [{ exceptionDate: 'asc' }, { id: 'asc' }];

export const createAdminCalendarRepository = ({ prisma } = {}) => {
  const db = () => prisma || getPrisma();

  return {
    async listCourts(venueId) {
      const venue = await db().venue.findFirst({
        where: { id: venueId, isActive: true, deletedAt: null },
        select: { courts: { where: { deletedAt: null }, orderBy: courtOrder } },
      });
      if (!venue) throw new NotFoundError('Venue not found');
      return venue.courts;
    },

    async listSchedules(venueId) {
      const venue = await db().venue.findFirst({
        where: { id: venueId, isActive: true, deletedAt: null },
        select: {
          id: true, timezone: true, rolloverTime: true,
          courts: { where: { deletedAt: null }, select: { id: true, name: true, status: true }, orderBy: courtOrder },
          schedules: { orderBy: [{ courtId: 'asc' }, { createdAt: 'asc' }, { id: 'asc' }] },
        },
      });
      if (!venue) throw new NotFoundError('Venue not found');
      return venue;
    },

    async listExceptions(venueId, query) {
      const where = {
        venueId,
        venue: { isActive: true, deletedAt: null },
        ...(query.court_id ? { courtId: query.court_id } : {}),
        ...(query.from || query.to ? { exceptionDate: {
          ...(query.from ? { gte: toDateValue(query.from) } : {}),
          ...(query.to ? { lte: toDateValue(query.to) } : {}),
        } } : {}),
      };
      return db().$transaction(async tx => {
        const total = await tx.scheduleException.count({ where });
        const { skip, limit, pagination } = buildPagination(query, total, { clamp: true });
        const rows = await tx.scheduleException.findMany({ where, skip, take: limit, orderBy: exceptionOrder });
        return { rows, pagination };
      }, { isolationLevel: 'RepeatableRead' });
    },

    edit(venueId, work) {
      return withVenueCalendarLock({ db: db(), venueId, edit: true }, work);
    },

    findCourt(tx, venueId, id) {
      return tx.court.findFirst({ where: { id, venueId, deletedAt: null }, include: { basePrice: true } });
    },

    findActiveCourts(tx, venueId) {
      return tx.court.findMany({
        where: { venueId, status: 'active', deletedAt: null },
        select: { id: true },
        orderBy: courtOrder,
      });
    },

    lockPendingBookings(tx, venueId, { courtIds, startDate, dates }) {
      const courts = courtIds ? Prisma.sql`AND s.court_id IN (${Prisma.join(courtIds.map(id => Prisma.sql`${id}::uuid`))})` : Prisma.empty;
      const days = dates ? Prisma.sql`s.slot_date IN (${Prisma.join(dates)})` : Prisma.sql`s.slot_date >= ${startDate}::date`;
      // Confirmation, wallet payment and expiry take this same booking lock.
      // Include expired-but-still-pending holds: a confirmation might have
      // started before their deadline and still be committing.
      return tx.$queryRaw`
        SELECT b.id FROM bookings b
        WHERE b.venue_id = ${venueId}::uuid AND b.status = 'pending_payment'
          AND EXISTS (
            SELECT 1 FROM booking_slots s WHERE s.booking_id = b.id
              ${courts} AND ${days}
          )
        ORDER BY b.id FOR NO KEY UPDATE OF b
      `;
    },

    updateCourt(tx, id, data) {
      return tx.court.update({ where: { id }, data });
    },

    findSchedules(tx, venueId, courtId) {
      return tx.schedule.findMany({ where: { venueId, ...(courtId ? { courtId } : {}) } });
    },

    findException(tx, venueId, id) {
      return tx.scheduleException.findFirst({ where: { id, venueId } });
    },

    findExceptions(tx, venueId, startDate, dates) {
      return tx.scheduleException.findMany({
        where: { venueId, exceptionDate: dates ? { in: dates } : { gte: startDate } },
      });
    },

    findCommitments(tx, venueId, { startDate, dates, courtIds, now }) {
      return tx.bookingSlot.findMany({
        where: {
          slotDate: dates ? { in: dates } : { gte: startDate },
          ...(courtIds ? { courtId: { in: courtIds } } : {}),
          booking: { venueId },
          OR: [
            { status: { in: ['confirmed', 'walk_in'] } },
            { status: 'pending_payment', booking: { OR: [{ expiresAt: { gt: now } }, { expiresAt: null }] } },
          ],
        },
        select: { bookingId: true, courtId: true, slotDate: true, slotStartTime: true, slotEndTime: true },
        orderBy: [{ slotDate: 'asc' }, { slotStartTime: 'asc' }, { id: 'asc' }],
      });
    },

    saveSchedule(tx, id, data) {
      return id ? tx.schedule.update({ where: { id }, data }) : tx.schedule.create({ data });
    },

    saveException(tx, id, data) {
      return id ? tx.scheduleException.update({ where: { id }, data }) : tx.scheduleException.create({ data });
    },

    deleteException(tx, id) {
      return tx.scheduleException.delete({ where: { id } });
    },
  };
};
