import Joi from 'joi';
import { expectedRevision, calendarDate, localTime, paginationQuerySchema, uuid } from '../../validators/common.validator.js';

const strict = (fields) => Joi.object(fields).required().prefs({ stripUnknown: false });
export const venueAdminParams = Joi.object({ venueId: uuid.required() });
export const calendarItemParams = venueAdminParams.keys({ id: uuid.required() });
const weekdays = Joi.array().items(Joi.number().integer().min(0).max(6)).min(1).max(7).unique();
const duration = Joi.number().integer().valid(30, 60, 90, 120);
const scheduleFields = {
  day_of_week: weekdays,
  open_time: localTime,
  close_time: localTime,
  slot_duration_mins: duration,
  is_active: Joi.boolean(),
};

export const createScheduleSchema = strict({
  ...scheduleFields, court_id: uuid.required(),
  day_of_week: weekdays.required(), open_time: localTime.required(), close_time: localTime.required(),
  slot_duration_mins: duration.required(),
});
export const updateScheduleSchema = strict({ ...scheduleFields, expected_updated_at: expectedRevision }).min(2);

const exceptionType = Joi.string().valid('closed', 'modified_hours', 'blocked');
const exceptionFields = {
  court_id: uuid.allow(null),
  exception_date: calendarDate,
  exception_type: exceptionType,
  open_time: localTime,
  close_time: localTime,
  reason: Joi.string().trim().max(500).allow(null)
    .custom((value, helpers) => value.includes('\0') ? helpers.error('any.invalid') : value),
};

export const createExceptionSchema = strict({
  ...exceptionFields, exception_date: calendarDate.required(), exception_type: exceptionType.required(),
});
export const updateExceptionSchema = strict({ ...exceptionFields, expected_updated_at: expectedRevision }).min(2);

export const calendarListQuery = paginationQuerySchema.keys({
  from: calendarDate,
  to: calendarDate,
  court_id: uuid,
}).custom((value, helpers) => (
  value.from && value.to && value.from > value.to ? helpers.error('any.invalid') : value
)).prefs({ stripUnknown: false });
