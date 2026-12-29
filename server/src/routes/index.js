import { Router } from 'express';

import { createHealthRouter } from '../modules/health/health.routes.js';
import { createDefaultAuthRouter } from '../modules/auth/index.js';
import { createAdminLifecycleService } from '../modules/auth/admin-lifecycle.service.js';
import { createDefaultUsersRouter, createDefaultUsersService } from '../modules/users/index.js';
import { createOpenApiRouter } from '../modules/openapi/openapi.routes.js';
import { createBookingPricingService } from '../modules/bookings/booking-pricing.service.js';
import { createDefaultBookingsService } from '../modules/bookings/index.js';
import { createBookingsRouter } from '../modules/bookings/bookings.routes.js';
import { createPaymentsRouter, createRefundsRouter } from '../modules/payments/payments.routes.js';
import { createDefaultVenuesRouter, createDefaultVenuesService } from '../modules/venues/index.js';
import { createAdminRewardsRouter } from '../modules/rewards/rewards.routes.js';
import { createDefaultReviewsService, createReviewsRouter } from '../modules/reviews/index.js';
import { createDefaultRewardsService, createRewardsRouter } from '../modules/rewards/index.js';
import { createDefaultNotificationsService, createNotificationsRouter } from '../modules/notifications/index.js';
import { createRequireVenuePermission } from '../middleware/authorize.middleware.js';
import { createAdminCalendarRepository } from '../modules/venues/admin-calendar.repository.js';
import { createAdminCalendarService } from '../modules/venues/admin-calendar.service.js';
import { createAdminCalendarRouter } from '../modules/venues/admin-calendar.routes.js';
import { createAdminCourtsService } from '../modules/venues/admin-courts.service.js';
import { createAdminCourtsRouter } from '../modules/venues/admin-courts.routes.js';
import { createAdminPricingRepository } from '../modules/venues/admin-pricing.repository.js';
import { createAdminPricingService } from '../modules/venues/admin-pricing.service.js';
import { createAdminPricingRouter } from '../modules/venues/admin-pricing.routes.js';
import { createAdminBookingsRouter } from '../modules/bookings/admin-bookings.routes.js';
import { createAdminAccountsRouter } from '../modules/auth/admin-accounts.routes.js';
import { createAdminAccountsService } from '../modules/auth/admin-accounts.service.js';
import { createAdminUsersRouter } from '../modules/users/admin-users.routes.js';
import { createAdminUsersService } from '../modules/users/admin-users.service.js';

export const createRouter = ({ config, startedAt, configureRoutes, authService: authorizationService, paymentsService } = {}) => {
  const router = Router();

  router.use(createHealthRouter({ config, startedAt }));

  if (typeof configureRoutes === 'function') {
    configureRoutes(router);
  }

  const userService = createDefaultUsersService();
  const venueService = createDefaultVenuesService({ config });
  const adminLifecycle = createAdminLifecycleService({ config });

  const bookingsService = createDefaultBookingsService({ config, venueService });
  const reviewsService = createDefaultReviewsService({ authorizationService });
  const rewardsService = createDefaultRewardsService();
  const notificationsService = createDefaultNotificationsService({ config });

  // Create venue permission middleware factory for admin routes
  const requireVenuePermission = createRequireVenuePermission({ authorizationService });
  const calendarRepository = createAdminCalendarRepository();
  const adminCalendarService = createAdminCalendarService({ repository: calendarRepository });
  const adminCourtsService = createAdminCourtsService({ repository: calendarRepository });
  const adminPricingService = createAdminPricingService({
    repository: createAdminPricingRepository(), pricingService: createBookingPricingService({ taxRate: config.bookings.taxRate }),
  });

  router.use('/admin/venues/:venueId', createAdminCalendarRouter({ service: adminCalendarService, requireVenuePermission }));
  router.use('/admin/venues/:venueId', createAdminCourtsRouter({ service: adminCourtsService, requireVenuePermission }));
  router.use('/admin/venues/:venueId', createAdminPricingRouter({ service: adminPricingService, requireVenuePermission }));
  router.use('/admin/venues/:venueId', createAdminBookingsRouter({ bookingsService, requireVenuePermission }));
  router.use('/admin/venues/:venueId', createRefundsRouter({ paymentsService }));
  router.use('/admin/venues/:venueId', createAdminAccountsRouter({ service: createAdminAccountsService({ adminLifecycle }) }));
  router.use('/admin/venues/:venueId', createAdminUsersRouter({ service: createAdminUsersService({ config }) }));

  router.use('/admin/venues/:venueId', createAdminRewardsRouter({ rewardsService, requireVenuePermission }));
  router.use('/admin/venues/:venueId', createNotificationsRouter({ notificationsService, requireVenuePermission }));

  router.use('/auth', createDefaultAuthRouter({ userService, authService: authorizationService, adminLifecycle }));
  router.use('/users', createDefaultUsersRouter({ userService }));
  router.use('/venues', createDefaultVenuesRouter({ venueService }));
  router.use('/bookings', createBookingsRouter({ bookingsService, paymentsService }));
  router.use('/payments', createPaymentsRouter({ paymentsService }));
  router.use('/reviews', createReviewsRouter({ reviewsService, requireVenuePermission }));
  router.use('/rewards', createRewardsRouter({ rewardsService }));
  router.use('/docs', createOpenApiRouter({ config }));

  return router;
};
