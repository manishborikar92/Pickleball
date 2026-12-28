import Joi from 'joi';
import { calendarDate, uuid } from '../../validators/common.validator.js';
import { bookingSelectionFields } from './bookings.validators.js';
import { calendarListQuery, venueAdminParams } from '../venues/admin-calendar.validators.js';
import { customerNameSchema } from '../users/users.validators.js';
import { couponCode } from '../venues/coupons.js';

const strict = (fields) => Joi.object(fields).required().prefs({ stripUnknown: false });
export const adminBookingListQuery = calendarListQuery.keys({
  group: Joi.string().valid('customer', 'booked_sessions', 'live_holds', 'active_blocks', 'released_blocks', 'past_blocks'),
  booking_type: Joi.string().valid('online', 'walk_in', 'admin_block'),
  status: Joi.string().valid('pending_payment', 'confirmed', 'expired', 'cancelled', 'walk_in', 'admin_block', 'completed'),
}).custom((query, helpers) => {
  const { group, booking_type: type, status } = query;
  if (group?.endsWith('_blocks') && (status || type)) return helpers.error('any.invalid');
  if (group && type === 'admin_block') return helpers.error('any.invalid');
  const statuses = {
    admin_block: ['admin_block', 'cancelled'],
    walk_in: ['walk_in', 'completed', 'cancelled'],
    online: ['pending_payment', 'confirmed', 'completed', 'expired', 'cancelled'],
  };
  if (type && status && !statuses[type].includes(status)) return helpers.error('any.invalid');
  if (group === 'live_holds' && (status || type === 'walk_in')) return helpers.error('any.invalid');
  if (group === 'booked_sessions' && status && !['confirmed', 'completed', 'walk_in'].includes(status)) return helpers.error('any.invalid');
  if (group && status === 'admin_block') return helpers.error('any.invalid');
  return query;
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
export const adminBookingParams = venueAdminParams.keys({ id: uuid.required() });
export const cancelAdminBookingSchema = strict({
  reason: Joi.string().trim().min(1).max(500)
    .custom((value, helpers) => value.includes('\0') ? helpers.error('any.invalid') : value).required(),
});
export const releaseAdminBlockSchema = Joi.object({}).prefs({ stripUnknown: false });
