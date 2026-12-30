import { getPrisma, readSnapshot } from '../../lib/prisma.js';
import { occupyingStatuses } from './venue-calendar.js';
import { pricingRuleOrder } from './pricing-rules.js';

export const serializeCourt = (court) => ({
  id: court.id,
  name: court.name,
  environment: court.environment,
  surface_type: court.surfaceType,
  description: court.description,
  cover_image_url: court.coverImageUrl,
  status: court.status,
  display_order: court.displayOrder,
});

const serializeVenue = (venue) => ({
  id: venue.id,
  name: venue.name,
  slug: venue.slug,
  address: venue.address,
  city: venue.city,
  timezone: venue.timezone,
  currency: venue.currency,
  advance_booking_days: venue.advanceBookingDays,
  rollover_time: venue.rolloverTime,
  phone: venue.phone,
  secondary_phone: venue.secondaryPhone,
  email: venue.email,
  courts: (venue.courts || []).map(serializeCourt),
});

const venueInclude = {
  courts: {
    where: { deletedAt: null },
    orderBy: { displayOrder: 'asc' },
  },
};

export const createVenuesRepository = ({ prisma } = {}) => {
  const db = () => prisma || getPrisma();

  return {
    async findById(venueId) {
      const venue = await db().venue.findFirst({
        where: {
          id: venueId,
          deletedAt: null,
          isActive: true,
        },
        include: venueInclude,
      });

      return venue ? serializeVenue(venue) : null;
    },

    async findBySlug(slug) {
      const venue = await db().venue.findFirst({
        where: {
          slug,
          deletedAt: null,
          isActive: true,
        },
        include: venueInclude,
      });

      return venue ? serializeVenue(venue) : null;
    },

    getAvailabilityContext({ venueId, date, kind, baseContext, tx }) {
      const read = async (client) => {
        const slotDate = new Date(`${date}T00:00:00.000Z`);

        const venue = baseContext?.venue ?? await client.venue.findFirst({
          where: {
            id: venueId,
            deletedAt: null,
            isActive: true,
          },
        });

        if (!venue) {
          return { venue: null };
        }

        const courts = baseContext?.courts ?? await client.court.findMany({
          where: {
            venueId,
            deletedAt: null,
          },
          include: {
            basePrice: true,
          },
          orderBy: { displayOrder: 'asc' },
        });
        const schedules = await client.schedule.findMany({
          where: {
            venueId,
            isActive: true,
          },
        });
        const scheduleExceptions = await client.scheduleException.findMany({
          where: {
            venueId,
            exceptionDate: slotDate,
          },
          select: { courtId: true, exceptionDate: true, exceptionType: true, openTime: true, closeTime: true },
        });
        const bookingSlots = await client.bookingSlot.findMany({
          where: {
            slotDate,
            booking: {
              venueId,
            },
            status: {
              in: ['walk_in', 'overview'].includes(kind) ? [...occupyingStatuses, 'completed'] : occupyingStatuses,
            },
          },
          include: {
            booking: {
              select: {
                status: true,
                expiresAt: true,
              },
            },
          },
        });
        const pricingRules = baseContext?.pricingRules ?? await client.pricingRule.findMany({
          where: {
            venueId,
            isActive: true,
          },
          orderBy: pricingRuleOrder,
        });

        return {
          venue,
          courts,
          schedules,
          scheduleExceptions,
          bookingSlots,
          pricingRules,
        };
      };
      return tx ? read(tx) : readSnapshot(db(), read);
    },
  };
};
