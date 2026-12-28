import { auditConfiguration, auditManagement, requireManagementPermission } from '../../shared/admin-management.js';
import { Permissions } from '../../shared/auth-constants.js';
import { createHash } from 'node:crypto';
import {
  AppError,
  BadRequestError,
  ConflictError,
  NotFoundError,
  TooManyRequestsError,
} from '../../utils/api-error.js';
import { formatTime, minutesToTimeDate, timeToMinutes, toDateOnly, toDateValue, getBookingEndUtc } from './booking-time.js';
import { DEFAULT_SWEEP_LIMIT } from './bookings.constants.js';
import { normalizeIndianPhone } from '../auth/auth.utils.js';
import logger from '../../utils/logger.js';
import { toPaise } from '../payments/razorpay.js';
import { couponError } from '../venues/coupons.js';
import { bookingActions } from './admin-booking-state.js';
import { buildAdminOverview } from './admin-overview.service.js';

const DEFAULT_HOLD_TTL_SECONDS = 10 * 60; // 10 minutes
const DEFAULT_ACTIVE_HOLD_LIMIT = 2;

const isUniqueConflict = (error) => error?.code === 'P2002';
const isSlotConflict = (error) => isUniqueConflict(error)
  || error?.code === '23P01'
  || error?.meta?.driverAdapterError?.cause?.originalCode === '23P01'
  || (error?.code === 'P2004' && JSON.stringify(error.meta || {}).includes('booking_slots_no_overlap'));

const timeValue = (value) => minutesToTimeDate(timeToMinutes(value));

const reservationData = ({ input, quote, type, status, userId }) => ({
  booking: {
    venueId: input.venue_id,
    userId,
    slotDate: toDateValue(input.slot_date),
    sessionStartTime: timeValue(quote.session_start_time),
    sessionEndTime: timeValue(quote.session_end_time),
    sessionDurationMins: quote.session_duration_mins,
    courtCount: quote.court_count,
    slotUnitCount: quote.slot_unit_count,
    status,
    bookingType: type,
    baseAmount: quote.price_breakdown.subtotal,
    discountAmount: quote.price_breakdown.coupon_discount,
    taxAmount: quote.price_breakdown.tax,
    totalAmount: quote.price_breakdown.total,
  },
  slotUnits: quote.price_breakdown.units.map((unit) => ({
    courtId: unit.court_id,
    slotDate: toDateValue(input.slot_date),
    slotStartTime: timeValue(unit.slot_start_time),
    slotEndTime: timeValue(unit.slot_end_time),
    status,
    unitPrice: unit.unit_price,
  })),
});

const quoteToResponse = (quote) => ({
  units: quote.price_breakdown.units,
  subtotal: quote.price_breakdown.subtotal,
  coupon_discount: quote.price_breakdown.coupon_discount,
  tax: quote.price_breakdown.tax,
  total: quote.price_breakdown.total,
});

const serializeBooking = (booking) => ({
  id: booking.id,
  user_id: booking.userId,
  status: booking.status,
  court_names: [...new Set((booking.slots || []).map((s) => s.court?.name).filter(Boolean))].sort(),
  venue: booking.venue ? {
    id: booking.venue.id,
    name: booking.venue.name,
    slug: booking.venue.slug,
    address: booking.venue.address,
    city: booking.venue.city,
    timezone: booking.venue.timezone,
    currency: booking.venue.currency,
    phone: booking.venue.phone,
    secondary_phone: booking.venue.secondaryPhone,
    email: booking.venue.email,
  } : null,
  slot_date: toDateOnly(booking.slotDate),
  session_start_time: formatTime(booking.sessionStartTime),
  session_end_time: formatTime(booking.sessionEndTime),
  session_duration_mins: booking.sessionDurationMins,
  court_count: booking.courtCount,
  slot_unit_count: booking.slotUnitCount,
  total_amount: Number(booking.totalAmount || 0),
  tax_amount: Number(booking.taxAmount || 0),
  discount_amount: Number(booking.discountAmount || 0),
  credits_applied: Number(booking.creditsApplied || 0),
  expires_at: booking.expiresAt,
  waiver_accepted: booking.waiverAccepted,
  ...(booking.couponRejectionCode ? { coupon_rejection_code: booking.couponRejectionCode } : {}),
  waiver_accepted_at: booking.waiverAcceptedAt,
  access_pin: booking.status === 'confirmed' ? booking.accessPin : null,
  slots: (booking.slots || []).map((slot) => ({
    id: slot.id,
    court: slot.court ? {
      id: slot.court.id,
      name: slot.court.name,
    } : null,
    slot_date: toDateOnly(slot.slotDate),
    slot_start_time: formatTime(slot.slotStartTime),
    slot_end_time: formatTime(slot.slotEndTime),
    status: slot.status,
    unit_price: Number(slot.unitPrice || 0),
  })),
  payments: (booking.payments || []).map((payment) => ({
    id: payment.id,
    gateway: payment.gateway,
    last_attempt_failed: payment.status === 'initiated' && Boolean(payment.lastFailureAt),
    amount_refunded: (payment.refunds || []).filter((refund) => refund.status === 'processed').reduce((paise, refund) => paise + toPaise(refund.amount), 0) / 100,
    refunds: (payment.refunds || []).map((refund) => ({ status: refund.status, amount: Number(refund.amount) })),
    amount: Number(payment.amount || 0),
    status: payment.status,
    created_at: payment.createdAt,
  })),
});

const serializeAdminBooking = (booking, now) => {
  const cash = booking.payments.find(({ gateway }) => gateway === 'cash');
  const actions = bookingActions(booking, now, { calculateCredit: Boolean(booking.creditAuthorized) });
  return {
    id: booking.id,
    booking_type: booking.bookingType,
    status: booking.status,
    slot_date: toDateOnly(booking.slotDate),
    session_start_time: formatTime(booking.sessionStartTime),
    session_end_time: formatTime(booking.sessionEndTime),
    player_name: booking.bookingType === 'admin_block' ? null : booking.user?.name,
    notes: booking.notes,
    total_amount: Number(booking.totalAmount),
    courts: [...new Map(booking.slots.map(({ court }) => [court.id, { id: court.id, name: court.name }])).values()],
    slots: booking.slots.map((slot) => ({
      court_id: slot.courtId,
      start_time: formatTime(slot.slotStartTime),
      end_time: formatTime(slot.slotEndTime),
      status: slot.status,
    })),
    currency: booking.venue.currency,
    payment: cash ? { gateway: cash.gateway, amount: Number(cash.amount), currency: cash.currency, status: cash.status } : null,
    ...actions,
  };
};

export const createBookingsService = ({
  repository,
  availabilityService,
  selectionService,
  pricingService,
  holdTtlSeconds = DEFAULT_HOLD_TTL_SECONDS,
  activeHoldLimit = DEFAULT_ACTIVE_HOLD_LIMIT,
  clock = () => new Date(),
} = {}) => {
  if (!repository) throw new Error('repository is required');
  if (!availabilityService) throw new Error('availabilityService is required');
  if (!selectionService) throw new Error('selectionService is required');
  if (!pricingService) throw new Error('pricingService is required');

  const buildValidatedQuote = async ({ input, kind = 'customer', tx, userId, phone, now = clock() }) => {
    const context = await repository.getHoldContext({
      venueId: input.venue_id,
      couponCode: input.coupon_code,
      tx,
    });

    const availability = await availabilityService.getAvailability({
      venueId: input.venue_id,
      date: input.slot_date,
      kind,
      tx,
      now,
      baseContext: context,
    });

    const selection = selectionService.validateSelection({
      venue: context.venue,
      courts: context.courts,
      availability,
      input,
      kind,
      now,
    });

    const couponCheck = input.coupon_code && await repository.checkQuotedCoupon({
      tx, coupon: context.coupon, venueId: input.venue_id, userId, phone, now,
    });
    const quote = pricingService.buildQuote({
      courts: kind === 'admin_block' ? selection.courts.map(({ id, name }) => ({ id, name, basePrice: { amount: 0 } })) : selection.courts,
      slotDate: input.slot_date,
      slotStartTimes: selection.slotStartTimes,
      slotDurationMins: selection.slotDurationMins,
      pricingRules: kind === 'admin_block' ? [] : context.pricingRules || [],
      coupon: context.coupon,
    });
    if (couponCheck && quote.price_breakdown.coupon_discount <= 0) throw couponError();
    if (couponCheck) quote.coupon_check_pending = !couponCheck.phoneChecked;

    return {
      context,
      availability,
      selection,
      quote,
    };
  };

  const selectionConflict = async ({ input, slotUnits, now }) => new ConflictError(
    'Some of the selected slots were just taken.',
    {
      code: 'SLOTS_UNAVAILABLE',
      unavailable: await repository.findUnavailableUnits({ slotDate: input.slot_date, slotUnits, now }),
    },
  );

  const replayBookingRequest = (existing, fingerprint) => {
    if (existing.requestFingerprint !== fingerprint) {
      throw new ConflictError('This submission key was used for a different booking', { code: 'IDEMPOTENCY_KEY_REUSED' });
    }
    return { id: existing.id, replay: true };
  };

  return {
    async pricePreview({ input, userId }) {
      const { quote } = await buildValidatedQuote({ input, userId });
      return quote;
    },

    async createHold({ userId, input, requestKey }) {
      const fingerprint = requestKey && createHash('sha256').update(JSON.stringify({
        venueId: input.venue_id, date: input.slot_date, coupon: input.coupon_code,
        courts: [...input.court_ids].sort(), starts: [...input.slot_start_times].sort(),
      })).digest('hex');
      let slotUnits;
      try {
        return await repository.withReservation(input.venue_id, async (tx) => {
          await repository.lockCustomerHoldRequests(tx, userId);
          const now = clock();
          if (requestKey) {
            const existing = await repository.findCustomerHold({ tx, userId, requestKey });
            if (existing) {
              replayBookingRequest(existing, fingerprint);
              return {
                booking_id: existing.id, status: existing.status, expires_at: existing.expiresAt, replay: true,
                court_count: existing.courtCount, slot_unit_count: existing.slotUnitCount,
                session_start_time: formatTime(existing.sessionStartTime),
                session_end_time: formatTime(existing.sessionEndTime),
                price_quote: {
                  units: existing.slots.map((slot) => ({
                    court_id: slot.courtId, court_name: slot.court.name,
                    slot_start_time: formatTime(slot.slotStartTime), slot_end_time: formatTime(slot.slotEndTime),
                    unit_price: Number(slot.unitPrice),
                  })),
                  subtotal: Number(existing.baseAmount), coupon_discount: Number(existing.discountAmount),
                  tax: Number(existing.taxAmount), total: Number(existing.totalAmount),
                },
              };
            }
          }
          const activeHoldCount = await repository.countActivePendingHolds({ userId, now, tx });
          if (activeHoldCount >= activeHoldLimit) {
            throw new TooManyRequestsError('Active booking hold limit exceeded', { code: 'HOLD_LIMIT_EXCEEDED' });
          }
          const { context, quote } = await buildValidatedQuote({ input, tx, userId, now });
          const data = reservationData({ input, quote, type: 'online', status: 'pending_payment', userId });
          slotUnits = data.slotUnits;
          const booking = await repository.createHold({
            tx, slotUnits, now,
            booking: {
              ...data.booking, couponId: context.coupon?.id || null,
              expiresAt: new Date(now.getTime() + holdTtlSeconds * 1000),
              requestKey, requestFingerprint: fingerprint,
            },
          });
          return {
            booking_id: booking.id, status: booking.status, expires_at: booking.expiresAt,
            court_count: quote.court_count, slot_unit_count: quote.slot_unit_count,
            session_start_time: quote.session_start_time, session_end_time: quote.session_end_time,
            price_quote: quoteToResponse(quote),
          };
        });
      } catch (error) {
        if (slotUnits && isSlotConflict(error)) throw await selectionConflict({ input, slotUnits, now: clock() });
        throw error;
      }
    },

    getAdminAvailability({ venueId, date, kind }) {
      return availabilityService.getAvailability({ venueId, date, kind });
    },

    async listAdminBookings({ venueId, query, principal }) {
      const now = clock();
      const { rows, pagination } = await repository.listAdminBookings({ venueId, query, principal, now });
      return { rows: rows.map((booking) => serializeAdminBooking(booking, now)), pagination };
    },

    async getAdminOverview({ venueId }) {
      const now = clock();
      const data = await repository.getAdminOverview({ venueId, now });
      return buildAdminOverview({ ...data, now, serializeBooking: (booking) => serializeAdminBooking(booking, now) });
    },

    async cancelAdminBooking(context) {
      const result = await repository.cancelAdminBooking({ ...context, clock });
      if (!result.replay) logger.info('Admin booking cancelled', {
        venueId: context.venueId, bookingId: context.id, actorId: context.principal.subject, requestId: context.requestId,
      });
      return result;
    },

    async releaseAdminBlock(context) {
      const result = await repository.releaseAdminBlock({ ...context, clock });
      logger.info('Admin block released', { venueId: context.venueId, bookingId: context.id, actorId: context.principal.subject, requestId: context.requestId });
      return result;
    },

    async previewWalkIn({ venueId, input }) {
      const phone = input.player_phone && normalizeIndianPhone(input.player_phone);
      if (input.player_phone && !phone) throw new BadRequestError('Enter a valid Indian mobile number', { code: 'INVALID_PHONE' });
      const { quote, context } = await buildValidatedQuote({ input: { ...input, venue_id: venueId }, kind: 'walk_in', phone });
      return { ...quote, currency: context.venue.currency };
    },

    async createAdminBooking({ venueId, principal, actorId, requestKey, requestId, kind, input }) {
      const player = kind === 'walk_in' ? { phone: normalizeIndianPhone(input.player_phone), name: input.player_name } : null;
      if (player && !player.phone) throw new BadRequestError('Enter a valid Indian mobile number', { code: 'INVALID_PHONE' });
      const normalized = {
        kind,
        venue_id: venueId,
        court_ids: [...input.court_ids].sort(),
        slot_date: input.slot_date,
        slot_start_times: [...input.slot_start_times].sort(),
        notes: input.notes ?? input.reason ?? null,
        ...(player && input.coupon_code ? { coupon_code: input.coupon_code } : {}),
        player,
        cash: player ? input.amount_paid : null,
      };
      const fingerprint = createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
      const identity = { venueId, actorId, requestKey };
      let slotUnits;
      let result;
      try {
        result = await repository.withReservation(venueId, async (tx) => {
          await requireManagementPermission(tx, principal, venueId,
            kind === 'walk_in' ? Permissions.WALK_IN_ENTRY : Permissions.MANAGE_BOOKINGS, clock());
          const existing = await repository.findAdminRequest({ tx, ...identity });
          if (existing) return replayBookingRequest(existing, fingerprint);
          const now = clock();
          const { context, quote } = await buildValidatedQuote({ input: normalized, kind, phone: player?.phone, tx, now });
          if (player && Math.round(input.amount_paid * 100) !== Math.round(quote.price_breakdown.total * 100)) {
            throw new ConflictError('Cash received must match the current quote', {
              code: 'CASH_QUOTE_CHANGED', expected_amount: quote.price_breakdown.total, currency: context.venue.currency,
            });
          }
          const data = reservationData({ input: normalized, quote, type: kind, status: kind, userId: actorId });
          slotUnits = data.slotUnits;
          const booking = await repository.createAdminReservation({
            tx, slotUnits, player, currency: context.venue.currency, now, clock,
            booking: {
              ...data.booking, createdBy: actorId, requestKey,
              ...(context.coupon ? { couponId: context.coupon.id } : {}),
              requestFingerprint: fingerprint, notes: normalized.notes,
            },
          });
          if (kind === 'admin_block') {
            await auditConfiguration(tx, { principal, venueId, requestId }, 'booking:block_created', booking.id);
          } else {
            await auditManagement(tx, {
              principal, venueId, requestId, userId: booking.userId, action: 'booking:walk_in_created', resourceId: booking.id,
            });
          }
          return { id: booking.id, replay: false };
        });
      } catch (error) {
        if (error?.statusCode !== 409 && !isSlotConflict(error)) throw error;
        const existing = await repository.findAdminRequest(identity);
        if (existing) {
          result = replayBookingRequest(existing, fingerprint);
        } else {
          if (slotUnits && isSlotConflict(error)) throw await selectionConflict({ input, slotUnits, now: clock() });
          throw error;
        }
      }
      if (!result.replay) {
        logger.info('Admin booking recorded', {
          operation: kind, venueId, actorId, requestId, bookingId: result.id, slots: slotUnits.length,
        });
      }
      const booking = serializeAdminBooking(await repository.getAdminBooking(venueId, result.id), clock());
      return { booking, replay: result.replay };
    },

    async acceptWaiver({ userId, bookingId, requestContext = {} }) {
      const now = clock();
      const booking = await repository.findBookingForWaiver({ bookingId, userId });
      if (!booking) {
        throw new NotFoundError('Booking not found');
      }

      if (booking.couponRejectionCode) throw couponError(booking.couponRejectionCode);
      if (booking.status === 'confirmed' && booking.waiverAccepted) {
        return { waiver_accepted: true, waiver_accepted_at: booking.waiverAcceptedAt };
      }
      if (booking.status === 'confirmed') {
        throw new ConflictError('Waiver already accepted for confirmed booking', { code: 'INVALID_BOOKING_STATE' });
      }

      if (booking.status === 'expired') throw new AppError('Booking hold has expired', 410, { code: 'BOOKING_EXPIRED' });
      if (booking.status !== 'pending_payment') {
        throw new ConflictError('Waiver cannot be accepted in this state', { code: 'INVALID_BOOKING_STATE' });
      }

      if (booking.expiresAt && booking.expiresAt <= now) {
        await repository.expireBooking({ bookingId, now });
        throw new AppError('Booking hold has expired', 410, { code: 'BOOKING_EXPIRED' });
      }
      if (booking.waiverAccepted) return { waiver_accepted: true, waiver_accepted_at: booking.waiverAcceptedAt };

      const result = await repository.acceptWaiver({
        userId,
        bookingId,
        acceptedAt: now,
        ipAddress: requestContext.ipAddress || null,
      });

      return {
        waiver_accepted: true,
        waiver_accepted_at: result.waiverAcceptedAt,
      };
    },

    async expirePendingHolds({ limit = DEFAULT_SWEEP_LIMIT } = {}) {
      const now = clock();
      return repository.expirePendingHolds({ now, limit });
    },

    async sweepCompletedBookings({ limit = DEFAULT_SWEEP_LIMIT } = {}) {
      const now = clock();
      const candidates = await repository.findPastConfirmedBookings({ now, limit });

      const completedIds = [];
      for (const booking of candidates) {
        const timezone = booking.venue.timezone;
        const endUtc = getBookingEndUtc(booking, timezone);

        if (now >= endUtc) {
          completedIds.push(booking.id);
        }
      }

      if (completedIds.length > 0) {
        const result = await repository.transitionToCompleted(completedIds);
        return {
          swept_count: completedIds.length,
          updated_count: result.count,
        };
      }

      return {
        swept_count: 0,
        updated_count: 0,
      };
    },

    async getBooking({ userId, bookingId }) {
      const booking = await repository.getBooking({ userId, bookingId });
      if (!booking) {
        throw new NotFoundError('Booking not found');
      }

      return serializeBooking(booking);
    },

  };
};
