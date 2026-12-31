import { Router } from 'express';

import { authenticate } from '../../middleware/authenticate.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { requireOnboarding } from '../../middleware/require-onboarding.middleware.js';
import { createUsersController } from './users.controller.js';
import { walletQuerySchema, myBookingsQuerySchema, onboardingSchema, profileUpdateSchema } from './users.validators.js';

export const createUsersRouter = ({
  userService,
  authMiddleware,
  onboardingMiddleware = requireOnboarding(),
} = {}) => {
  if (!userService) {
    throw new Error('userService is required');
  }

  const router = Router();
  const controller = createUsersController({ userService });

  const requireAuth = authMiddleware || authenticate();
  const requireProfile = authMiddleware || authenticate({ allowForcedPasswordChange: true });
  router.get('/me', requireProfile, controller.currentUser);
  router.patch('/me', requireAuth, onboardingMiddleware, validate(profileUpdateSchema), controller.updateProfile);
  router.get('/me/bookings', requireAuth, onboardingMiddleware, validate(myBookingsQuerySchema, 'query'), controller.myBookings);
  router.get('/me/overview', requireAuth, onboardingMiddleware, controller.myOverview);
  router.get('/me/active-holds', requireAuth, onboardingMiddleware, controller.myActiveHolds);
  router.get('/me/wallet/transactions', requireAuth, onboardingMiddleware, validate(walletQuerySchema, 'query'), controller.walletTransactions);
  router.get('/me/wallet', requireAuth, onboardingMiddleware, controller.myWallet);

  return router;
};

export const createOnboardingRouter = ({ userService } = {}) => {
  if (!userService) {
    throw new Error('userService is required');
  }

  const router = Router();
  const controller = createUsersController({ userService });

  router.post('/onboarding', authenticate(), validate(onboardingSchema), controller.completeOnboarding);

  return router;
};
