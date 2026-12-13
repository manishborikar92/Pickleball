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
  waiver_accepted_at: booking.waiverAcceptedAt,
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
    merchant_order_id: payment.merchantOrderId,
    amount: Number(payment.amount || 0),
    status: payment.status,
    created_at: payment.createdAt,
  })),
});

const serializeAdminBooking = (booking) => ({
  id: booking.id,
  booking_type: booking.bookingType,
  status: booking.status,
  slot_date: toDateOnly(booking.slotDate),
  session_start_time: formatTime(booking.sessionStartTime),
  session_end_time: formatTime(booking.sessionEndTime),
  player_name: booking.bookingType === 'admin_block' ? null : booking.user?.name,
  notes: booking.notes,
  total_amount: Number(booking.totalAmount),
  courts: [...new Map(booking.slots.map(({ court }) => [court.id, court])).values()],
  slots: booking.slots.map((slot) => ({
    court_id: slot.courtId,
    start_time: formatTime(slot.slotStartTime),
    end_time: formatTime(slot.slotEndTime),
    status: slot.status,
  })),
  payment: booking.payments[0] || null,
});

export const createBookingsService = ({
  repository,
  availabilityService,
  selectionService,
  pricingService,
  paymentProvider = null,
  holdTtlSeconds = DEFAULT_HOLD_TTL_SECONDS,
  activeHoldLimit = DEFAULT_ACTIVE_HOLD_LIMIT,
  clock = () => new Date(),
} = {}) => {
  if (!repository) throw new Error('repository is required');
  if (!availabilityService) throw new Error('availabilityService is required');
  if (!selectionService) throw new Error('selectionService is required');
  if (!pricingService) throw new Error('pricingService is required');

  const buildValidatedQuote = async ({ input, kind = 'customer', tx, now = clock() }) => {
    const context = await repository.getHoldContext({
      venueId: input.venue_id,
      couponCode: input.coupon_code,
      tx,
      now,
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

    const quote = pricingService.buildQuote({
      courts: kind === 'admin_block' ? selection.courts.map(({ id, name }) => ({ id, name })) : selection.courts,
      slotDate: input.slot_date,
      slotStartTimes: selection.slotStartTimes,
      slotDurationMins: selection.slotDurationMins,
      pricingRules: kind === 'admin_block' ? [] : context.pricingRules || [],
      coupon: context.coupon,
    });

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

  const replayAdminRequest = (existing, fingerprint) => {
    if (existing.requestFingerprint !== fingerprint) {
      throw new ConflictError('This submission key was used for a different booking', { code: 'IDEMPOTENCY_KEY_REUSED' });
    }
    return { id: existing.id, replay: true };
  };

  return {
    async pricePreview({ input }) {
      const { quote } = await buildValidatedQuote({ input });
      return quote;
    },

    async createHold({ userId, input }) {
      const now = clock();
      const activeHoldCount = await repository.countActivePendingHolds({
        userId,
        now,
      });

      if (activeHoldCount >= activeHoldLimit) {
        throw new TooManyRequestsError('Active booking hold limit exceeded', { code: 'HOLD_LIMIT_EXCEEDED' });
      }

      let slotUnits;
      try {
        const { booking, quote } = await repository.withReservation(input.venue_id, async (tx) => {
          const lockedAt = clock();
          const { context, quote } = await buildValidatedQuote({ input, tx, now: lockedAt });
          const data = reservationData({ input, quote, type: 'online', status: 'pending_payment', userId });
          slotUnits = data.slotUnits;
          const booking = await repository.createHold({
            tx, slotUnits, now: lockedAt,
            booking: {
              ...data.booking, couponId: context.coupon?.id || null,
              expiresAt: new Date(lockedAt.getTime() + holdTtlSeconds * 1000),
            },
          });
          return { booking, quote };
        });

        return {
          booking_id: booking.id,
          status: booking.status,
          expires_at: booking.expiresAt,
          court_count: quote.court_count,
          slot_unit_count: quote.slot_unit_count,
          session_start_time: quote.session_start_time,
          session_end_time: quote.session_end_time,
          session_duration_mins: quote.session_duration_mins,
          price_quote: quoteToResponse(quote),
        };
      } catch (error) {
        if (slotUnits && isSlotConflict(error)) throw await selectionConflict({ input, slotUnits, now: clock() });
        throw error;
      }
    },

    getAdminAvailability({ venueId, date, kind }) {
      return availabilityService.getAvailability({ venueId, date, kind });
    },

    async listAdminBookings({ venueId, query }) {
      const { rows, pagination } = await repository.listAdminBookings({ venueId, query });
      return { rows: rows.map(serializeAdminBooking), pagination };
    },

    async previewWalkIn({ venueId, input }) {
      const { quote, context } = await buildValidatedQuote({ input: { ...input, venue_id: venueId }, kind: 'walk_in' });
      return { ...quote, currency: context.venue.currency };
    },

    async createAdminBooking({ venueId, actorId, requestKey, requestId, kind, input }) {
      const player = kind === 'walk_in' ? { phone: normalizeIndianPhone(input.player_phone), name: input.player_name } : null;
      if (player && !player.phone) throw new BadRequestError('Enter a valid Indian mobile number', { code: 'INVALID_PHONE' });
      const normalized = {
        kind,
        venue_id: venueId,
        court_ids: [...input.court_ids].sort(),
        slot_date: input.slot_date,
        slot_start_times: [...input.slot_start_times].sort(),
        notes: input.notes ?? input.reason ?? null,
        player,
        cash: player ? input.amount_paid : null,
      };
      const fingerprint = createHash('sha256').update(JSON.stringify(normalized)).digest('hex');
      const identity = { venueId, actorId, requestKey };
      let slotUnits;
      let result;
      try {
        result = await repository.withReservation(venueId, async (tx) => {
          const existing = await repository.findAdminRequest({ tx, ...identity });
          if (existing) return replayAdminRequest(existing, fingerprint);
          const now = clock();
          const { context, quote } = await buildValidatedQuote({ input: normalized, kind, tx, now });
          if (player && Math.round(input.amount_paid * 100) !== Math.round(quote.price_breakdown.total * 100)) {
            throw new ConflictError('Cash received must match the current quote', {
              code: 'CASH_QUOTE_CHANGED', expected_amount: quote.price_breakdown.total, currency: context.venue.currency,
            });
          }
          const data = reservationData({ input: normalized, quote, type: kind, status: kind, userId: actorId });
          slotUnits = data.slotUnits;
          const booking = await repository.createAdminReservation({
            tx, slotUnits, player, currency: context.venue.currency, now,
            booking: {
              ...data.booking, createdBy: actorId, requestKey,
              requestFingerprint: fingerprint, notes: normalized.notes,
            },
          });
          return { id: booking.id, replay: false };
        });
      } catch (error) {
        if (error?.statusCode !== 409 && !isSlotConflict(error)) throw error;
        const existing = await repository.findAdminRequest(identity);
        if (existing) {
          result = replayAdminRequest(existing, fingerprint);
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
      const booking = serializeAdminBooking(await repository.getAdminBooking(venueId, result.id));
      return { booking, replay: result.replay };
    },

    async acceptWaiver({ userId, bookingId, requestContext = {} }) {
      const now = clock();
      const booking = await repository.getBookingForPayment({ bookingId, userId });
      if (!booking) {
        throw new NotFoundError('Booking not found');
      }

      if (booking.status === 'confirmed') {
        throw new ConflictError('Waiver already accepted for confirmed booking', { code: 'INVALID_BOOKING_STATE' });
      }

      if (booking.status !== 'pending_payment') {
        throw new ConflictError('Waiver cannot be accepted in this state', { code: 'INVALID_BOOKING_STATE' });
      }

      if (booking.expiresAt && booking.expiresAt <= now) {
        await repository.expireBooking({ bookingId, now });
        throw new AppError('Booking hold has expired', 410, { code: 'BOOKING_EXPIRED' });
      }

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

    async initiatePayment({ userId, bookingId, input = {} }) {
      const now = clock();
      const booking = await repository.getBookingForPayment({ bookingId, userId });
      if (!booking) {
        throw new NotFoundError('Booking not found');
      }

      if (booking.status === 'confirmed') {
        return {
          type: 'already_confirmed',
          booking_id: booking.id,
          booking_status: 'confirmed',
        };
      }

      if (booking.status !== 'pending_payment') {
        throw new ConflictError('Booking is not payable', { code: 'INVALID_BOOKING_STATE' });
      }

      if (booking.expiresAt && booking.expiresAt <= now) {
        await repository.expireBooking({ bookingId, now });
        throw new AppError('Booking hold has expired', 410, { code: 'BOOKING_EXPIRED' });
      }

      if (!booking.waiverAccepted) {
        throw new AppError('Waiver acceptance is required before payment', 422, { code: 'WAIVER_REQUIRED' });
      }

      const existingPayment = await repository.findReusableInitiatedPayment?.({ bookingId });
      if (existingPayment) {
        return {
          type: existingPayment.gateway,
          booking_id: booking.id,
          merchant_order_id: existingPayment.merchantOrderId,
          redirect_url: existingPayment.rawWebhookPayload?.redirect_url || null,
          credits_applied: Number(booking.creditsApplied || 0),
          phonepe_amount: Number(existingPayment.amount || 0),
          total_amount: Number(booking.totalAmount || 0),
          expires_at: booking.expiresAt,
          payment_id: existingPayment.id,
        };
      }

      const totalAmount = Number(booking.totalAmount || 0);
      const walletBalance = Number(booking.user?.walletCredits || 0);
      const creditsApplied = input.use_wallet_credits ? Math.min(walletBalance, totalAmount) : 0;
      const providerAmount = Math.max(0, totalAmount - creditsApplied);

      if (providerAmount === 0) {
        const confirmation = await repository.confirmWalletOnlyPayment({
          bookingId,
          userId,
          creditsApplied,
          now,
        });

        return {
          type: 'wallet_only',
          booking_id: confirmation.booking.id,
          credits_applied: creditsApplied,
          total_amount: totalAmount,
          phonepe_amount: 0,
          booking_status: confirmation.booking.status,
        };
      }

      if (!paymentProvider) {
        throw new AppError('Payment provider is not configured', 503, { code: 'PAYMENT_PROVIDER_UNAVAILABLE' });
      }

      const providerOrder = await paymentProvider.createPaymentOrder({
        booking,
        amount: providerAmount,
        currency: 'INR',
      });

      try {
        const initiated = await repository.initiateProviderPayment({
          bookingId,
          userId,
          providerOrder,
          creditsApplied,
          providerAmount,
          now,
        });

        return {
          type: providerOrder.gateway,
          booking_id: booking.id,
          merchant_order_id: providerOrder.merchant_order_id,
          redirect_url: providerOrder.redirect_url,
          credits_applied: creditsApplied,
          phonepe_amount: providerAmount,
          total_amount: totalAmount,
          expires_at: booking.expiresAt,
          payment_id: initiated.payment.id,
        };
      } catch (error) {
        if (error.code === 'P2002') {
          const concurrentPayment = await repository.findReusableInitiatedPayment?.({ bookingId });
          if (concurrentPayment) {
            return {
              type: concurrentPayment.gateway,
              booking_id: booking.id,
              merchant_order_id: concurrentPayment.merchantOrderId,
              redirect_url: concurrentPayment.rawWebhookPayload?.redirect_url || providerOrder.redirect_url,
              credits_applied: Number(booking.creditsApplied || 0),
              phonepe_amount: Number(concurrentPayment.amount || 0),
              total_amount: Number(booking.totalAmount || 0),
              expires_at: booking.expiresAt,
              payment_id: concurrentPayment.id,
            };
          }
        }
        throw error;
      }
    },

    async handleProviderPaymentEvent({
      merchantOrderId,
      state,
      payload = {},
    }) {
      const payment = await repository.getPaymentWithBooking({ merchantOrderId });
      if (!payment) {
        throw new NotFoundError('Payment not found');
      }

      const booking = payment.booking;
      if (payment.status !== 'initiated') {
        return {
          merchant_order_id: merchantOrderId,
          booking_id: booking.id,
          booking_status: booking.status,
          payment_status: payment.status,
          idempotent: true,
        };
      }

      if (state === 'COMPLETED') {
        const timezone = booking.venue.timezone;
        const endUtc = getBookingEndUtc(booking, timezone);
        const isSessionEnded = clock() >= endUtc;

        const isLatePayment = booking.status === 'expired' || 
                              (booking.expiresAt && booking.expiresAt <= clock()) ||
                              isSessionEnded;

        const result = await repository.confirmProviderPayment({
          paymentId: payment.id,
          bookingId: booking.id,
          payload,
          now: clock(),
          forceExpire: isSessionEnded,
        });

        if (result.transitioned !== false && (isLatePayment || result.booking.status === 'expired') && this.onLatePayment) {
          this.onLatePayment({
            paymentId: payment.id,
            bookingId: booking.id,
            merchantOrderId,
            amount: Number(payment.amount),
          }).catch((err) => {
            console.error('Reconciliation failed for late payment', { paymentId: payment.id, err });
          });
        }

        return {
          merchant_order_id: merchantOrderId,
          booking_id: result.booking.id,
          booking_status: result.booking.status,
          payment_status: result.payment.status,
          idempotent: false,
        };
      }

      if (state === 'FAILED') {
        if (payment.status === 'failed') {
          return {
            merchant_order_id: merchantOrderId,
            booking_id: booking.id,
            booking_status: booking.status,
            payment_status: 'failed',
            idempotent: true,
          };
        }

        const result = await repository.failProviderPayment({
          paymentId: payment.id,
          bookingId: booking.id,
          rollbackCredits: Number(booking.creditsApplied || 0) > 0,
          payload,
          now: clock(),
        });

        return {
          merchant_order_id: merchantOrderId,
          booking_id: result.booking.id,
          booking_status: result.booking.status,
          payment_status: result.payment.status,
          idempotent: false,
        };
      }

      return {
        merchant_order_id: merchantOrderId,
        booking_id: booking.id,
        booking_status: booking.status,
        payment_status: payment.status,
        idempotent: false,
      };
    },

    onLatePayment: null,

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

    async getBookingIdByOrderId(merchantOrderId) {
      const payment = await repository.getPaymentWithBooking({ merchantOrderId });
      return payment?.booking?.id || null;
    },

    async getBookingForReconciliation({ bookingId }) {
      return repository.getBookingForReconciliation({ bookingId });
    },

    async confirmBooking({ bookingId }) {
      return repository.confirmBooking({ bookingId });
    },

    async restoreWalletCredits({ bookingId }) {
      return repository.restoreWalletCredits({ bookingId });
    },
  };
};

