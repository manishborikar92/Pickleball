import { Router } from 'express';

import { authenticate } from '../../middleware/authenticate.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { venueAdminParams } from '../venues/admin-calendar.validators.js';
import { Permissions } from '../../shared/auth-constants.js';
import { createNotificationsController } from './notifications.controller.js';
import {
  logQuerySchema,
  updateSettingsSchema,
} from './notifications.validators.js';

export const createNotificationsRouter = ({
  notificationsService,
  requireVenuePermission,
  authMiddleware = authenticate(),
} = {}) => {
  if (!notificationsService) throw new Error('notificationsService is required');
  if (!requireVenuePermission) throw new Error('requireVenuePermission is required');

  const router = Router({ mergeParams: true });
  const controller = createNotificationsController({ notificationsService });

  router.get(
    '/notification-settings',
    authMiddleware, validate(venueAdminParams, 'params'),
    requireVenuePermission({
      permission: Permissions.MANAGE_VENUES,
      venueResolver: (req) => req.validated.params.venueId,
    }),
    controller.getSettings,
  );

  router.patch(
    '/notification-settings',
    authMiddleware, validate(venueAdminParams, 'params'),
    requireVenuePermission({
      permission: Permissions.MANAGE_VENUES,
      venueResolver: (req) => req.validated.params.venueId,
    }),
    validate(updateSettingsSchema),
    controller.updateSettings,
  );

  router.get(
    '/notifications',
    authMiddleware, validate(venueAdminParams, 'params'),
    requireVenuePermission({
      permission: Permissions.MANAGE_BOOKINGS,
      venueResolver: (req) => req.validated.params.venueId,
    }),
    validate(logQuerySchema, 'query'),
    controller.getLog,
  );

  return router;
};
