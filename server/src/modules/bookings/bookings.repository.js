import { Prisma } from '@prisma/client';

import { getPrisma } from '../../lib/prisma.js';
import { ConflictError, NotFoundError } from '../../utils/api-error.js';
import { formatTime, toDateValue } from './booking-time.js';
import { DEFAULT_SWEEP_LIMIT } from './bookings.constants.js';
import { occupyingStatuses } from '../venues/venue-calendar.js';
import { withVenueCalendarLock } from '../venues/venue-calendar-lock.js';
import { buildPagination } from '../../utils/pagination.js';
import { findOrCreatePhoneUser } from '../../shared/phone-user.js';

const toMoney = (value) => Number(value || 0);

const lockBooking = (tx, id) => tx.$queryRaw`SELECT id FROM bookings WHERE id = ${id}::uuid FOR NO KEY UPDATE`;

const intervalFilter = (units) => units.map((unit) => ({
  courtId: unit.courtId,
  slotStartTime: { lt: unit.slotEndTime },
  slotEndTime: { gt: unit.slotStartTime },
}));

const adminBookingInclude = {
  user: { select: { name: true } },
  slots: { include: { court: { select: { id: true, name: true } } }, orderBy: [{ slotStartTime: 'asc' }, { courtId: 'asc' }] },
  payments: { where: { gateway: 'cash' }, select: { gateway: true, amount: true, currency: true, status: true } },
};

const bookingIncludeForPayment = {
  user: {
    select: {
      id: true,
      walletCredits: true,
    },
  },
  payments: {
    orderBy: { createdAt: 'desc' },
  },
};

export const createBookingsRepository = ({ prisma, rewardIssuance, notificationPlanner } = {}) => {
  const db = () => prisma || getPrisma();

  // Issue reward instances inside the same transaction that confirms the
  // booking (spec §12.2): confirmation and issuance commit or roll back
  // together. No-op when the issuance service is not injected (unit tests).
  const issueRewards = async (tx, booking, now) => {
    if (!rewardIssuance) return;
    await rewardIssuance.issueForBooking({ tx, booking, now });
  };

  // Schedule notification outbox rows inside the same confirm transaction
  // (ADR-011): a confirmed booking and its scheduled reminders/review request
  // commit atomically; a rolled-back confirm leaves no orphaned rows. No-op
  // when the planner is not injected (unit tests). Duplicate confirm signals
  // are absorbed by the planner's UNIQUE (booking_id, type) guard.
  const scheduleNotifications = async (tx, booking, now) => {
    if (!notificationPlanner) return;
    await notificationPlanner.scheduleForBooking({ tx, booking, now });
  };

  const expireHold = async (tx, id, now) => {
    await lockBooking(tx, id);
    const booking = await tx.booking.findUnique({ where: { id } });
    if (booking?.status !== 'pending_payment' || !booking.expiresAt || booking.expiresAt > now) return null;
    await tx.booking.update({ where: { id }, data: { status: 'expired', creditsApplied: 0 } });
    await tx.bookingSlot.updateMany({ where: { bookingId: id, status: 'pending_payment' }, data: { status: 'expired' } });
    // An initiated gateway order can still settle and must remain reconcilable.
    const creditsApplied = toMoney(booking.creditsApplied);
    if (creditsApplied > 0) {
      const user = await tx.user.update({
        where: { id: booking.userId },
        data: { walletCredits: { increment: creditsApplied } },
        select: { walletCredits: true },
      });
      await tx.walletTransaction.create({
        data: {
          userId: booking.userId, bookingId: id, type: 'credit_issued',
          amount: creditsApplied, balanceAfter: user.walletCredits, reason: 'Booking hold expired',
        },
      });
    }
    return creditsApplied;
  };

  const writeReservation = async (tx, { booking, slotUnits, now }) => {
    const expired = await tx.booking.findMany({
      where: {
        venueId: booking.venueId, slotDate: booking.slotDate,
        status: 'pending_payment', expiresAt: { lte: now },
        slots: { some: { status: 'pending_payment', OR: intervalFilter(slotUnits) } },
      },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    for (const { id } of expired) await expireHold(tx, id, now);
    const created = await tx.booking.create({ data: booking });
    await tx.bookingSlot.createMany({ data: slotUnits.map((unit) => ({ ...unit, bookingId: created.id })) });
    return created;
  };

  return {
    withReservation(venueId, work) {
      return withVenueCalendarLock({ db: db(), venueId }, work);
    },

    async getHoldContext({ venueId, couponCode, tx, now = new Date() }) {
      const client = tx || db();
      const queries = [
        () => client.venue.findFirst({
          where: {
            id: venueId,
            deletedAt: null,
            isActive: true,
          },
        }),
        () => client.court.findMany({
          where: {
            venueId,
            deletedAt: null,
          },
          include: {
            basePrice: true,
          },
          orderBy: { displayOrder: 'asc' },
        }),
        () => client.pricingRule.findMany({
          where: {
            venueId,
            isActive: true,
          },
          orderBy: [
            { priority: 'asc' },
            { createdAt: 'asc' },
          ],
        }),
        () => couponCode ? client.coupon.findFirst({
          where: {
            code: couponCode,
            isActive: true,
            deletedAt: null,
            OR: [
              { venueId },
              { venueId: null },
            ],
            AND: [
              {
                OR: [
                  { validFrom: null },
                  { validFrom: { lte: now } },
                ],
              },
              {
                OR: [
                  { validUntil: null },
                  { validUntil: { gte: now } },
                ],
              },
            ],
          },
        }) : null,
      ];
      const result = [];
      if (tx) {
        for (const query of queries) result.push(await query());
      }
      const [venue, courts, pricingRules, coupon] = tx ? result : await Promise.all(queries.map((query) => query()));

      if (!venue) {
        throw new NotFoundError('Venue not found');
      }

      return {
        venue,
        courts,
        pricingRules,
        coupon,
      };
    },

    async countActivePendingHolds({ userId, now }) {
      return db().booking.count({
        where: {
          userId,
          status: 'pending_payment',
          expiresAt: { gt: now },
        },
      });
    },

    createHold({ tx, booking, slotUnits, now }) {
      return writeReservation(tx, { booking, slotUnits, now });
    },

    async findUnavailableUnits({ slotUnits, slotDate, now }) {
      const rows = await db().bookingSlot.findMany({
        where: {
          slotDate: toDateValue(slotDate),
          OR: intervalFilter(slotUnits),
          status: { in: occupyingStatuses },
        },
        include: {
          court: { select: { id: true, name: true } },
          booking: { select: { expiresAt: true, status: true } },
        },
      });

      return rows
        .filter((row) => row.status !== 'pending_payment' || !row.booking?.expiresAt || row.booking.expiresAt > now)
        .map((row) => ({
          court_id: row.courtId,
          court_name: row.court?.name,
          slot_start_time: formatTime(row.slotStartTime),
        }));
    },

    findAdminRequest({ tx, venueId, actorId, requestKey }) {
      return (tx || db()).booking.findFirst({
        where: { venueId, createdBy: actorId, requestKey }, select: { id: true, requestFingerprint: true },
      });
    },

    getAdminBooking(venueId, id) {
      return db().booking.findFirstOrThrow({ where: { venueId, id }, include: adminBookingInclude });
    },

    async createAdminReservation({ tx, booking, slotUnits, player, currency, now }) {
      if (player) {
        const { user } = await findOrCreatePhoneUser(tx, player);
        if (user.deletedAt) throw new ConflictError('This player account is unavailable', { code: 'PLAYER_UNAVAILABLE' });
        booking = { ...booking, userId: user.id };
      }
      const created = await writeReservation(tx, { booking, slotUnits, now });
      if (player) {
        await tx.payment.create({ data: {
          bookingId: created.id, gateway: 'cash', paymentMode: 'cash', status: 'success',
          amount: created.totalAmount, currency,
        } });
        await issueRewards(tx, created, now);
        await scheduleNotifications(tx, created, now);
      }
      return created;
    },

    async listAdminBookings({ venueId, query }) {
      const { skip, limit } = buildPagination(query);
      const dateRange = {
        ...(query.from ? { gte: toDateValue(query.from) } : {}),
        ...(query.to ? { lte: toDateValue(query.to) } : {}),
      };
      const where = {
        venueId, venue: { isActive: true, deletedAt: null },
        ...(Object.keys(dateRange).length ? { slotDate: dateRange } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(query.court_id ? { slots: { some: { courtId: query.court_id } } } : {}),
      };
      const [rows, total] = await Promise.all([
        db().booking.findMany({
          where, skip, take: limit, include: adminBookingInclude,
          orderBy: [{ slotDate: 'desc' }, { sessionStartTime: 'desc' }, { id: 'desc' }],
        }),
        db().booking.count({ where }),
      ]);
      return { rows, pagination: buildPagination(query, total).pagination };
    },

    async acceptWaiver({ userId, bookingId, acceptedAt, ipAddress }) {
      try {
        return await db().booking.update({
          where: {
            id: bookingId,
            userId,
          },
          data: {
            waiverAccepted: true,
            waiverAcceptedAt: acceptedAt,
            waiverIpAddress: ipAddress,
          },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
          throw new NotFoundError('Booking not found');
        }
        throw error;
      }
    },

    async getBookingForPayment({ bookingId, userId }) {
      return db().booking.findFirst({
        where: {
          id: bookingId,
          userId,
        },
        include: bookingIncludeForPayment,
      });
    },

    async findReusableInitiatedPayment({ bookingId }) {
      return db().payment.findFirst({
        where: {
          bookingId,
          status: 'initiated',
        },
        orderBy: { createdAt: 'desc' },
      });
    },

    async confirmWalletOnlyPayment({ bookingId, userId, creditsApplied, now }) {
      return db().$transaction(async (tx) => {
        await lockBooking(tx, bookingId);
        const booking = await tx.booking.findFirst({
          where: {
            id: bookingId,
            userId,
          },
        });

        if (!booking) throw new NotFoundError('Booking not found');
        if (booking.status === 'confirmed') {
          const payment = await tx.payment.findFirst({ where: { bookingId, gateway: 'wallet' } });
          return { booking, payment };
        }
        if (booking.status !== 'pending_payment' || (booking.expiresAt && booking.expiresAt <= now)) {
          throw new ConflictError('Booking is not payable', { code: 'INVALID_BOOKING_STATE' });
        }

        const user = await tx.user.findUnique({
          where: { id: userId },
          select: { walletCredits: true },
        });
        const currentBalance = toMoney(user?.walletCredits);

        if (currentBalance < creditsApplied) {
          throw new ConflictError('Insufficient wallet balance', { code: 'INSUFFICIENT_WALLET_BALANCE' });
        }

        const balanceAfter = currentBalance - creditsApplied;
        if (creditsApplied > 0) {
          await tx.user.update({
            where: { id: userId },
            data: { walletCredits: { decrement: creditsApplied } },
          });
          await tx.walletTransaction.create({
            data: {
              userId,
              bookingId,
              type: 'credit_redeemed',
              amount: creditsApplied,
              balanceAfter,
              reason: 'Booking payment',
            },
          });
        }

        const payment = await tx.payment.create({
          data: {
            bookingId,
            gateway: 'wallet',
            amount: 0,
            currency: 'INR',
            status: 'success',
            idempotencyKey: `wallet:${bookingId}`,
            webhookReceivedAt: now,
          },
        });

        const confirmed = await tx.booking.update({
          where: { id: bookingId },
          data: {
            status: 'confirmed',
            creditsApplied,
          },
        });

        await tx.bookingSlot.updateMany({
          where: { bookingId },
          data: { status: 'confirmed' },
        });

        await issueRewards(tx, confirmed, now);
        await scheduleNotifications(tx, confirmed, now);

        return { booking: confirmed, payment };
      });
    },

    async initiateProviderPayment({ bookingId, userId, providerOrder, creditsApplied, providerAmount, now }) {
      return db().$transaction(async (tx) => {
        await lockBooking(tx, bookingId);
        const booking = await tx.booking.findFirst({
          where: {
            id: bookingId,
            userId,
          },
          include: { user: true },
        });
        if (!booking) throw new NotFoundError('Booking not found');
        if (booking.status !== 'pending_payment' || (booking.expiresAt && booking.expiresAt <= now)) {
          throw new ConflictError('Booking is not payable', { code: 'INVALID_BOOKING_STATE' });
        }

        const currentBalance = toMoney(booking.user.walletCredits);
        if (creditsApplied > currentBalance) {
          throw new ConflictError('Insufficient wallet balance', { code: 'INSUFFICIENT_WALLET_BALANCE' });
        }

        if (creditsApplied > 0) {
          const balanceAfter = currentBalance - creditsApplied;
          await tx.user.update({
            where: { id: userId },
            data: { walletCredits: { decrement: creditsApplied } },
          });
          await tx.walletTransaction.create({
            data: {
              userId,
              bookingId,
              type: 'credit_redeemed',
              amount: creditsApplied,
              balanceAfter,
              reason: 'Booking payment reservation',
            },
          });
        }

        const payment = await tx.payment.create({
          data: {
            bookingId,
            gateway: providerOrder.gateway,
            merchantOrderId: providerOrder.merchant_order_id,
            gatewayOrderId: providerOrder.gateway_order_id || null,
            amount: providerAmount,
            currency: providerOrder.currency || 'INR',
            status: 'initiated',
            idempotencyKey: providerOrder.idempotency_key || `${providerOrder.gateway}:${bookingId}:${providerOrder.merchant_order_id}`,
            rawWebhookPayload: {
              redirect_url: providerOrder.redirect_url,
              created_at: now.toISOString(),
            },
          },
        });

        const updatedBooking = await tx.booking.update({
          where: { id: bookingId },
          data: { creditsApplied },
        });

        return { booking: updatedBooking, payment };
      });
    },

    async getPaymentWithBooking({ merchantOrderId }) {
      return db().payment.findUnique({
        where: { merchantOrderId },
        include: {
          booking: {
            include: {
              user: {
                select: {
                  id: true,
                  walletCredits: true,
                },
              },
              venue: {
                select: {
                  id: true,
                  timezone: true,
                },
              },
            },
          },
        },
      });
    },

    async confirmProviderPayment({ paymentId, bookingId, payload, now, forceExpire = false }) {
      return db().$transaction(async (tx) => {
        await lockBooking(tx, bookingId);
        const booking = await tx.booking.findUnique({ where: { id: bookingId } });
        const payment = await tx.payment.findUnique({ where: { id: paymentId } });

        if (!booking || !payment) throw new NotFoundError('Payment not found');
        
        // Idempotency: If already success, return immediately
        if (payment.status === 'success') {
          return { booking, payment, transitioned: false };
        }

        // Terminal state protection: A payment can never transition to success if it is already failed or refunded
        if (payment.status !== 'initiated') {
          throw new ConflictError(`Payment cannot transition from ${payment.status} to success`, { code: 'INVALID_PAYMENT_STATE' });
        }

        const updatedPayment = await tx.payment.update({
          where: { id: paymentId },
          data: {
            status: 'success',
            webhookReceivedAt: now,
            rawWebhookPayload: payload,
          },
        });

        // Booking domain invariants: only pending_payment can transition to confirmed/expired.
        // If already confirmed, it's a no-op. If expired or cancelled, we DO NOT resurrect it.
        let updatedBooking = booking;
        if (booking.status === 'pending_payment') {
          const isExpired = (booking.expiresAt && booking.expiresAt <= now) || forceExpire;
          if (isExpired) {
            updatedBooking = await tx.booking.update({
              where: { id: bookingId },
              data: { status: 'expired' },
            });

            await tx.bookingSlot.updateMany({
              where: { bookingId },
              data: { status: 'expired' },
            });
          } else {
            updatedBooking = await tx.booking.update({
              where: { id: bookingId },
              data: { status: 'confirmed' },
            });

            await tx.bookingSlot.updateMany({
              where: { bookingId },
              data: { status: 'confirmed' },
            });

            await issueRewards(tx, updatedBooking, now);
            await scheduleNotifications(tx, updatedBooking, now);
          }
        }

        return { booking: updatedBooking, payment: updatedPayment, transitioned: true };
      });
    },

    async failProviderPayment({ paymentId, bookingId, rollbackCredits, payload, now }) {
      return db().$transaction(async (tx) => {
        await lockBooking(tx, bookingId);
        const booking = await tx.booking.findUnique({
          where: { id: bookingId },
          include: { user: true },
        });
        const payment = await tx.payment.findUnique({ where: { id: paymentId } });

        if (!booking || !payment) throw new NotFoundError('Payment not found');
        
        // Idempotency: If already failed, return immediately
        if (payment.status === 'failed') {
          return { booking, payment };
        }

        // Terminal state protection: A payment can never transition to failed if it is already success or refunded
        if (payment.status !== 'initiated') {
          throw new ConflictError(`Payment cannot transition from ${payment.status} to failed`, { code: 'INVALID_PAYMENT_STATE' });
        }

        if (rollbackCredits && toMoney(booking.creditsApplied) > 0) {
          const amount = toMoney(booking.creditsApplied);
          const balanceAfter = toMoney(booking.user.walletCredits) + amount;
          await tx.user.update({
            where: { id: booking.userId },
            data: { walletCredits: { increment: amount } },
          });
          await tx.walletTransaction.create({
            data: {
              userId: booking.userId,
              bookingId,
              type: 'credit_issued',
              amount,
              balanceAfter,
              reason: 'Booking payment failed',
            },
          });
        }

        const updatedPayment = await tx.payment.update({
          where: { id: paymentId },
          data: {
            status: 'failed',
            webhookReceivedAt: now,
            rawWebhookPayload: payload,
          },
        });

        // Booking domain invariants: only pending_payment can transition to expired/cancelled.
        let updatedBooking = booking;
        if (booking.status === 'pending_payment') {
          updatedBooking = await tx.booking.update({
            where: { id: bookingId },
            data: { creditsApplied: 0 },
          });
        }

        return { booking: updatedBooking, payment: updatedPayment };
      });
    },

    async expirePendingHolds({ now, limit = DEFAULT_SWEEP_LIMIT }) {
      const candidates = await db().booking.findMany({
        where: { status: 'pending_payment', expiresAt: { lte: now } },
        orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }],
        take: limit,
        select: { id: true },
      });
      let expiredCount = 0;
      let walletCreditsRolledBack = 0;
      for (const { id } of candidates) {
        const restored = await db().$transaction((tx) => expireHold(tx, id, now));
        if (restored === null) continue;
        expiredCount += 1;
        walletCreditsRolledBack += restored;
      }
      return { expired_count: expiredCount, wallet_credits_rolled_back: walletCreditsRolledBack };
    },

    async expireBooking({ bookingId, now }) {
      return db().$transaction(async (tx) => {
        if (await expireHold(tx, bookingId, now) === null) return null;
        return tx.booking.findUnique({
          where: { id: bookingId },
          include: { slots: true, payments: true },
        });
      });
    },

    async getBooking({ userId, bookingId }) {
      return db().booking.findFirst({
        where: {
          id: bookingId,
          userId,
          bookingType: { not: 'admin_block' },
        },
        include: {
          venue: {
            select: {
              id: true,
              name: true,
              slug: true,
              address: true,
              city: true,
              timezone: true,
              currency: true,
              phone: true,
              secondaryPhone: true,
              email: true,
            },
          },
          slots: {
            orderBy: [
              { slotStartTime: 'asc' },
              { courtId: 'asc' },
            ],
            include: {
              court: { select: { id: true, name: true } },
            },
          },
          payments: { orderBy: { createdAt: 'desc' } },
        },
      });
    },

    async getBookingForReconciliation({ bookingId }) {
      return db().booking.findUnique({
        where: { id: bookingId },
      });
    },

    async confirmBooking({ bookingId, now = new Date() }) {
      return db().$transaction(async (tx) => {
        await lockBooking(tx, bookingId);
        const booking = await tx.booking.findUnique({ where: { id: bookingId } });
        if (!booking) throw new NotFoundError('Booking not found');

        if (booking.status === 'confirmed') {
          return booking;
        }

        if (booking.status !== 'pending_payment') {
          throw new ConflictError('Booking cannot be confirmed in this state', { code: 'INVALID_BOOKING_STATE' });
        }

        const confirmed = await tx.booking.update({
          where: { id: bookingId },
          data: { status: 'confirmed' },
        });

        await tx.bookingSlot.updateMany({
          where: { bookingId },
          data: { status: 'confirmed' },
        });

        await issueRewards(tx, confirmed, now);
        await scheduleNotifications(tx, confirmed, now);

        return confirmed;
      });
    },

    async restoreWalletCredits({ bookingId }) {
      return db().$transaction(async (tx) => {
        await lockBooking(tx, bookingId);
        const booking = await tx.booking.findUnique({
          where: { id: bookingId },
          include: { user: true },
        });

        if (!booking) throw new NotFoundError('Booking not found');
        const creditsToRestore = toMoney(booking.creditsApplied);

        if (creditsToRestore > 0) {
          // Zero out on booking first
          await tx.booking.update({
            where: { id: bookingId },
            data: { creditsApplied: 0 },
          });

          // Increment user balance
          const updatedUser = await tx.user.update({
            where: { id: booking.userId },
            data: { walletCredits: { increment: creditsToRestore } },
            select: { walletCredits: true },
          });

          // Create transaction log
          await tx.walletTransaction.create({
            data: {
              userId: booking.userId,
              bookingId,
              type: 'credit_issued',
              amount: creditsToRestore,
              balanceAfter: updatedUser.walletCredits,
              reason: 'Reconciliation refund for expired booking wallet credits',
            },
          });

          return { restoredAmount: creditsToRestore, balanceAfter: updatedUser.walletCredits };
        }

        return { restoredAmount: 0, balanceAfter: toMoney(booking.user?.walletCredits) };
      });
    },

    async findPastConfirmedBookings({ now, limit = DEFAULT_SWEEP_LIMIT }) {
      const dateCutoff = new Date(now);
      dateCutoff.setUTCDate(dateCutoff.getUTCDate() + 1); // 1 day ahead safely covers timezone differences

      return db().booking.findMany({
        where: {
          status: { in: ['confirmed', 'walk_in'] },
          slotDate: { lte: dateCutoff },
        },
        orderBy: { slotDate: 'asc' },
        take: limit,
        include: {
          venue: {
            select: {
              timezone: true,
            },
          },
        },
      });
    },

    async transitionToCompleted(bookingIds) {
      if (!bookingIds || bookingIds.length === 0) return { count: 0 };

      return db().$transaction(async (tx) => {
        const bookingsResult = await tx.booking.updateMany({
          where: {
            id: { in: bookingIds },
            status: { in: ['confirmed', 'walk_in'] },
          },
          data: { status: 'completed' },
        });

        await tx.bookingSlot.updateMany({
          where: {
            bookingId: { in: bookingIds },
            status: { in: ['confirmed', 'walk_in'] },
          },
          data: { status: 'completed' },
        });

        return { count: bookingsResult.count };
      });
    },
  };
};
