import { createHash, randomUUID } from 'node:crypto';
import { AppError, ConflictError } from '../../utils/api-error.js';
import { getPrisma } from '../../lib/prisma.js';
import { toPaise } from './razorpay.js';

const LEASE_MILLISECONDS = 30000;
const paymentContext = { booking: true, refunds: { orderBy: { createdAt: 'desc' } } };
const releaseLease = { leaseUntil: null };
const refundStates = ['queued', 'pending'];
const dueWhere = (now) => ({
  nextAttemptAt: { lte: now },
  OR: [{ leaseUntil: null }, { leaseUntil: { lte: now } }],
});

const paymentMismatch = () => new ConflictError('Razorpay data does not match the payment ledger', { code: 'PAYMENT_MISMATCH' });

export const createPaymentsRepository = ({ prisma } = {}) => {
  const db = () => prisma || getPrisma();

  async function claim(model, id, now, where = {}, data = {}) {
    const leaseUntil = new Date(now.getTime() + LEASE_MILLISECONDS);
    const result = await model.updateMany({
      where: { id, ...dueWhere(now), ...where },
      data: { leaseUntil, ...data },
    });
    return result.count ? leaseUntil : null;
  }

  return {
    findOwnedPayment: ({ id, userId }) => db().payment.findFirst({
      where: { id, booking: { userId } }, include: paymentContext,
    }),
    getPayment: (id) => db().payment.findUnique({ where: { id }, include: paymentContext }),
    findByOrderId: (razorpayOrderId) => db().payment.findUnique({ where: { razorpayOrderId }, include: paymentContext }),
    findByReceipt: (receipt) => db().payment.findUnique({ where: { receipt }, include: paymentContext }),

    listDuePayments: (now, take) => db().payment.findMany({
      where: { ...dueWhere(now), gateway: 'razorpay', status: { in: ['order_pending', 'initiated'] } },
      select: { id: true }, orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }], take,
    }),
    claimPayment: (id, now) => claim(db().payment, id, now, { status: { in: ['order_pending', 'initiated'] } }),
    finishPayment: ({ id, leaseUntil, data }) => db().payment.updateMany({
      where: { id, leaseUntil, status: { in: ['order_pending', 'initiated'] } },
      data: { ...releaseLease, ...data },
    }),
    attachOrder: (id, order, now) => db().payment.updateMany({
      where: {
        id, status: { in: ['order_pending', 'failed'] }, razorpayOrderId: null,
        receipt: order.receipt, amount: order.amount / 100, currency: order.currency,
      },
      data: { razorpayOrderId: order.id, status: 'initiated', nextAttemptAt: now, ...releaseLease },
    }),
    recordFailedAttempt: (id, now) => db().payment.updateMany({
      where: { id, status: 'initiated' }, data: { lastFailureAt: now },
    }),
    clearFailedAttempt: (id, lastFailureAt) => db().payment.updateMany({
      where: { id, status: 'initiated', lastFailureAt }, data: { lastFailureAt: null },
    }),

    enqueueWebhook: ({ id, eventType, event, now }) => db().razorpayWebhookEvent.createMany({
      data: { id, eventType, event, nextAttemptAt: now }, skipDuplicates: true,
    }),
    listDueWebhooks: (now, take) => db().razorpayWebhookEvent.findMany({
      where: { ...dueWhere(now), processedAt: null },
      select: { id: true }, orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }], take,
    }),
    claimWebhook: (id, now) => claim(db().razorpayWebhookEvent, id, now, { processedAt: null }, { attempts: { increment: 1 } }),
    getWebhook: (id) => db().razorpayWebhookEvent.findUnique({ where: { id } }),
    finishWebhook: ({ id, leaseUntil, data }) => db().razorpayWebhookEvent.updateMany({
      where: { id, leaseUntil }, data: { ...releaseLease, ...data },
    }),

    listDueRefunds: (now, take) => db().refund.findMany({
      where: { ...dueWhere(now), status: { in: refundStates }, receipt: { not: null } },
      select: { id: true }, orderBy: [{ nextAttemptAt: 'asc' }, { id: 'asc' }], take,
    }),
    claimRefund: (id, now) => claim(db().refund, id, now, { status: { in: refundStates } }, { attempts: { increment: 1 } }),
    finishRefund: ({ id, leaseUntil, data }) => db().refund.updateMany({
      where: { id, leaseUntil, status: { in: refundStates } }, data: { ...releaseLease, ...data },
    }),
    getRefund: (id) => db().refund.findUnique({ where: { id } }),

    async requestRefund({ payment, requestKey, actorId, amount, reason, now }) {
      const key = `admin-${requestKey}`;
      const requestFingerprint = createHash('sha256').update(JSON.stringify({ paymentId: payment.id, actorId, amount, reason })).digest('hex');
      return db().$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${payment.bookingId}::uuid FOR NO KEY UPDATE`;
        const existing = await tx.refund.findUnique({ where: { requestKey: key } });
        if (existing) {
          if (existing.requestFingerprint !== requestFingerprint) {
            throw new ConflictError('This submission key was used for a different refund', { code: 'IDEMPOTENCY_KEY_REUSED' });
          }
          return { refund: existing, replay: true };
        }

        const current = await tx.payment.findUnique({ where: { id: payment.id }, include: paymentContext });
        if (!current || current.gateway !== 'razorpay' || current.status !== 'success' || !current.razorpayPaymentId
          || current.appliedAt || !['expired', 'cancelled'].includes(current.booking.status)) {
          throw new ConflictError('This payment is ineligible for a bank refund', { code: 'REFUND_INELIGIBLE' });
        }
        const refunds = current.refunds.filter((refund) => refund.razorpayPaymentId === current.razorpayPaymentId);
        if (refunds.some((refund) => refundStates.includes(refund.status))) {
          throw new ConflictError('A refund is already in progress', { code: 'REFUND_IN_PROGRESS' });
        }
        const remaining = toPaise(current.amount) - refunds.filter((refund) => refund.status === 'processed')
          .reduce((total, refund) => total + toPaise(refund.amount), 0);
        const refundAmount = amount ?? remaining;
        if (refundAmount > remaining || refundAmount < 100) {
          throw new AppError('Refund amount exceeds the refundable balance or is below ₹1', 422, { code: 'INVALID_REFUND_AMOUNT' });
        }
        const id = randomUUID();
        const refund = await tx.refund.create({
          data: {
            id, paymentId: current.id, razorpayPaymentId: current.razorpayPaymentId,
            amount: refundAmount / 100, reason, actorId, requestKey: key, requestFingerprint,
            receipt: `rf-${id}`, status: 'queued', nextAttemptAt: now,
          },
        });
        return { refund, replay: false };
      }).catch(async (error) => {
        if (error.code !== 'P2002') throw error;
        const existing = await db().refund.findUnique({ where: { requestKey: key } });
        if (existing?.requestFingerprint === requestFingerprint) return { refund: existing, replay: true };
        throw new ConflictError('This refund is already in progress or the key is in use', { code: 'REFUND_CONFLICT' });
      });
    },

    applyRefund({ payment, observed, expectedId, now }) {
      return db().$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM bookings WHERE id = ${payment.bookingId}::uuid FOR NO KEY UPDATE`;
        const local = await tx.refund.findFirst({
          where: { OR: [
            { razorpayRefundId: observed.id },
            ...(observed.receipt ? [{ receipt: observed.receipt }] : []),
            ...(expectedId ? [{ id: expectedId }] : []),
          ] },
        });
        if (observed.currency !== payment.currency || observed.amount > toPaise(payment.amount)
          || (local && (local.paymentId !== payment.id || local.razorpayPaymentId !== observed.paymentId
            || toPaise(local.amount) !== observed.amount
            || (local.razorpayRefundId && local.razorpayRefundId !== observed.id)
            || (local.receipt && observed.receipt !== local.receipt)))
          || (expectedId && local?.id !== expectedId)) {
          throw paymentMismatch();
        }
        if (local?.status === 'processed' || (local?.status === 'failed' && observed.status === 'pending')) return local;
        const data = {
          razorpayRefundId: observed.id, status: observed.status,
          processedAt: observed.status === 'processed' ? now : null,
          nextAttemptAt: observed.status === 'pending' && local?.receipt ? new Date(now.getTime() + 60000) : null,
          ...releaseLease,
        };
        if (local) return tx.refund.update({ where: { id: local.id }, data });
        return tx.refund.create({
          data: {
            ...data, paymentId: payment.id, razorpayPaymentId: observed.paymentId,
            amount: observed.amount / 100, reason: 'Refund recorded by Razorpay',
          },
        });
      });
    },
  };
};
