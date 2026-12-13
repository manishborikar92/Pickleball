import crypto from 'node:crypto';
import { ConflictError, NotFoundError, AppError } from '../../utils/api-error.js';
import logger from '../../utils/logger.js';

export const createReconciliationService = ({
  paymentsRepository,
  bookingsService,
  paymentProvider = null,
  clock = () => new Date(),
} = {}) => {
  if (!paymentsRepository) throw new Error('paymentsRepository is required');
  if (!bookingsService) throw new Error('bookingsService is required');

  return {
    async reconcileLatePayment({ paymentId, bookingId, amount }) {
      logger.info(`[Reconciliation] Triggering auto-refund for late payment: ${paymentId}, booking: ${bookingId}`);

      // 1. Restore applied wallet credits back to user's wallet
      try {
        const creditRestore = await bookingsService.restoreWalletCredits({ bookingId });
        logger.info(`[Reconciliation] Restored wallet credits: ${creditRestore.restoredAmount}`);
      } catch (err) {
        logger.error(`[Reconciliation] Failed to restore wallet credits for booking ${bookingId}`, { error: err });
      }

      // 2. Initiate auto-refund of the gateway transaction amount
      if (amount > 0) {
        try {
          await this.initiateRefund({ paymentId, amount });
          logger.info(`[Reconciliation] Auto-refund initiated for payment ${paymentId}`);
        } catch (err) {
          logger.error(`[Reconciliation] Auto-refund initiation failed for payment ${paymentId}`, { error: err });
        }
      }
    },

    async initiateRefund({ paymentId, amount }) {
      const now = clock();
      const payment = await paymentsRepository.getPayment(paymentId);
      if (!payment) {
        throw new NotFoundError('Payment not found');
      }
      if (payment.gateway === 'cash') {
        throw new ConflictError('Cash payments cannot be refunded through a gateway', { code: 'OFFLINE_PAYMENT' });
      }

      // Domain Invariant: Refunds may only originate from success (or retry of refund_failed)
      if (payment.status !== 'success' && payment.status !== 'refund_failed') {
        throw new ConflictError(`Refund cannot originate from payment status: ${payment.status}`, { code: 'INVALID_PAYMENT_STATE' });
      }

      if (!paymentProvider) {
        throw new AppError('Payment provider not configured for refunds', 503, { code: 'PAYMENT_PROVIDER_UNAVAILABLE' });
      }

      const merchantRefundId = payment.merchantRefundId || `REFUND-${crypto.randomUUID()}`;
      const refundAmount = amount !== undefined && amount !== null ? amount : Number(payment.amount);

      // Update status to refund_pending
      await paymentsRepository.updatePaymentRefundInitiated({
        paymentId,
        merchantRefundId,
        amount: refundAmount,
        now,
      });

      try {
        const response = await paymentProvider.refundPayment({
          merchantRefundId,
          originalMerchantOrderId: payment.merchantOrderId,
          amount: refundAmount,
        });

        if (response && response.status === 'SUCCESS') {
          // Automatic refund completion (Mock Sandbox behavior)
          await this.completeRefund({ merchantRefundId });
          return { status: 'refunded', merchantRefundId };
        } else {
          await this.failRefund({ merchantRefundId });
          return { status: 'refund_failed', merchantRefundId };
        }
      } catch (error) {
        logger.error(`[Reconciliation] Refund API call failed for payment ${paymentId}`, { error });
        await this.failRefund({ merchantRefundId });
        return { status: 'refund_failed', merchantRefundId };
      }
    },

    async completeRefund({ merchantRefundId }) {
      const payment = await paymentsRepository.getPaymentByRefundId(merchantRefundId);
      if (!payment) {
        throw new NotFoundError('Payment not found for refund ID');
      }

      if (payment.status !== 'refund_pending') {
        return payment; // Idempotent no-op
      }

      return paymentsRepository.updatePaymentRefundSuccess({
        paymentId: payment.id,
        completedAt: clock(),
      });
    },

    async failRefund({ merchantRefundId }) {
      const payment = await paymentsRepository.getPaymentByRefundId(merchantRefundId);
      if (!payment) {
        throw new NotFoundError('Payment not found for refund ID');
      }

      if (payment.status !== 'refund_pending') {
        return payment; // Idempotent no-op
      }

      return paymentsRepository.updatePaymentRefundFailed({
        paymentId: payment.id,
      });
    },

    async retryRefund({ paymentId }) {
      const payment = await paymentsRepository.getPayment(paymentId);
      if (!payment) {
        throw new NotFoundError('Payment not found');
      }

      if (payment.status !== 'refund_failed') {
        throw new ConflictError(`Cannot retry refund in status: ${payment.status}`, { code: 'INVALID_PAYMENT_STATE' });
      }

      const refundAmount = Number(payment.refundAmount || payment.amount);
      return this.initiateRefund({ paymentId, amount: refundAmount });
    },

    async reconcileStalePayments({ staleThresholdMinutes = 15, batchSize = 50 } = {}) {
      if (!paymentProvider) {
        logger.warn({ operation: 'reconciliation:skip', reason: 'no_payment_provider' });
        return { total: 0, skipped: true, reason: 'no_payment_provider' };
      }

      const cutoff = new Date(clock().getTime() - staleThresholdMinutes * 60 * 1000);
      const stalePayments = await paymentsRepository.findStalePayments({ cutoff, limit: batchSize });

      let completed = 0;
      let failed = 0;
      let pending = 0;
      let errors = 0;
      let consecutiveErrors = 0;
      const MAX_CONSECUTIVE_ERRORS = 3;

      for (const payment of stalePayments) {
        if (consecutiveErrors >= MAX_CONSECUTIVE_ERRORS) {
          logger.warn({
            operation: 'reconciliation:early_exit',
            message: 'Stopping batch due to consecutive provider errors',
          });
          break;
        }

        try {
          const state = await paymentProvider.getPaymentStatus({ payment });
          logger.info({
            operation: 'reconciliation:check',
            merchantOrderId: payment.merchantOrderId,
            state,
          });

          if (state === 'COMPLETED') {
            await bookingsService.handleProviderPaymentEvent({
              merchantOrderId: payment.merchantOrderId,
              state,
              payload: { provider: payment.gateway, state, source: 'reconciliation_job' },
            });
            completed++;
          } else if (state === 'FAILED') {
            await bookingsService.handleProviderPaymentEvent({
              merchantOrderId: payment.merchantOrderId,
              state,
              payload: { provider: payment.gateway, state, source: 'reconciliation_job' },
            });
            failed++;
          } else {
            pending++;
          }

          consecutiveErrors = 0;
        } catch (error) {
          errors++;
          consecutiveErrors++;
          logger.error({
            operation: 'reconciliation:payment_error',
            merchantOrderId: payment.merchantOrderId,
            error,
          });
        }
      }

      return { total: stalePayments.length, completed, failed, pending, errors };
    },
  };
};
