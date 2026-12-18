import Joi from 'joi';
import { calendarDate, uuid } from '../../validators/common.validator.js';
import { bookingSelectionFields } from './bookings.validators.js';
import { calendarListQuery } from '../venues/admin-calendar.validators.js';
import { customerNameSchema } from '../users/users.validators.js';
import { couponCode } from '../venues/coupons.js';

const strict = (fields) => Joi.object(fields).required().prefs({ stripUnknown: false });
export const adminBookingListQuery = calendarListQuery.keys({
  status: Joi.string().valid('pending_payment', 'confirmed', 'expired', 'cancelled', 'walk_in', 'admin_block', 'completed'),
});
export const adminAvailabilityQuery = strict({
  date: calendarDate.required(),
  kind: Joi.string().valid('walk_in', 'admin_block').required(),
});
const playerPhone = Joi.string().trim().min(10).max(20).pattern(/^\+?[\d ()-]+$/);
export const walkInPreviewSchema = strict({ ...bookingSelectionFields, player_phone: playerPhone, coupon_code: couponCode });
export const createWalkInSchema = strict({
  ...bookingSelectionFields,
  player_name: customerNameSchema.required(),
  player_phone: playerPhone.required(),
  coupon_code: couponCode,
  payment_method: Joi.string().valid('cash').required(),
  amount_paid: Joi.number().precision(2).strict().min(0).max(99999999.99).required(),
  notes: Joi.string().trim().max(500),
});
export const createAdminBlockSchema = strict({
  ...bookingSelectionFields,
  reason: Joi.string().trim().max(500).required(),
});
export const adminRequestKey = uuid.required();
