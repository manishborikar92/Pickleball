import { Router } from 'express';

import { authenticate } from '../../middleware/authenticate.middleware.js';
import { requireOnboarding } from '../../middleware/require-onboarding.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { venueAdminParams, calendarItemParams } from '../venues/admin-calendar.validators.js';
import { Permissions } from '../../shared/auth-constants.js';
import { createRewardsController } from './rewards.controller.js';
import {
  createMechanismSchema,
  instanceIdParamsSchema,
  moderationInstancesQuerySchema,
  myInstancesQuerySchema,
  redeemVoucherSchema,
  updateMechanismSchema,
} from './rewards.validators.js';

export const createAdminRewardsRouter = ({ rewardsService, requireVenuePermission, authMiddleware = authenticate() } = {}) => {
  if (!rewardsService) throw new Error('rewardsService is required');
  if (!requireVenuePermission) throw new Error('requireVenuePermission is required');
  const router = Router({ mergeParams: true });
  const controller = createRewardsController({ rewardsService });
  const guard = (permission, params = venueAdminParams) => [
    authMiddleware, validate(params, 'params'), requireVenuePermission({
      permission, venueResolver: req => req.validated.params.venueId,
    }),
  ];
  const pricing = params => guard(Permissions.EDIT_PRICING, params);
  const bookings = params => guard(Permissions.MANAGE_BOOKINGS, params);
  router.get('/reward-mechanisms', ...pricing(), controller.getVenueMechanisms);
  router.post('/reward-mechanisms', ...pricing(), validate(createMechanismSchema), controller.createMechanism);
  router.patch('/reward-mechanisms/:id', ...pricing(calendarItemParams), validate(updateMechanismSchema), controller.updateMechanism);
  router.get('/reward-instances', ...bookings(), validate(moderationInstancesQuerySchema, 'query'), controller.getModerationInstances);
  router.post('/reward-instances/:id/expiration', ...bookings(calendarItemParams), controller.expireInstance);
  router.post('/reward-instances/:id/redemption', ...bookings(calendarItemParams), validate(redeemVoucherSchema), controller.redeemVoucher);
  return router;
};

export const createRewardsRouter = ({
  rewardsService, authMiddleware = authenticate(), onboardingMiddleware = requireOnboarding(),
} = {}) => {
  if (!rewardsService) throw new Error('rewardsService is required');
  const router = Router();
  const controller = createRewardsController({ rewardsService });

  // ── Customer self-service ──────────────────────────────────────────────

  // GET /rewards/instances - The authenticated user's reward instances
  router.get(
    '/instances',
    authMiddleware,
    onboardingMiddleware,
    validate(myInstancesQuerySchema, 'query'),
    controller.getMyInstances
  );

  // GET /rewards/instances/:instanceId - A single owned instance (outcome hidden while pending)
  router.get(
    '/instances/:instanceId',
    authMiddleware,
    onboardingMiddleware,
    validate(instanceIdParamsSchema, 'params'),
    controller.getInstance
  );

  // POST /rewards/instances/:instanceId/reveal - Reveal + fulfill atomically
  router.post(
    '/instances/:instanceId/reveal',
    authMiddleware,
    onboardingMiddleware,
    validate(instanceIdParamsSchema, 'params'),
    controller.revealInstance
  );

  return router;
};
