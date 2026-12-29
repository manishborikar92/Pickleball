import { getPrisma, readSnapshot } from '../../lib/prisma.js';
import { buildPagination } from '../../utils/pagination.js';
import { withVenueCalendarLock } from './venue-calendar-lock.js';
import { pricingRuleOrder } from './pricing-rules.js';

const couponsAt = (venueId) => ({ venueId, deletedAt: null });
const couponOrder = [{ createdAt: 'desc' }, { id: 'asc' }];

export const createAdminPricingRepository = ({ prisma } = {}) => {
  const db = () => prisma || getPrisma();
  const list = (modelName, where, orderBy, query) => readSnapshot(db(), async tx => {
    const model = tx[modelName];
    const total = await model.count({ where });
    const { skip, limit, pagination } = buildPagination(query, total, { clamp: true });
    const rows = await model.findMany({ where, orderBy, skip, take: limit });
    return { rows, pagination };
  });

  const findCourt = (tx, venueId, id) => tx.court.findFirst({
    where: { id, venueId, deletedAt: null }, include: { basePrice: true },
  });

  return {
    withVenue: (venueId, work) => withVenueCalendarLock({ db: db(), venueId, edit: true }, work),
    findVenue: (venueId, tx) => (tx || db()).venue.findFirst({ where: { id: venueId, deletedAt: null }, select: { id: true, isActive: true } }),
    listCoupons: (venueId, query) => list('coupon', couponsAt(venueId), couponOrder, query),
    listRules: (venueId, query) => list('pricingRule', { venueId }, pricingRuleOrder, query),
    findCoupon: (tx, venueId, id) => tx.coupon.findFirst({ where: { ...couponsAt(venueId), id } }),
    findRule: (tx, venueId, id) => tx.pricingRule.findFirst({ where: { id, venueId } }),
    findCourt,
    listRates: (venueId) => readSnapshot(db(), (tx) => tx.venue.findFirst({
      where: { id: venueId, isActive: true, deletedAt: null },
      select: {
        courts: {
          where: { deletedAt: null }, include: { basePrice: true }, orderBy: [{ displayOrder: 'asc' }, { id: 'asc' }],
        },
      },
    })),
    previewContext: (venueId, courtId) => readSnapshot(db(), async (tx) => {
      const venue = await tx.venue.findFirst({
        where: { id: venueId, isActive: true, deletedAt: null }, select: { timezone: true },
      });
      if (!venue) return null;
      const court = await findCourt(tx, venueId, courtId);
      if (!court) return null;
      const pricingRules = await tx.pricingRule.findMany({
        where: { venueId, isActive: true, OR: [{ courtId: null }, { courtId }] }, orderBy: pricingRuleOrder,
      });
      return { court, timezone: venue.timezone, pricingRules };
    }),
    saveRate: (tx, courtId, data, exists) => exists
      ? tx.basePrice.update({ where: { courtId }, data })
      : tx.basePrice.create({ data: { ...data, courtId } }),
    createCoupon: (tx, data) => (tx || db()).coupon.create({ data }),
    updateCoupon: (tx, id, data) => tx.coupon.update({ where: { id }, data }),
    createRule: (tx, data) => tx.pricingRule.create({ data }),
    updateRule: (tx, id, data) => tx.pricingRule.update({ where: { id }, data }),
    deleteRule: (tx, id) => tx.pricingRule.delete({ where: { id } }),
  };
};
