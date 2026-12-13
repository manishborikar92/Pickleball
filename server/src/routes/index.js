import { Router } from 'express';

import { createHealthRouter } from '../modules/health/health.routes.js';
import { createDefaultAuthRouter, createDefaultAuthService } from '../modules/auth/index.js';
import { createAdminLifecycleService } from '../modules/auth/admin-lifecycle.service.js';
import { createDefaultUsersRouter, createDefaultUsersService } from '../modules/users/index.js';
import { createOpenApiRouter } from '../modules/openapi/openapi.routes.js';
import { createDefaultBookingsService } from '../modules/bookings/index.js';
import { createBookingsRouter } from '../modules/bookings/bookings.routes.js';
import { createDefaultPaymentsRouter } from '../modules/payments/index.js';
import { createDefaultVenuesRouter, createDefaultVenuesService } from '../modules/venues/index.js';
import { createPaymentProviderFromEnv } from '../modules/payments/provider-factory.js';
import { createDefaultReviewsService, createReviewsRouter } from '../modules/reviews/index.js';
import { createDefaultRewardsService, createRewardsRouter } from '../modules/rewards/index.js';
import { createDefaultNotificationsService, createNotificationsRouter } from '../modules/notifications/index.js';
import { createRequireVenuePermission } from '../middleware/authorize.middleware.js';
import { createAdminCalendarRepository } from '../modules/venues/admin-calendar.repository.js';
import { createAdminCalendarService } from '../modules/venues/admin-calendar.service.js';
import { createAdminCalendarRouter } from '../modules/venues/admin-calendar.routes.js';
import { createAdminBookingsRouter } from '../modules/bookings/admin-bookings.routes.js';

export const createRouter = ({ config, startedAt, configureRoutes } = {}) => {
  const router = Router();

  router.use(createHealthRouter({ config, startedAt }));

  if (typeof configureRoutes === 'function') {
    configureRoutes(router);
  }

  const userService = createDefaultUsersService();
  const venueService = createDefaultVenuesService({ config });
  const authorizationService = createDefaultAuthService({ config });
  const adminLifecycle = createAdminLifecycleService({ config });

  // Create payment provider ONCE and share across modules.
  const paymentProvider = createPaymentProviderFromEnv(config);

  const bookingsService = createDefaultBookingsService({ config, venueService, paymentProvider });
  const reviewsService = createDefaultReviewsService({ authorizationService });
  const rewardsService = createDefaultRewardsService({ authorizationService });
  const notificationsService = createDefaultNotificationsService({ config });

  const { router: paymentsRouter } = createDefaultPaymentsRouter({
    bookingsService,
    config,
    authService: authorizationService,
    paymentProvider,
  });

  // Create venue permission middleware factory for admin routes
  const requireVenuePermission = createRequireVenuePermission({ authorizationService });
  const adminCalendarService = createAdminCalendarService({ repository: createAdminCalendarRepository() });

  router.use('/admin/venues/:venueId', createAdminCalendarRouter({ service: adminCalendarService, requireVenuePermission }));
  router.use('/admin/venues/:venueId', createAdminBookingsRouter({ bookingsService, requireVenuePermission }));

  router.use('/auth', createDefaultAuthRouter({ userService, authService: authorizationService, adminLifecycle }));
  router.use('/users', createDefaultUsersRouter({ userService }));
  router.use('/venues', createDefaultVenuesRouter({ venueService }));
  router.use('/bookings', createBookingsRouter({ bookingsService }));
  router.use('/payments', paymentsRouter);
  router.use('/reviews', createReviewsRouter({ reviewsService, requireVenuePermission }));
  router.use('/rewards', createRewardsRouter({ rewardsService, requireVenuePermission }));
  router.use('/notifications', createNotificationsRouter({ notificationsService, requireVenuePermission }));
  router.use('/docs', createOpenApiRouter({ config }));

  return router;
};

