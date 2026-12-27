import { Prisma } from '@prisma/client';
import { NotFoundError } from '../../utils/api-error.js';
import { createVenuesRepository } from '../venues/venues.repository.js';
import { venueDayBounds, toDateValue } from './booking-time.js';

export async function readOverview({ db, venueId, now, bookingInclude }) {
  return db.$transaction(async (tx) => {
    const venue = await tx.venue.findFirst({ where: { id: venueId, isActive: true, deletedAt: null } });
    if (!venue) throw new NotFoundError('Venue not found');
    const { date, start, end } = venueDayBounds(now, venue.timezone);
    const range = { gte: start, lt: end };
    const captured = { gateway: 'razorpay', status: 'success', capturedAt: range, booking: { venueId } };
    const razorpay = await tx.payment.aggregate({ where: captured, _sum: { amount: true } });
    const cash = await tx.payment.aggregate({
      where: { gateway: 'cash', status: 'success', createdAt: range, booking: { venueId } },
      _sum: { amount: true },
    });
    const refunds = await tx.refund.aggregate({
      where: { status: 'processed', payment: captured },
      _sum: { amount: true },
    });
    const revenue = new Prisma.Decimal(razorpay._sum.amount ?? 0)
      .plus(cash._sum.amount ?? 0).minus(refunds._sum.amount ?? 0);
    const pending = await tx.booking.count({
      where: { venueId, status: 'pending_payment', expiresAt: { gt: now } },
    });
    const bookings = await tx.booking.findMany({
      where: { venueId, slotDate: toDateValue(date) },
      include: { ...bookingInclude, payments: {
        where: { gateway: 'cash' }, select: { gateway: true, amount: true, currency: true, status: true },
      } },
      orderBy: [{ sessionStartTime: 'asc' }, { id: 'asc' }],
    });
    const context = await createVenuesRepository().getAvailabilityContext({
      venueId, date, kind: 'overview', tx, baseContext: { venue, pricingRules: [] },
    });
    return { context, date, revenue: Number(revenue), pending, bookings };
  }, { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
}
