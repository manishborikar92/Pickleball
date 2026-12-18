import { DiscountType } from '@prisma/client';
import Joi from 'joi';
import { BadRequestError } from '../../utils/api-error.js';

export const MAX_PRICE = 99999999.99; // NUMERIC(10,2)
export const couponCode = Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{3,50}$/).messages({
  'string.pattern.base': 'Use 3–50 letters, digits, underscores, or hyphens for the coupon code',
});

const fields = {
  code: couponCode,
  discount_type: Joi.string().valid(...Object.values(DiscountType)),
  discount_value: Joi.number().min(0.01).max(MAX_PRICE).custom((value, helpers) => (
    Math.round(value * 100) / 100 !== value ? helpers.error('number.precision', { limit: 2 }) : value
  )),
  max_uses_total: Joi.number().integer().positive().max(2147483647).allow(null),
  max_uses_per_phone: Joi.number().integer().positive().max(32767),
  valid_from: Joi.date().iso().allow(null),
  valid_until: Joi.date().iso().allow(null),
  is_active: Joi.boolean(),
};

export const couponPatchSchema = Joi.object(fields).min(1).required().prefs({ stripUnknown: false });
export const couponDefinitionSchema = couponPatchSchema.keys({
  code: fields.code.required(),
  discount_type: fields.discount_type.required(),
  discount_value: fields.discount_value.when('discount_type', {
    is: DiscountType.percentage, then: Joi.number().max(100),
  }).required(),
  valid_until: fields.valid_until.when('valid_from', {
    is: Joi.date().required(), then: Joi.date().greater(Joi.ref('valid_from')),
  }),
  max_uses_per_phone: fields.max_uses_per_phone.default(1),
  is_active: fields.is_active.default(true),
});

export const couponError = (code = 'COUPON_INVALID') => new BadRequestError(
  code === 'COUPON_LIMIT_REACHED'
    ? 'This promo code has reached its usage limit.'
    : 'This promo code is invalid or unavailable for this booking.',
  { code },
);

export const classifyCouponInput = (issues) => issues.some(({ path }) => path[0] === 'coupon_code')
  ? 'COUPON_INVALID' : undefined;

export const couponEligibility = async (db, { coupon, venueId, phone, userId, now }) => {
  const discountValue = Number(coupon?.discountValue);
  if (!coupon || !coupon.isActive || coupon.deletedAt || (coupon.venueId && coupon.venueId !== venueId)
    || (coupon.validFrom && coupon.validFrom > now) || (coupon.validUntil && coupon.validUntil < now)
    || !Number.isFinite(discountValue) || discountValue <= 0
    || (coupon.discountType === DiscountType.percentage && discountValue > 100)) {
    return 'COUPON_INVALID';
  }
  if (coupon.maxUsesTotal !== null && await db.couponUsage.count({ where: { couponId: coupon.id } }) >= coupon.maxUsesTotal) {
    return 'COUPON_LIMIT_REACHED';
  }
  if (phone && await db.couponUsage.count({ where: { couponId: coupon.id, ...(userId ? { OR: [{ phone }, { userId }] } : { phone }) } }) >= coupon.maxUsesPerPhone) {
    return 'COUPON_LIMIT_REACHED';
  }
  return null;
};
