import Joi from 'joi';
import { uuid } from '../../validators/common.validator.js';

export const paymentIdParamsSchema = Joi.object({ paymentId: uuid.required() });
export const refundPaymentParamsSchema = Joi.object({ venueId: uuid.required(), paymentId: uuid.required() });
export const refundIdParamsSchema = refundPaymentParamsSchema.keys({ refundId: uuid.required() });
export const checkoutVerifySchema = Joi.object({
  razorpay_order_id: Joi.string().pattern(/^order_[A-Za-z0-9]{1,58}$/).required(),
  razorpay_payment_id: Joi.string().pattern(/^pay_[A-Za-z0-9]{1,60}$/).required(),
  razorpay_signature: Joi.string().pattern(/^[a-f0-9]{64}$/i)
    .messages({ 'string.pattern.base': 'Invalid Checkout signature format' }).required(),
}).prefs({ stripUnknown: false, convert: false });
export const refundBodySchema = Joi.object({
  amount_minor: Joi.number().integer().min(100).max(9999999999).optional(),
  reason: Joi.string().trim().min(5).max(255).required(),
}).prefs({ stripUnknown: false });
