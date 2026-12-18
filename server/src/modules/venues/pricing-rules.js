import Joi from 'joi';
import { localTime, uuid } from '../../validators/common.validator.js';
import { MAX_PRICE } from './coupons.js';

const days = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
export const pricingRuleOrder = [{ priority: 'desc' }, { createdAt: 'asc' }, { id: 'asc' }];

const ruleSchema = Joi.object({
  type: Joi.string().valid('time_modifier', 'court_modifier', 'flash_sale').required(),
  days: Joi.array().items(Joi.string().valid(...days)).min(1).unique().max(7),
  start_time: localTime.when('type', { is: 'flash_sale', then: localTime.required() }),
  end_time: Joi.alternatives().try(localTime, Joi.valid('24:00')),
  environment: Joi.string().valid('indoor', 'outdoor').when('type', {
    is: 'court_modifier', otherwise: Joi.forbidden(),
  }),
  adjustment_type: Joi.string().valid('flat', 'percentage').required(),
  value: Joi.number().strict().min(-MAX_PRICE).max(MAX_PRICE).invalid(0).required()
    .when('adjustment_type', { is: 'percentage', then: Joi.number().min(-100) })
    .when('type', { is: 'flash_sale', then: Joi.number().less(0) }),
}).rename('startTime', 'start_time').rename('endTime', 'end_time').rename('adjustmentType', 'adjustment_type')
  .and('start_time', 'end_time')
  .custom((rule, helpers) => {
    if (rule.start_time && rule.start_time >= rule.end_time) return helpers.error('any.invalid', { reason: 'End time must be later than start time' });
    if (rule.type === 'time_modifier' && !rule.start_time && !rule.days) return helpers.error('any.invalid', { reason: 'Select weekdays or a time window for a time modifier' });
    if (Math.round(rule.value * 100) / 100 !== rule.value) return helpers.error('any.invalid', { reason: 'Use at most two decimal places for an adjustment' });
    return rule;
  }).messages({ 'any.invalid': '{{#reason}}' });

const fields = {
  name: Joi.string().trim().min(1).max(255),
  court_id: uuid.allow(null),
  rule: ruleSchema,
  priority: Joi.number().integer().min(-32768).max(32767),
  is_active: Joi.boolean(),
};

export const pricingRulePatchSchema = Joi.object(fields).min(1).required().prefs({ stripUnknown: false });
export const pricingRuleCreateSchema = pricingRulePatchSchema.keys({
  name: fields.name.required(), rule: fields.rule.required(),
  priority: fields.priority.default(0), is_active: fields.is_active.default(true),
});
