import { createDefaultBookingsRepository } from '../bookings/index.js';
import { createPaymentsRepository } from './payments.repository.js';
import { createPaymentsService } from './payments.service.js';
import { createRazorpayClient } from './razorpay.js';

export function createDefaultPaymentsService({ config, authService, bookingRepository = createDefaultBookingsRepository() }) {
  return createPaymentsService({
    repository: createPaymentsRepository(),
    bookingRepository,
    razorpay: createRazorpayClient(config.isTest ? {} : config.razorpay),
    checkoutSecret: config.isTest ? undefined : config.razorpay.keySecret,
    authorizationService: authService,
  });
}
