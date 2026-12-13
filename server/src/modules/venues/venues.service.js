import { toDateOnly } from '../bookings/booking-time.js';
import { NotFoundError } from '../../utils/api-error.js';
import { buildVenueAvailability } from './venue-calendar.js';

export const createVenuesService = ({
  repository,
  pricingService,
  clock = () => new Date(),
} = {}) => {
  if (!repository) throw new Error('repository is required');
  if (!pricingService) throw new Error('pricingService is required');

  return {
    async getVenueById(venueId) {
      const venue = await repository.findById(venueId);
      if (!venue) throw new NotFoundError('Venue not found');
      return venue;
    },

    async getVenueBySlug(slug) {
      const venue = await repository.findBySlug(slug);
      if (!venue) throw new NotFoundError('Venue not found');
      return venue;
    },

    async getAvailability({ venueId, date, kind = 'customer', tx, baseContext, now = clock() }) {
      const normalizedDate = toDateOnly(date);
      const context = await repository.getAvailabilityContext({ venueId, date: normalizedDate, kind, tx, baseContext });
      return buildVenueAvailability({ context, date: normalizedDate, now, kind, pricingService });
    },
  };
};
