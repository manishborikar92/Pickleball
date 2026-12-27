import { randomInt, randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';

import { getPrisma } from '../../lib/prisma.js';
import { AppError, ConflictError, NotFoundError } from '../../utils/api-error.js';
import { formatTime, getBookingEndUtc, getBookingStartUtc, toDateValue, venueLocalDateTime, minutesToTimeDate, timeToMinutes } from './booking-time.js';
import { DEFAULT_SWEEP_LIMIT } from './bookings.constants.js';
import { occupyingStatuses } from '../venues/venue-calendar.js';
import { withVenueCalendarLock } from '../venues/venue-calendar-lock.js';
import { buildPagination } from '../../utils/pagination.js';
import { findOrCreatePhoneUser, lockPhoneNumbers } from '../../shared/phone-user.js';
import { toPaise } from '../payments/razorpay.js';
import { normalizeIndianPhone } from '../auth/auth.utils.js';
import { couponEligibility, couponError } from '../venues/coupons.js';
import { pricingRuleOrder } from '../venues/pricing-rules.js';
import { ADMIN_ROLES, Permissions } from '../../shared/auth-constants.js';
import { auditManagement, lockManagedUsers, requireCustomerGlobalPermission, requireManagementPermission } from '../../shared/admin-management.js';
import { cancellationCredit, canReleaseBlock, isCancellableBooking } from './admin-booking-state.js';
import { voidBookingNotifications } from '../notifications/notifications.repository.js';
import { readOverview } from './admin-overview.repository.js';
import { issueAdministrativeWalletCredit } from '../users/wallet-credit.js';

const toMoney = (value) => Number(value || 0);

const lockBooking = (tx, id) => tx.$queryRaw`SELECT id FROM bookings WHERE id = ${id}::uuid FOR NO KEY UPDATE`;
const lockWallet = (tx, id) => tx.$queryRaw`SELECT id FROM users WHERE id = ${id}::uuid FOR NO KEY UPDATE`;

const checkRedemption = async (tx, booking, phone, clock) => {
  await tx.$queryRaw`SELECT id FROM coupons WHERE id = ${booking.couponId}::uuid FOR NO KEY UPDATE`;
  const now = clock();
  const coupon = await tx.coupon.findUnique({ where: { id: booking.couponId } });
  const code = phone && Number(booking.discountAmount) > 0
    ? await couponEligibility(tx, { coupon, venueId: booking.venueId, phone, userId: booking.userId, now }) : 'COUPON_INVALID';
  return { code, phone, now };
};

const heldRedemption = async (tx, booking, clock) => {
  // Capture can restore wallet credits if the coupon is rejected. Acquire the
  // user lock before the coupon, in the same order as reservation writes.
  await lockWallet(tx, booking.userId);
  const user = await tx.user.findUnique({ where: { id: booking.userId }, select: { phone: true } });
  return checkRedemption(tx, booking, normalizeIndianPhone(user?.phone), clock);
};

const recordCouponUsage = (tx, booking, phone, now) => tx.couponUsage.create({
  data: { couponId: booking.couponId, bookingId: booking.id, userId: booking.userId, phone, usedAt: now },
});

const intervalFilter = (units) => units.map((unit) => ({
  courtId: unit.courtId,
  slotStartTime: { lt: unit.slotEndTime },
  slotEndTime: { gt: unit.slotStartTime },
}));

const adminBookingInclude = {
  user: { select: { name: true } },
  venue: { select: { timezone: true, currency: true } },
  slots: { include: { court: { select: { id: true, name: true, venueId: true } } }, orderBy: [{ slotStartTime: 'asc' }, { courtId: 'asc' }] },
  payments: { select: {
    gateway: true, amount: true, currency: true, status: true, appliedAt: true,
    refunds: { select: { status: true, amount: true } },
  } },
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

  const restoreReservedCredits = async (tx, booking, reason) => {
    const creditsApplied = toMoney(booking.creditsApplied);
    if (creditsApplied > 0) {
      const user = await tx.user.update({
        where: { id: booking.userId },
        data: { walletCredits: { increment: creditsApplied } },
        select: { walletCredits: true },
      });
      await tx.walletTransaction.create({
        data: {
          userId: booking.userId, bookingId: booking.id, type: 'credit_issued',
          amount: creditsApplied, balanceAfter: user.walletCredits, reason,
        },
      });
    }
    return creditsApplied;
  };

  const expireHold = async (tx, id, now, force = false, couponRejectionCode) => {
    await lockBooking(tx, id);
    const booking = await tx.booking.findUnique({ where: { id } });
    if (booking?.status !== 'pending_payment' || (!force && (!booking.expiresAt || booking.expiresAt > now))) return null;
    await tx.booking.update({ where: { id }, data: { status: 'expired', creditsApplied: 0, couponRejectionCode } });
    await tx.bookingSlot.updateMany({ where: { bookingId: id, status: 'pending_payment' }, data: { status: 'expired' } });
    return restoreReservedCredits(tx, booking, 'Booking hold expired');
  };

  const confirmHeld = async (tx, booking, now, redemption) => {
    const confirmed = await tx.booking.update({
      where: { id: booking.id },
      data: { status: 'confirmed', accessPin: booking.accessPin || String(randomInt(10000)).padStart(4, '0') },
    });
    const slots = await tx.bookingSlot.updateMany({
      where: { bookingId: booking.id, status: 'pending_payment' }, data: { status: 'confirmed' },
    });
    if (!slots.count || slots.count !== booking.slotUnitCount) {
      throw new ConflictError('Booking slots are no longer held', { code: 'INVALID_BOOKING_STATE' });
    }
    if (redemption) await recordCouponUsage(tx, confirmed, redemption.phone, redemption.now);
    await issueRewards(tx, confirmed, now);
    await scheduleNotifications(tx, confirmed, now);
    return confirmed;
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
    if (booking.bookingType !== 'admin_block') await lockWallet(tx, booking.userId);
    const created = await tx.booking.create({ data: booking });
    await tx.bookingSlot.createMany({ data: slotUnits.map((unit) => ({ ...unit, bookingId: created.id })) });
    return created;
  };

  const lockVenueBooking = async (tx, venueId, id) => {
    const rows = await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${id}::uuid AND venue_id = ${venueId}::uuid FOR NO KEY UPDATE`;
    if (!rows.length) throw new NotFoundError('Booking not found');
    return tx.booking.findUniqueOrThrow({ where: { id }, include: adminBookingInclude });
  };

  const cancelSlots = async (tx, booking) => {
    if (!booking.slots.length || booking.slots.length !== booking.slotUnitCount
      || booking.slots.some((slot) => slot.status !== booking.status || slot.court.venueId !== booking.venueId)) {
      throw new ConflictError('Booking slot state is inconsistent', { code: 'INVALID_BOOKING_STATE' });
    }
    const result = await tx.bookingSlot.updateMany({
      where: { bookingId: booking.id, status: booking.status }, data: { status: 'cancelled' },
    });
    if (result.count !== booking.slotUnitCount) {
      throw new ConflictError('Booking slot state changed', { code: 'INVALID_BOOKING_STATE' });
    }
    await tx.booking.update({ where: { id: booking.id }, data: { status: 'cancelled' } });
    return result.count;
  };

  return {
    withReservation(venueId, work) {
      return withVenueCalendarLock({ db: db(), venueId }, work);
    },

    async getHoldContext({ venueId, couponCode, tx }) {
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
          orderBy: pricingRuleOrder,
        }),
        () => couponCode ? client.coupon.findUnique({ where: { code: couponCode } }) : null,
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

    async checkQuotedCoupon({ tx, coupon, venueId, userId, phone, now }) {
      const client = tx || db();
      if (userId) {
        const user = await client.user.findUnique({ where: { id: userId }, select: { phone: true } });
        phone = normalizeIndianPhone(user?.phone);
        if (!phone) throw couponError();
      }
      const code = await couponEligibility(client, { coupon, venueId, phone, userId, now });
      if (code) throw couponError(code);
      return { phoneChecked: Boolean(phone) };
    },

    lockCustomerHoldRequests(tx, userId) {
      return tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${userId}, 72))::text`;
    },

    findCustomerHold({ tx, userId, requestKey }) {
      return (tx || db()).booking.findFirst({
        where: { userId, requestKey, bookingType: 'online' },
        include: { slots: { include: { court: { select: { id: true, name: true } } } } },
      });
    },

    async countActivePendingHolds({ userId, now, tx }) {
      return (tx || db()).booking.count({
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

    async createAdminReservation({ tx, booking, slotUnits, player, currency, now, clock = () => now }) {
      if (player) {
        await lockPhoneNumbers(tx, player.phone);
        const { user } = await findOrCreatePhoneUser(tx, player);
        if (user.deletedAt) throw new ConflictError('This player account is unavailable', { code: 'PLAYER_UNAVAILABLE' });
        booking = { ...booking, userId: user.id };
      }
      const created = await writeReservation(tx, { booking, slotUnits, now });
      if (player) {
        if (created.couponId) {
          const redemption = await checkRedemption(tx, created, player.phone, clock);
          if (redemption.code) throw couponError(redemption.code);
          await recordCouponUsage(tx, created, redemption.phone, redemption.now);
        }
        await tx.payment.create({ data: {
          bookingId: created.id, gateway: 'cash', paymentMode: 'cash', status: 'success',
          amount: created.totalAmount, currency,
        } });
        await issueRewards(tx, created, now);
        await scheduleNotifications(tx, created, now);
      }
      return created;
    },

    async listAdminBookings({ venueId, query, principal, now }) {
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
      const { group, booking_type: type } = query;
      if (type) where.bookingType = type;
      else if (group) where.bookingType = group.endsWith('_blocks') ? 'admin_block' : { not: 'admin_block' };
      if (group === 'booked_sessions' && !query.status) where.status = { in: ['confirmed', 'walk_in', 'completed'] };
      if (group === 'live_holds') Object.assign(where, { status: 'pending_payment', expiresAt: { gt: now } });
      if (group === 'released_blocks') where.status = 'cancelled';
      if (group === 'active_blocks' || group === 'past_blocks') {
        const venue = await db().venue.findFirstOrThrow({ where: { id: venueId, isActive: true, deletedAt: null } });
        const local = venueLocalDateTime(now, venue.timezone);
        const date = toDateValue(local.date);
        const end = minutesToTimeDate(timeToMinutes(local.time));
        const active = group === 'active_blocks';
        where.status = 'admin_block';
        where.OR = [
          { slotDate: active ? { gt: date } : { lt: date } },
          { slotDate: date, sessionEndTime: active ? { gt: end } : { lte: end } },
        ];
      }
      const { rows, pagination } = await db().$transaction(async tx => {
        const total = await tx.booking.count({ where });
        const { skip, limit, pagination } = buildPagination(query, total, { clamp: true });
        const rows = await tx.booking.findMany({
          where, skip, take: limit, include: adminBookingInclude,
          orderBy: group === 'active_blocks'
            ? [{ slotDate: 'asc' }, { sessionStartTime: 'asc' }, { id: 'asc' }]
            : [{ slotDate: 'desc' }, { sessionStartTime: 'desc' }, { id: 'desc' }],
        });
        return { rows, pagination };
      }, { isolationLevel: 'RepeatableRead' });
      const eligibleUsers = [...new Set(rows.filter(isCancellableBooking).map(({ userId }) => userId))];
      const creditVenues = eligibleUsers.length ? await db().venueUserRole.findMany({
        where: {
          userId: principal.subject, venue: { isActive: true, deletedAt: null },
          role: { name: { in: [...ADMIN_ROLES] }, permissions: { some: { permission: { key: Permissions.ISSUE_CREDITS } } } },
        },
        select: { venueId: true },
      }) : [];
      const allowedVenues = new Set(creditVenues.map((row) => row.venueId));
      const deniedUsers = new Set();
      if (allowedVenues.has(venueId)) {
        const [bookings, credits] = await Promise.all([
          db().booking.findMany({
            where: { userId: { in: eligibleUsers }, bookingType: { not: 'admin_block' }, venueId: { notIn: [...allowedVenues] } },
            distinct: ['userId'], select: { userId: true },
          }),
          db().walletTransaction.findMany({
            where: { userId: { in: eligibleUsers }, issuanceVenueId: { notIn: [...allowedVenues] } },
            distinct: ['userId'], select: { userId: true },
          }),
        ]);
        for (const { userId } of [...bookings, ...credits]) deniedUsers.add(userId);
      }
      return {
        rows: rows.map((row) => ({ ...row, creditAuthorized: allowedVenues.has(venueId) && !deniedUsers.has(row.userId) })),
        pagination,
      };
    },

    getAdminOverview({ venueId, now }) {
      return readOverview({ db: db(), venueId, now, bookingInclude: adminBookingInclude });
    },

    async cancelAdminBooking({ venueId, id, principal, reason, requestKey, requestId, clock }) {
      return withVenueCalendarLock({ db: db(), venueId }, async (tx, venue) => {
        const key = `${venueId}:${principal.subject}:${requestKey}`;
        await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}, 192))`;
        const booking = await lockVenueBooking(tx, venueId, id);
        await lockManagedUsers(tx, principal.subject, booking.userId);
        await requireManagementPermission(tx, principal, venueId, Permissions.MANAGE_BOOKINGS, clock());
        await requireCustomerGlobalPermission(tx, { principal, venueId, userId: booking.userId, permission: Permissions.ISSUE_CREDITS, clock });

        const replay = await tx.adminAuditEvent.findFirst({
          where: { venueId, actorId: principal.subject, action: 'booking:cancelled', metadata: { path: ['request_key'], equals: requestKey } },
        });
        if (replay) {
          if (replay.resourceId !== id || replay.metadata.reason !== reason) {
            throw new ConflictError('Submission key was used for another cancellation', { code: 'IDEMPOTENCY_KEY_REUSED' });
          }
          return { ...replay.metadata.result, replay: true };
        }
        if (await tx.walletTransaction.findFirst({ where: { issuanceVenueId: venueId, issuedBy: principal.subject, requestKey } })) {
          throw new ConflictError('Submission key was used for another credit', { code: 'IDEMPOTENCY_KEY_REUSED' });
        }
        if (!isCancellableBooking(booking)) {
          throw new ConflictError('Booking cannot be cancelled in its current state', { code: 'INVALID_BOOKING_STATE' });
        }
        const credit = new Prisma.Decimal(cancellationCredit(booking));
        const user = await tx.user.findUniqueOrThrow({ where: { id: booking.userId } });
        if (clock() >= getBookingStartUtc(booking, venue.timezone)) {
          throw new ConflictError('The booking session has already started', { code: 'BOOKING_ALREADY_STARTED' });
        }
        const released = await cancelSlots(tx, booking);
        let entryId = null;
        if (credit.greaterThan(0)) {
          const entry = await issueAdministrativeWalletCredit(tx, {
            user, amount: credit, bookingId: id, reason, venueId, actorId: principal.subject, requestKey,
          });
          entryId = entry.id;
        }
        await voidBookingNotifications(tx, id);
        const result = {
          booking_id: id, status: 'cancelled', released_slot_count: released,
          credit_issued: Number(credit), wallet_transaction_id: entryId, currency: booking.venue.currency,
        };
        await auditManagement(tx, {
          principal, venueId, userId: user.id, action: 'booking:cancelled', resourceId: id, requestId,
          metadata: { request_key: requestKey, reason, result },
        });
        return { ...result, replay: false };
      });
    },

    async releaseAdminBlock({ venueId, id, principal, requestId, clock }) {
      return withVenueCalendarLock({ db: db(), venueId }, async (tx, venue) => {
        const booking = await lockVenueBooking(tx, venueId, id);
        await lockManagedUsers(tx, principal.subject);
        await requireManagementPermission(tx, principal, venueId, Permissions.MANAGE_BOOKINGS, clock());
        if (!canReleaseBlock(booking, venue.timezone, clock())) {
          throw new ConflictError('Court block cannot be released in its current state or time window', { code: 'INVALID_BLOCK_STATE' });
        }
        const released = await cancelSlots(tx, booking);
        await auditManagement(tx, {
          principal, venueId, userId: booking.userId, action: 'booking:block_released', resourceId: id, requestId,
          metadata: { released_slot_count: released },
        });
        return { booking_id: id, booking_type: 'admin_block', status: 'cancelled', released_slot_count: released };
      });
    },

    findBookingForWaiver({ bookingId, userId }) {
      return db().booking.findFirst({ where: { id: bookingId, userId, bookingType: 'online' } });
    },

    async acceptWaiver({ userId, bookingId, acceptedAt, ipAddress }) {
      try {
        return await db().booking.update({
          where: {
            id: bookingId,
            userId,
            status: 'pending_payment',
            waiverAccepted: false,
            expiresAt: { gt: acceptedAt },
          },
          data: {
            waiverAccepted: true,
            waiverAcceptedAt: acceptedAt,
            waiverIpAddress: ipAddress,
          },
        });
      } catch (error) {
        if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
          const existing = await db().booking.findFirst({ where: { id: bookingId, userId, bookingType: 'online' } });
          if (existing?.waiverAccepted && ['pending_payment', 'confirmed'].includes(existing.status)) return existing;
          if (!existing) throw new NotFoundError('Booking not found');
          throw new ConflictError('Waiver cannot be accepted in this state', { code: 'INVALID_BOOKING_STATE' });
        }
        throw error;
      }
    },

    async reservePayment({ bookingId, userId, useWalletCredits, clock }) {
      return db().$transaction(async (tx) => {
        await lockBooking(tx, bookingId);
        let now = clock();
        let booking = await tx.booking.findFirst({
          where: { id: bookingId, userId, bookingType: 'online' },
          include: { venue: { select: { timezone: true, currency: true } } },
        });
        if (!booking) throw new NotFoundError('Booking not found');
        if (['confirmed', 'completed'].includes(booking.status)) return { booking, kind: 'already_confirmed' };
        if (booking.couponRejectionCode) return { booking, kind: 'coupon_rejected', code: booking.couponRejectionCode };
        if (booking.status === 'expired') return { booking, kind: 'expired' };
        if (booking.status !== 'pending_payment') {
          throw new ConflictError('Booking is not payable', { code: 'INVALID_BOOKING_STATE' });
        }
        if (!booking.expiresAt || booking.expiresAt <= now || getBookingEndUtc(booking, booking.venue.timezone) <= now) {
          await expireHold(tx, bookingId, now, true);
          return { booking, kind: 'expired' };
        }
        if (!booking.waiverAccepted) throw new AppError('Waiver acceptance is required', 422, { code: 'WAIVER_REQUIRED' });

        const existing = await tx.payment.findFirst({ where: { bookingId, gateway: 'razorpay' } });
        if (existing && existing.status !== 'failed') {
          return { booking, payment: existing, kind: 'gateway', existing: true };
        }

        const redemption = booking.couponId ? await heldRedemption(tx, booking, clock) : null;
        if (redemption) {
          now = redemption.now;
          if (booking.expiresAt <= now || getBookingEndUtc(booking, booking.venue.timezone) <= now) {
            await expireHold(tx, bookingId, now, true);
            return { booking, kind: 'expired' };
          }
          if (redemption.code) {
            await expireHold(tx, bookingId, now, true, redemption.code);
            return { booking, kind: 'coupon_rejected', code: redemption.code };
          }
        }

        const total = toPaise(booking.totalAmount);
        let credits = 0;
        if (useWalletCredits && total > 0) {
          if (!redemption) await lockWallet(tx, userId);
          const wallet = await tx.user.findUniqueOrThrow({ where: { id: userId }, select: { walletCredits: true } });
          credits = Math.min(total, toPaise(wallet.walletCredits));
          if (credits < total) credits = Math.max(0, Math.min(credits, total - 100));
        }

        const amount = total - credits;
        const currency = booking.venue.currency;
        if (amount > 0 && (currency !== 'INR' || amount < 100)) {
          throw new AppError('This checkout requires at least ₹1 for an INR payment', 422, { code: 'PAYMENT_MINIMUM' });
        }
        if (credits > 0) {
          const user = await tx.user.update({
            where: { id: userId }, data: { walletCredits: { decrement: credits / 100 } },
            select: { walletCredits: true },
          });
          await tx.walletTransaction.create({
            data: { userId, bookingId, type: 'credit_redeemed', amount: credits / 100,
              balanceAfter: user.walletCredits, reason: amount ? 'Booking payment reservation' : 'Booking payment' },
          });
          booking = await tx.booking.update({ where: { id: bookingId }, data: { creditsApplied: credits / 100 } });
        }
        if (amount === 0) {
          const payment = await tx.payment.create({
            data: { bookingId, gateway: 'wallet', amount: 0, currency, status: 'success', appliedAt: now },
          });
          return { booking: await confirmHeld(tx, booking, now, redemption), payment, kind: 'wallet_only' };
        }
        const orderReservation = { amount: amount / 100, currency, status: 'order_pending', nextAttemptAt: now };
        const payment = existing
          ? await tx.payment.update({ where: { id: existing.id }, data: orderReservation })
          : await tx.payment.create({
            data: { ...orderReservation, bookingId, gateway: 'razorpay', receipt: `booking-${bookingId.replaceAll('-', '')}` },
          });
        return { booking, payment, kind: 'gateway' };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    },

    async rejectPendingOrder({ id, bookingId, leaseUntil }) {
      await db().$transaction(async (tx) => {
        await lockBooking(tx, bookingId);
        const changed = await tx.payment.updateMany({
          where: { id, bookingId, leaseUntil, status: 'order_pending', razorpayOrderId: null },
          data: { status: 'failed', nextAttemptAt: null, leaseUntil: null },
        });
        if (!changed.count) return;
        const booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
        if (booking.status === 'pending_payment' && toMoney(booking.creditsApplied) > 0) {
          await tx.booking.update({ where: { id: bookingId }, data: { creditsApplied: 0 } });
          await restoreReservedCredits(tx, booking, 'Booking payment order rejected');
        }
      });
    },

    async applyRazorpayCapture({ paymentId, bookingId, capture, signature, clock }) {
      return db().$transaction(async (tx) => {
        await lockBooking(tx, bookingId);
        let now = clock();
        let booking = await tx.booking.findUnique({
          where: { id: bookingId }, include: { venue: { select: { timezone: true } } },
        });
        const payment = await tx.payment.findUnique({ where: { id: paymentId } });
        if (!booking || !payment || payment.bookingId !== bookingId || payment.gateway !== 'razorpay'
          || payment.razorpayOrderId !== capture.orderId || payment.currency !== capture.currency
          || toPaise(payment.amount) !== capture.amount) {
          throw new ConflictError('Payment does not match the booking order', { code: 'PAYMENT_MISMATCH' });
        }
        if (payment.razorpayPaymentId && payment.razorpayPaymentId !== capture.id) {
          throw new ConflictError('Order is already linked to a different capture', { code: 'PAYMENT_MISMATCH' });
        }
        if (payment.status === 'success') {
          const current = signature && !payment.razorpaySignature
            ? await tx.payment.update({ where: { id: paymentId }, data: { razorpaySignature: signature } }) : payment;
          return { booking, payment: current };
        }

        const holdIsLive = () => booking.expiresAt > now && getBookingEndUtc(booking, booking.venue.timezone) > now;
        const applicable = booking.status === 'pending_payment' && booking.waiverAccepted && holdIsLive()
          && capture.method === 'upi' && capture.refundedAmount === 0
          && toPaise(booking.creditsApplied) + capture.amount === toPaise(booking.totalAmount);
        const redemption = applicable && booking.couponId ? await heldRedemption(tx, booking, clock) : null;
        if (redemption) now = redemption.now;
        const live = applicable && (!redemption || holdIsLive());
        const couponRejection = live ? redemption?.code : undefined;
        const eligible = live && !couponRejection;
        const updated = await tx.payment.update({
          where: { id: paymentId },
          data: {
            status: 'success', razorpayPaymentId: capture.id, razorpaySignature: signature,
            capturedAt: now, appliedAt: eligible ? now : null, paymentMode: capture.method,
            nextAttemptAt: null, leaseUntil: null,
          },
        });
        if (eligible) return { booking: await confirmHeld(tx, booking, now, redemption), payment: updated };

        if (booking.status === 'pending_payment') {
          await expireHold(tx, bookingId, now, true, couponRejection ?? undefined);
          booking = await tx.booking.findUniqueOrThrow({ where: { id: bookingId } });
        }
        const refundable = capture.amount - capture.refundedAmount;
        if (refundable > 0) {
          const refundId = randomUUID();
          await tx.refund.create({
            data: {
              id: refundId, paymentId, razorpayPaymentId: capture.id,
              amount: refundable / 100, requestKey: `unallocated-${paymentId}`, receipt: `rf-${refundId}`,
              status: refundable >= 100 ? 'queued' : 'failed', nextAttemptAt: refundable >= 100 ? now : null,
              reason: 'Capture could not be applied to the booking',
            },
          });
        }
        return { booking, payment: updated };
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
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
          payments: { orderBy: { createdAt: 'desc' }, include: { refunds: { orderBy: { createdAt: 'desc' } } } },
        },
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
