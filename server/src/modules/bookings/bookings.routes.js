import { Router } from 'express';

import { authenticate } from '../../middleware/authenticate.middleware.js';
import { requireOnboarding } from '../../middleware/require-onboarding.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { classifyCouponInput } from '../venues/coupons.js';
import { createBookingsController } from './bookings.controller.js';
import {
  bookingParamsSchema,
  bookingSelectionSchema,
  initiatePaymentSchema,
  waiverSchema,
} from './bookings.validators.js';

export const createBookingsRouter = ({
  bookingsService,
  paymentsService,
  authMiddleware = authenticate(),
  onboardingMiddleware = requireOnboarding(),
} = {}) => {
  if (!bookingsService) {
    throw new Error('bookingsService is required');
  }

  const router = Router();
  const controller = createBookingsController({ bookingsService, paymentsService });

  const quoteInput = validate(bookingSelectionSchema, 'body', classifyCouponInput);
  router.post('/price-preview', quoteInput,
    (req, res, next) => req.validated.body.coupon_code && req.get('authorization') ? authMiddleware(req, res, next) : next(),
    controller.pricePreview,
  );
  router.post('/hold', authMiddleware, onboardingMiddleware, quoteInput, controller.createHold);
  router.get('/:bookingId', authMiddleware, onboardingMiddleware, validate(bookingParamsSchema, 'params'), controller.getBooking);
  router.post('/:bookingId/waiver', authMiddleware, onboardingMiddleware, validate(bookingParamsSchema, 'params'), validate(waiverSchema), controller.acceptWaiver);
  router.post('/:bookingId/initiate-payment', authMiddleware, onboardingMiddleware, validate(bookingParamsSchema, 'params'), validate(initiatePaymentSchema), controller.initiatePayment);

  return router;
};
