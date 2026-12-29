import Joi from 'joi';
import { calendarDate, uuid } from '../../validators/common.validator.js';
import { bookingSelectionFields } from './bookings.validators.js';
import { calendarListQuery, venueAdminParams } from '../venues/admin-calendar.validators.js';
import { customerNameSchema } from '../users/users.validators.js';
import { couponCode } from '../venues/coupons.js';

const strict = (fields) => Joi.object(fields).required().prefs({ stripUnknown: false });
export const adminBookingListQuery = calendarListQuery.keys({
  group: Joi.string().valid('booked_sessions', 'live_holds'),
  booking_type: Joi.string().valid('online', 'walk_in'),
  status: Joi.string().valid('pending_payment', 'confirmed', 'expired', 'cancelled', 'walk_in', 'completed'),
}).custom((query, helpers) => {
  const { group, booking_type: type, status } = query;
  const statuses = {
    walk_in: ['walk_in', 'completed', 'cancelled'],
    online: ['pending_payment', 'confirmed', 'completed', 'expired', 'cancelled'],
  };
  if (type && status && !statuses[type].includes(status)) return helpers.error('any.invalid');
  if (group === 'live_holds' && (status || type === 'walk_in')) return helpers.error('any.invalid');
  if (group === 'booked_sessions' && status && !['confirmed', 'completed', 'walk_in'].includes(status)) return helpers.error('any.invalid');
  return query;
});
export const adminAvailabilityQuery = strict({
  date: calendarDate.required(),
  kind: Joi.string().valid('walk_in').required(),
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
export const adminRequestKey = uuid.required();
export const adminBookingParams = venueAdminParams.keys({ id: uuid.required() });
export const cancelAdminBookingSchema = strict({
  reason: Joi.string().trim().min(1).max(500)
    .custom((value, helpers) => value.includes('\0') ? helpers.error('any.invalid') : value).required(),
});
