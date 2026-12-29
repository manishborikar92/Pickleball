import { auditConfiguration, nextRevision, requireManagementPermission } from '../../shared/admin-management.js';
import { Permissions } from '../../shared/auth-constants.js';
import { BadRequestError, ConflictError, NotFoundError } from '../../utils/api-error.js';
import { baseRateStatus } from './base-prices.js';
import { couponDefinitionSchema } from './coupons.js';

const couponFields = (coupon) => ({
  code: coupon.code,
  discount_type: coupon.discountType, discount_value: Number(coupon.discountValue),
  max_uses_total: coupon.maxUsesTotal, max_uses_per_phone: coupon.maxUsesPerPhone,
  valid_from: coupon.validFrom, valid_until: coupon.validUntil,
  is_active: coupon.isActive,
});
const couponView = (coupon) => ({
  id: coupon.id, venue_id: coupon.venueId, ...couponFields(coupon), created_at: coupon.createdAt, updated_at: coupon.updatedAt,
});

const ruleView = (row) => ({
  id: row.id, venue_id: row.venueId, court_id: row.courtId,
  name: row.name, rule: row.rule, priority: row.priority,
  is_active: row.isActive, created_at: row.createdAt, updated_at: row.updatedAt,
});

const couponData = (input) => {
  const { error, value } = couponDefinitionSchema.validate(input, { abortEarly: false });
  if (error) throw new BadRequestError('Validation failed', {
    errors: error.details.map(({ path, message, type }) => ({ path: path.join('.'), message, type })),
  });
  return {
    code: value.code, discountType: value.discount_type, discountValue: value.discount_value,
    maxUsesTotal: value.max_uses_total ?? null, maxUsesPerPhone: value.max_uses_per_phone,
    validFrom: value.valid_from ?? null, validUntil: value.valid_until ?? null, isActive: value.is_active,
  };
};

const rateView = (court) => ({
  court_id: court.id, court_name: court.name, court_status: court.status, environment: court.environment,
  rate_status: baseRateStatus(court.basePrice),
  amount: court.basePrice && Number.isFinite(Number(court.basePrice.amount)) ? Number(court.basePrice.amount) : null,
  updated_at: court.basePrice?.updatedAt ?? null,
});

export const createAdminPricingService = ({ repository, pricingService }) => {
  const assertVenue = async (venueId, tx, active = true) => {
    const venue = await repository.findVenue(venueId, tx);
    if (!venue || (active && !venue.isActive)) throw new NotFoundError('Venue not found', { code: 'VENUE_NOT_FOUND' });
  };

  const saveCoupon = async ({ tx, venueId, id, input }) => {
    const { expected_updated_at: expected, ...fields } = input;
    let definition = fields;
    let updatedAt;
    if (id) {
      const existing = await repository.findCoupon(tx, venueId, id);
      if (!existing) throw new NotFoundError('Coupon not found');
      updatedAt = nextRevision(existing, expected);
      if (fields.is_active === false && Object.keys(fields).length === 1) {
        return couponView(await repository.updateCoupon(tx, id, { isActive: false, updatedAt }));
      }
      definition = { ...couponFields(existing), ...fields };
    }
    const data = couponData(definition);
    try {
      const coupon = id ? await repository.updateCoupon(tx, id, { ...data, updatedAt })
        : await repository.createCoupon(tx, { ...data, venueId });
      return couponView(coupon);
    } catch (error) {
      if (error.code === 'P2002') throw new ConflictError('A coupon with this code already exists', { code: 'DUPLICATE_COUPON' });
      throw error;
    }
  };

  const withRule = (context, work) => repository.withVenue(context.venueId, async (tx) => {
    const { venueId, id, principal } = context;
    await requireManagementPermission(tx, principal, venueId, Permissions.EDIT_PRICING);
    const current = id && await repository.findRule(tx, venueId, id);
    if (id && !current) throw new NotFoundError('Pricing rule not found');
    return work(tx, current);
  });

  return {
    async listRates({ venueId }) {
      const venue = await repository.listRates(venueId);
      if (!venue) throw new NotFoundError('Venue not found', { code: 'VENUE_NOT_FOUND' });
      return venue.courts.map(rateView);
    },
    saveRate(context) {
      const { venueId, courtId, input } = context;
      return repository.withVenue(venueId, async (tx) => {
        await requireManagementPermission(tx, context.principal, venueId, Permissions.EDIT_PRICING);
        const court = await repository.findCourt(tx, venueId, courtId);
        if (!court) throw new NotFoundError('Court not found');
        const current = court.basePrice;
        const updatedAt = nextRevision(current, input.expected_updated_at);
        const basePrice = await repository.saveRate(tx, courtId, { amount: input.amount, updatedAt }, Boolean(current));
        await auditConfiguration(tx, context, current ? 'base_price:update' : 'base_price:create', basePrice.id, {
          court_id: courtId, previous_amount: current ? Number(current.amount) : null, amount: input.amount,
        });
        return { created: !current, rate: rateView({ ...court, basePrice }) };
      });
    },
    async preview({ venueId, query }) {
      const { court_id, slot_date, slot_start_time } = query;
      const context = await repository.previewContext(venueId, court_id);
      if (!context) throw new NotFoundError('Court not found');
      const { court, pricingRules, timezone } = context;
      const price = pricingService.previewUnit({ court, pricingRules, slotDate: slot_date, slotStartTime: slot_start_time });
      return { court_id, slot_date, slot_start_time, timezone, ...price };
    },
    async provisionCoupon({ venueId = null, input }) {
      if (venueId) await assertVenue(venueId, undefined, false);
      return saveCoupon({ venueId, input });
    },
    async listCoupons({ venueId, query }) {
      await assertVenue(venueId);
      const result = await repository.listCoupons(venueId, query);
      return { ...result, rows: result.rows.map(couponView) };
    },
    saveCoupon(context) {
      return repository.withVenue(context.venueId, async (tx) => {
        await requireManagementPermission(tx, context.principal, context.venueId, Permissions.EDIT_PRICING);
        const saved = await saveCoupon({ ...context, tx });
        await auditConfiguration(tx, context, context.id ? 'coupon:update' : 'coupon:create', saved.id);
        return saved;
      });
    },
    async listRules({ venueId, query }) {
      await assertVenue(venueId);
      const result = await repository.listRules(venueId, query);
      return { ...result, rows: result.rows.map(ruleView) };
    },
    saveRule(context) {
      const { venueId, id, input } = context;
      return withRule(context, async (tx, current) => {
        if (input.court_id && !await repository.findCourt(tx, venueId, input.court_id)) {
          throw new BadRequestError('Choose a court at this venue', {
            errors: [{ path: 'court_id', message: 'Choose a court at this venue', type: 'court.venue' }],
          });
        }
        const row = { name: input.name, courtId: input.court_id, rule: input.rule, priority: input.priority, isActive: input.is_active };
        if (current) row.updatedAt = nextRevision(current, input.expected_updated_at);
        const saved = id ? await repository.updateRule(tx, id, row) : await repository.createRule(tx, { ...row, venueId });
        await auditConfiguration(tx, context, id ? 'pricing_rule:update' : 'pricing_rule:create', saved.id);
        return ruleView(saved);
      });
    },
    deleteRule(context) {
      return withRule(context, async (tx, current) => {
        nextRevision(current, context.expected);
        await repository.deleteRule(tx, current.id);
        await auditConfiguration(tx, context, 'pricing_rule:delete', current.id, {
          previous: ruleView(current),
        });
      });
    },
  };
};
