import Joi from 'joi';
import { calendarDate, localTime, uuid } from '../../validators/common.validator.js';

const id = uuid.required();

export const bookingSelectionFields = {
  court_ids: Joi.array().items(id).min(1).max(8).unique().required(),
  slot_date: calendarDate.required(),
  slot_start_times: Joi.array().items(localTime.required()).min(1).max(12).unique().required(),
};

export const bookingSelectionSchema = Joi.object({
  venue_id: id,
  ...bookingSelectionFields,
  coupon_code: Joi.string().trim().uppercase().pattern(/^[A-Z0-9_-]{3,50}$/).optional(),
});

export const bookingParamsSchema = Joi.object({
  bookingId: id,
});

export const waiverSchema = Joi.object({
  time_acknowledged: Joi.boolean().valid(true).required(),
  policy_accepted: Joi.boolean().valid(true).required(),
});

export const initiatePaymentSchema = Joi.object({
  use_wallet_credits: Joi.boolean().default(false),
});
