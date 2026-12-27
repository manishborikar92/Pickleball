import { getPrisma } from '../../lib/prisma.js';
import { buildPagination } from '../../utils/pagination.js';
import { withVenueCalendarLock } from './venue-calendar-lock.js';
import { pricingRuleOrder } from './pricing-rules.js';

const couponsAt = (venueId) => ({ venueId, deletedAt: null });
const couponOrder = [{ createdAt: 'desc' }, { id: 'asc' }];

export const createAdminPricingRepository = ({ prisma } = {}) => {
  const db = () => prisma || getPrisma();
  const list = (modelName, where, orderBy, query) => db().$transaction(async tx => {
    const model = tx[modelName];
    const total = await model.count({ where });
    const { skip, limit, pagination } = buildPagination(query, total, { clamp: true });
    const rows = await model.findMany({ where, orderBy, skip, take: limit });
    return { rows, pagination };
  }, { isolationLevel: 'RepeatableRead' });

  return {
    withVenue: (venueId, work) => withVenueCalendarLock({ db: db(), venueId, edit: true }, work),
    findVenue: (venueId, tx) => (tx || db()).venue.findFirst({ where: { id: venueId, deletedAt: null }, select: { id: true, isActive: true } }),
    listCoupons: (venueId, query) => list('coupon', couponsAt(venueId), couponOrder, query),
    listRules: (venueId, query) => list('pricingRule', { venueId }, pricingRuleOrder, query),
    findCoupon: (tx, venueId, id) => tx.coupon.findFirst({ where: { ...couponsAt(venueId), id } }),
    findRule: (tx, venueId, id) => tx.pricingRule.findFirst({ where: { id, venueId } }),
    findCourt: (tx, venueId, id) => tx.court.findFirst({ where: { id, venueId, deletedAt: null }, select: { id: true } }),
    createCoupon: (tx, data) => (tx || db()).coupon.create({ data }),
    updateCoupon: (tx, id, data) => tx.coupon.update({ where: { id }, data }),
    createRule: (tx, data) => tx.pricingRule.create({ data }),
    updateRule: (tx, id, data) => tx.pricingRule.update({ where: { id }, data }),
  };
};
