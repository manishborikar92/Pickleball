import Joi from 'joi';
import { ConflictError } from '../../utils/api-error.js';
import { calendarDate, expectedRevision, localTime, uuid } from '../../validators/common.validator.js';

export const MAX_PRICE = 99999999.99; // NUMERIC(10,2)
const validAmount = (amount) => Number.isFinite(amount) && amount >= 0.01 && amount <= MAX_PRICE
  && Math.round(amount * 100) / 100 === amount;

export const baseRateSchema = Joi.object({
  amount: Joi.number().strict().required().custom((value, helpers) => (
    validAmount(value) ? value : helpers.error('any.invalid')
  )).messages({ 'any.invalid': 'Enter ₹0.01 to ₹99,999,999.99 with at most two decimal places.' }),
  expected_updated_at: expectedRevision.allow(null),
}).required().prefs({ stripUnknown: false });

export const pricingPreviewSchema = Joi.object({
  court_id: uuid.required(),
  slot_date: calendarDate.required(),
  slot_start_time: localTime.required(),
}).required().prefs({ stripUnknown: false });

export function baseRateStatus(rate) {
  if (!rate) return 'missing';
  return validAmount(Number(rate.amount)) ? 'valid' : 'invalid';
}

export function requireBaseRate(court) {
  if (baseRateStatus(court.basePrice) !== 'valid') {
    throw new ConflictError('The court needs a valid base rate before it can be booked.', {
      code: 'INVALID_PRICE_CONFIGURATION', court_id: court.id,
    });
  }
  return Number(court.basePrice.amount);
}
