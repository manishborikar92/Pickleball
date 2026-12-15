import { Router } from 'express';
import { authenticate, requireAdminSession } from '../../middleware/authenticate.middleware.js';
import { requireOnboarding } from '../../middleware/require-onboarding.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { createPaymentsController } from './payments.controller.js';
import { checkoutVerifySchema, paymentIdParamsSchema, refundBodySchema, refundIdParamsSchema, refundPaymentParamsSchema } from './payments.validators.js';

export function createPaymentsRouter({ paymentsService, authMiddleware = authenticate(), onboardingMiddleware = requireOnboarding() }) {
  const router = Router();
  const controller = createPaymentsController({ paymentsService });
  const customer = [authMiddleware, onboardingMiddleware, validate(paymentIdParamsSchema, 'params')];
  router.post('/:paymentId/verify', ...customer, validate(checkoutVerifySchema), controller.verifyPayment);
  router.get('/:paymentId', ...customer, controller.getPaymentStatus);
  return router;
}

export function createRefundsRouter({ paymentsService, authMiddleware = authenticate() }) {
  const router = Router({ mergeParams: true });
  const controller = createPaymentsController({ paymentsService });
  const admin = [authMiddleware, requireAdminSession];
  router.post('/payments/:paymentId/refunds', ...admin, validate(refundPaymentParamsSchema, 'params'),
    validate(refundBodySchema), controller.requestRefund);
  router.get('/payments/:paymentId/refunds/:refundId', ...admin, validate(refundIdParamsSchema, 'params'),
    controller.getRefundStatus);
  return router;
}
