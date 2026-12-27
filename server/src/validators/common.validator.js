import Joi from 'joi';
import { isCalendarDate } from '../modules/bookings/booking-time.js';

export const uuid = Joi.string().guid({ version: ['uuidv4'] }).lowercase();
export const calendarDate = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}$/).custom((value, helpers) => (
  isCalendarDate(value) ? value : helpers.error('any.invalid')
));
export const localTime = Joi.string().pattern(/^(?:[01]\d|2[0-3]):[0-5]\d$/);

export const paginationQuerySchema = Joi.object({
  page: Joi.number().integer().min(1).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
});

export const expectedRevision = Joi.string().pattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/).custom((value, helpers) => {
  const parsed = new Date(value);
  return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value ? value : helpers.error('any.invalid');
}).required();
