import { AppError, ConflictError, NotFoundError, PermissionDeniedError } from '../../utils/api-error.js';
import { Permissions } from '../../shared/auth-constants.js';
import logger from '../../utils/logger.js';
import { RazorpayError, toPaise, verifyCheckoutSignature } from './razorpay.js';
import { couponError } from '../venues/coupons.js';

const minute = 60000;
const retryWindow = 6 * 24 * 60 * minute;
const batchSize = 12;
const later = (now, milliseconds) => new Date(now.getTime() + milliseconds);
const attemptDelay = (attempts) => Math.min(30 * minute, 5000 * 2 ** Math.min(attempts, 9));
const mismatch = () => new ConflictError('Razorpay data does not match the booking payment', { code: 'PAYMENT_MISMATCH' });
const orderPattern = /^order_[A-Za-z0-9]{1,58}$/;
const paymentPattern = /^pay_[A-Za-z0-9]{1,60}$/;
const refundPattern = /^rfnd_[A-Za-z0-9]{1,59}$/;
const receiptPattern = /^booking-[a-f0-9]{32}$/;

const validAmount = (amount) => Number.isSafeInteger(amount) && amount > 0;
const asCapture = (providerPayment) => ({
  id: providerPayment.id,
  orderId: providerPayment.order_id,
  amount: providerPayment.amount,
  currency: providerPayment.currency,
  method: providerPayment.method,
  refundedAmount: providerPayment.amount_refunded ?? 0,
});

function validatePayment(providerPayment, local) {
  if (!providerPayment || !paymentPattern.test(providerPayment.id) || providerPayment.order_id !== local.razorpayOrderId
    || !validAmount(providerPayment.amount) || providerPayment.amount !== toPaise(local.amount)
    || providerPayment.currency !== local.currency) throw mismatch();
  return providerPayment;
}

function validateOrder(order, payment) {
  if (!order || !orderPattern.test(order.id) || order.receipt !== payment.receipt
    || order.amount !== toPaise(payment.amount) || order.currency !== payment.currency) throw mismatch();
  return order;
}

const isCaptured = (payment) => payment.captured === true && ['captured', 'refunded'].includes(payment.status);
const isSettling = (payment) => ['authorized', 'created'].includes(payment.status);

function refundView(refund) {
  return {
    refund_id: refund.id, payment_id: refund.paymentId, status: refund.status,
    amount_minor: toPaise(refund.amount), razorpay_refund_id: refund.razorpayRefundId,
  };
}

function statusView(payment, booking = payment.booking) {
  const refunds = payment.refunds || [];
  return {
    payment_id: payment.id, booking_id: booking.id, booking_status: booking.status,
    payment_status: payment.status, last_attempt_failed: payment.status === 'initiated' && Boolean(payment.lastFailureAt),
    amount_minor: toPaise(payment.amount), currency: payment.currency,
    ...(booking.couponRejectionCode ? { coupon_rejection_code: booking.couponRejectionCode } : {}),
    refunds: refunds.map((refund) => ({ status: refund.status, amount_minor: toPaise(refund.amount) })),
  };
}

function ownPayment(payment) {
  if (!payment) throw new NotFoundError('Payment not found');
  return payment;
}

function logIssue(operation, id, error) {
  logger.warn('Payment operation requires reconciliation', {
    operation, id, code: error.details?.code || error.name, status: error.status || error.statusCode,
  });
}

export const createPaymentsService = ({
  repository, bookingRepository, razorpay, checkoutSecret, authorizationService, clock = () => new Date(),
}) => {
  let activeWorker;

  async function applyObservedPayment(local, observed, signature) {
    validatePayment(observed, local);
    if (isCaptured(observed)) {
      const capture = asCapture(observed);
      if (!Number.isSafeInteger(capture.refundedAmount) || capture.refundedAmount < 0
        || capture.refundedAmount > capture.amount || !/^[a-z_]{1,30}$/.test(capture.method)) throw mismatch();
      return bookingRepository.applyRazorpayCapture({ paymentId: local.id, bookingId: local.bookingId, capture, signature, clock });
    }
    if (observed.status === 'failed' && local.status === 'initiated' && !local.lastFailureAt) {
      await repository.recordFailedAttempt(local.id, clock());
    }
    return null;
  }

  async function checkOrderAttempts(local) {
    const collection = await razorpay.fetchOrderPayments(local.razorpayOrderId);
    if (!Array.isArray(collection?.items)) throw mismatch();
    const attempts = collection.items.map((item) => validatePayment(item, local));
    const captured = attempts.find(isCaptured);
    if (captured) return { resolved: await applyObservedPayment(local, captured) };
    const settling = attempts.some(isSettling);
    if (!settling && !local.lastFailureAt && attempts.some((attempt) => attempt.status === 'failed')) {
      await repository.recordFailedAttempt(local.id, clock());
    }
    return { settling };
  }

  async function recoverOrder(local) {
    const find = async () => {
      const collection = await razorpay.findOrders(local.receipt);
      if (!Array.isArray(collection?.items)) throw mismatch();
      const matching = collection.items.filter((item) => item.receipt === local.receipt);
      if (matching.length > 1) throw mismatch();
      return matching[0];
    };

    let order = await find();
    if (!order && local.booking.status === 'pending_payment' && local.booking.expiresAt > clock()) {
      try {
        order = await razorpay.createOrder({ receipt: local.receipt, amount: toPaise(local.amount), currency: local.currency });
      } catch (error) {
        if (!(error instanceof RazorpayError)) throw error;
        order = await find();
        if (!order) throw error;
      }
    }
    if (!order) return;
    validateOrder(order, local);
    await repository.attachOrder(local.id, order, clock());
  }

  async function processPayment(id) {
    const now = clock();
    const leaseUntil = await repository.claimPayment(id, now);
    if (!leaseUntil) return;
    const local = await repository.getPayment(id);
    const withinWindow = now.getTime() - local.createdAt.getTime() < retryWindow;
    const nextAttemptAt = withinWindow ? later(now, local.booking.expiresAt > now ? 15000 : 5 * minute) : null;
    try {
      if (local.status === 'order_pending') await recoverOrder(local);
      else await checkOrderAttempts(local);
    } catch (error) {
      logIssue('reconcile_payment', id, error);
      if (local.status === 'order_pending' && error instanceof RazorpayError && !error.retryable && !error.duplicate
        && error.operation === 'create_order') {
        await bookingRepository.rejectPendingOrder({ id, bookingId: local.bookingId, leaseUntil });
        return;
      }
    }
    await repository.finishPayment({ id, leaseUntil, data: { nextAttemptAt } });
  }

  async function resolveOrder(orderId) {
    if (!orderPattern.test(orderId)) throw mismatch();
    const local = await repository.findByOrderId(orderId);
    if (local) return local;
    const order = await razorpay.fetchOrder(orderId);
    if (order?.id !== orderId) throw mismatch();
    if (!receiptPattern.test(order.receipt || '')) return null;
    const pending = await repository.findByReceipt(order.receipt);
    if (!pending) return null;
    validateOrder(order, pending);
    await repository.attachOrder(pending.id, order, clock());
    const attached = await repository.findByOrderId(orderId);
    if (attached?.id !== pending.id) throw mismatch();
    return attached;
  }

  function validateRefund(refund, paymentId, expected) {
    if (!refund || !refundPattern.test(refund.id) || refund.payment_id !== paymentId
      || !validAmount(refund.amount) || !['pending', 'processed', 'failed'].includes(refund.status)
      || (expected && (refund.receipt !== expected.receipt || refund.amount !== toPaise(expected.amount)
        || (expected.razorpayRefundId && expected.razorpayRefundId !== refund.id)))) throw mismatch();
    return { id: refund.id, paymentId, amount: refund.amount, currency: refund.currency,
      status: refund.status, receipt: refund.receipt };
  }

  async function findRefunds(refund) {
    const items = [];
    for (let skip = 0; skip < 1000; skip += 100) {
      const collection = await razorpay.fetchPaymentRefunds(refund.razorpayPaymentId, skip);
      if (!Array.isArray(collection?.items)) throw mismatch();
      items.push(...collection.items);
      if (collection.items.length < 100) return items;
    }
    throw new AppError('Refund history requires review', 503, { code: 'REFUND_HISTORY_INCOMPLETE' });
  }

  async function processRefund(id) {
    const now = clock();
    const leaseUntil = await repository.claimRefund(id, now);
    if (!leaseUntil) return;
    const refund = await repository.getRefund(id);
    const payment = await repository.getPayment(refund.paymentId);
    try {
      let observed;
      if (refund.razorpayRefundId) {
        observed = await razorpay.fetchRefund(refund.razorpayPaymentId, refund.razorpayRefundId);
      } else {
        const refunds = await findRefunds(refund);
        const matched = refunds.filter((entry) => entry.receipt === refund.receipt);
        if (matched.length > 1) throw mismatch();
        observed = matched[0];
        if (!observed) {
          const providerPayment = validatePayment(await razorpay.fetchPayment(refund.razorpayPaymentId), payment);
          const reserved = refunds.filter((entry) => ['pending', 'processed'].includes(entry.status))
            .reduce((total, entry) => total + entry.amount, 0);
          const remaining = providerPayment.amount - Math.max(providerPayment.amount_refunded || 0, reserved);
          if (providerPayment.status !== 'captured' || !isCaptured(providerPayment) || toPaise(refund.amount) > remaining) {
            await repository.finishRefund({ id, leaseUntil, data: { status: 'failed', nextAttemptAt: null } });
            logIssue('refund_balance', id, mismatch());
            return;
          }
          observed = await razorpay.createRefund({
            paymentId: refund.razorpayPaymentId, amount: toPaise(refund.amount),
            receipt: refund.receipt, idempotencyKey: refund.requestKey,
          });
        }
      }
      const result = validateRefund(observed, refund.razorpayPaymentId, refund);
      await repository.applyRefund({ payment, observed: result, expectedId: id, now: clock() });
      if (result.status === 'failed') logIssue('refund_failed', id, mismatch());
    } catch (error) {
      const definitive = error instanceof RazorpayError && error.operation === 'create_refund'
        && !error.retryable && !error.duplicate;
      const exhausted = refund.attempts >= 24;
      logIssue('reconcile_refund', id, error);
      await repository.finishRefund({
        id, leaseUntil, data: definitive || exhausted
          ? { status: definitive ? 'failed' : 'pending', nextAttemptAt: null }
          : { nextAttemptAt: later(now, attemptDelay(refund.attempts)) },
      });
    }
  }

  async function applyWebhookEvent({ eventType, event }) {
    if (event.refundId) {
      const providerPayment = await razorpay.fetchPayment(event.paymentId);
      if (providerPayment?.id !== event.paymentId) throw mismatch();
      const local = await resolveOrder(providerPayment.order_id);
      if (!local) return;
      validatePayment(providerPayment, local);
      if (isCaptured(providerPayment)) await applyObservedPayment(local, providerPayment);
      const providerRefund = await razorpay.fetchRefund(event.paymentId, event.refundId);
      const refund = validateRefund(providerRefund, event.paymentId);
      if (refund.id !== event.refundId) throw mismatch();
      if (refund.status === 'pending') throw new AppError('Razorpay refund is still pending', 503, { code: 'REFUND_PENDING' });
      await repository.applyRefund({ payment: local, observed: refund, now: clock() });
      return;
    }
    const local = await resolveOrder(event.orderId);
    if (!local) return;
    if (event.orderAmount !== undefined && (event.orderAmount !== toPaise(local.amount)
      || event.orderCurrency !== local.currency)) throw mismatch();
    const observed = await razorpay.fetchPayment(event.paymentId);
    if (observed?.id !== event.paymentId) throw mismatch();
    if (eventType !== 'payment.failed' && !isCaptured(observed) && isSettling(observed)) {
      throw new AppError('Razorpay capture is still pending', 503, { code: 'CAPTURE_PENDING' });
    }
    await applyObservedPayment(local, observed);
  }

  async function processWebhook(id) {
    const now = clock();
    const leaseUntil = await repository.claimWebhook(id, now);
    if (!leaseUntil) return;
    const delivery = await repository.getWebhook(id);
    try {
      await applyWebhookEvent(delivery);
      await repository.finishWebhook({ id, leaseUntil, data: { processedAt: clock(), nextAttemptAt: null, lastErrorCode: null } });
    } catch (error) {
      const code = error.details?.code || error.name;
      const needsReview = code === 'PAYMENT_MISMATCH' || delivery.attempts >= 24;
      logIssue('process_webhook', id, error);
      await repository.finishWebhook({
        id, leaseUntil, data: { lastErrorCode: code.slice(0, 64), nextAttemptAt: needsReview ? null : later(now, attemptDelay(delivery.attempts)) },
      });
    }
  }

  async function doWork() {
    const now = clock();
    const queue = [
      [await repository.listDueWebhooks(now, batchSize), processWebhook],
      [await repository.listDueRefunds(now, batchSize), processRefund],
      [await repository.listDuePayments(now, batchSize), processPayment],
    ];
    for (const [items, handler] of queue) {
      for (let index = 0; index < items.length; index += 3) {
        const results = await Promise.allSettled(items.slice(index, index + 3).map(({ id }) => handler(id)));
        for (const result of results) if (result.status === 'rejected') logIssue('process_queue', null, result.reason);
      }
    }
  }

  function run() {
    if (!activeWorker) {
      activeWorker = doWork().finally(() => { activeWorker = undefined; });
    }
    return activeWorker;
  }

  async function authorizeRefund({ venueId, paymentId, userId }) {
    const permitted = await authorizationService.hasPermission({ userId, venueId, permission: Permissions.ISSUE_CREDITS });
    if (!permitted) throw new PermissionDeniedError('Missing required permissions');
    const payment = await repository.getPayment(paymentId);
    if (payment?.booking.venueId !== venueId) throw new NotFoundError('Payment not found');
    return payment;
  }

  return {
    async initiatePayment({ bookingId, userId, input = {} }) {
      const reserved = await bookingRepository.reservePayment({ bookingId, userId, useWalletCredits: input.use_wallet_credits, clock });
      if (reserved.kind === 'coupon_rejected') throw couponError(reserved.code);
      if (reserved.kind === 'expired') throw new AppError('Booking hold has expired', 410, { code: 'BOOKING_EXPIRED' });
      let booking = reserved.booking;
      let payment = reserved.payment;
      if (reserved.kind !== 'gateway') {
        return { type: reserved.kind, booking_id: booking.id, booking_status: booking.status, expires_at: booking.expiresAt };
      }

      let settling = false;
      if (payment.status === 'order_pending') {
        await processPayment(payment.id);
      } else if (payment.status === 'initiated' && reserved.existing) {
        try {
          const result = await checkOrderAttempts(payment);
          settling = Boolean(result.settling);
        } catch (error) {
          settling = true;
          logIssue('resume_payment', payment.id, error);
        }
      }

      payment = await repository.getPayment(payment.id);
      booking = payment.booking;
      const base = { ...statusView(payment), expires_at: booking.expiresAt,
        credits_applied: Number(booking.creditsApplied), total_amount: Number(booking.totalAmount) };
      if (booking.couponRejectionCode) throw couponError(booking.couponRejectionCode);
      if (['confirmed', 'completed'].includes(booking.status) && payment.appliedAt) return { ...base, type: 'already_confirmed' };
      if (booking.status === 'expired' || booking.expiresAt <= clock()) {
        throw new AppError('Booking hold has expired', 410, { code: 'BOOKING_EXPIRED' });
      }
      if (payment.status === 'failed') throw new AppError('Checkout could not be started. Try again in a moment.', 503, { code: 'ORDER_CREATION_FAILED' });
      if (!payment.razorpayOrderId) return { ...base, type: 'order_pending' };
      if (settling || payment.status === 'success') return { ...base, type: 'payment_pending' };
      if (payment.lastFailureAt) await repository.clearFailedAttempt(payment.id, payment.lastFailureAt);
      return { ...base, type: 'razorpay', key_id: razorpay.keyId, razorpay_order_id: payment.razorpayOrderId };
    },

    async verifyPayment({ id, userId, input }) {
      const payment = ownPayment(await repository.findOwnedPayment({ id, userId }));
      if (!payment.razorpayOrderId || payment.razorpayOrderId !== input.razorpay_order_id
        || !verifyCheckoutSignature({ secret: checkoutSecret, orderId: payment.razorpayOrderId,
          paymentId: input.razorpay_payment_id, signature: input.razorpay_signature })) {
        throw new AppError('Invalid checkout signature', 400, { code: 'INVALID_PAYMENT_SIGNATURE' });
      }
      if (payment.status === 'success' && payment.razorpayPaymentId !== input.razorpay_payment_id) throw mismatch();
      if (payment.status === 'success' && payment.booking.couponRejectionCode) throw couponError(payment.booking.couponRejectionCode);
      try {
        const observed = await razorpay.fetchPayment(input.razorpay_payment_id);
        if (observed?.id !== input.razorpay_payment_id) throw mismatch();
        await applyObservedPayment(payment, observed, input.razorpay_signature);
      } catch (error) {
        if (!(error instanceof RazorpayError) || !error.retryable) throw error;
        logIssue('verify_payment', id, error);
      }
      const current = ownPayment(await repository.findOwnedPayment({ id, userId }));
      if (current.booking.couponRejectionCode) throw couponError(current.booking.couponRejectionCode);
      return statusView(current);
    },

    async getPaymentStatus({ id, userId }) {
      return statusView(ownPayment(await repository.findOwnedPayment({ id, userId })));
    },

    async requestRefund({ venueId, paymentId, userId, requestKey, input }) {
      const payment = await authorizeRefund({ venueId, paymentId, userId });
      const result = await repository.requestRefund({
        payment, requestKey, actorId: userId, amount: input.amount_minor, reason: input.reason, now: clock(),
      });
      return { ...refundView(result.refund), replay: result.replay };
    },

    async getRefundStatus({ venueId, paymentId, refundId, userId }) {
      await authorizeRefund({ venueId, paymentId, userId });
      const refund = await repository.getRefund(refundId);
      if (refund?.paymentId !== paymentId) throw new NotFoundError('Refund not found');
      return refundView(refund);
    },

    enqueueWebhook: (delivery) => repository.enqueueWebhook({ ...delivery, now: clock() }),
    run,
    wake() {
      void run().catch((error) => logIssue('wake_worker', null, error));
    },
  };
};
