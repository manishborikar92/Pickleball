import defaultConfig from '../../config/env.js';
import { createDefaultRewardIssuanceService } from '../rewards/index.js';
import { createDefaultNotificationPlanner } from '../notifications/index.js';
import { createBookingPricingService } from './booking-pricing.service.js';
import { createBookingSelectionService } from './booking-selection.service.js';
import { createBookingsRepository } from './bookings.repository.js';
import { createBookingsService } from './bookings.service.js';

export const createDefaultBookingsRepository = ({
  rewardIssuance,
  notificationPlanner,
} = {}) => createBookingsRepository({
  rewardIssuance: rewardIssuance ?? createDefaultRewardIssuanceService(),
  notificationPlanner: notificationPlanner ?? createDefaultNotificationPlanner(),
});

export const createDefaultBookingsService = ({
  config = defaultConfig,
  venueService,
  rewardIssuance,
  notificationPlanner,
} = {}) => {
  const repository = createDefaultBookingsRepository({ rewardIssuance, notificationPlanner });
  const availabilityService = venueService;
  const selectionService = createBookingSelectionService();
  const pricingService = createBookingPricingService({
    taxRate: config.bookings.taxRate,
  });

  return createBookingsService({
    repository,
    availabilityService,
    selectionService,
    pricingService,
  });
};
