import Joi from 'joi';
import { uuid } from '../../validators/common.validator.js';
import { venueAdminParams } from './admin-calendar.validators.js';

export const courtAdminParams = venueAdminParams.keys({ courtId: uuid.required() });

const courtText = Joi.string().trim().min(1).custom((value, helpers) => (
  value.includes('\0') ? helpers.error('any.invalid') : value
));

export const courtPatchSchema = Joi.object({
  name: courtText.max(100),
  surface_type: courtText.max(50).allow(null),
  status: Joi.string().valid('active', 'maintenance', 'offline'),
  expected_updated_at: Joi.string().pattern(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/).custom((value, helpers) => {
    const parsed = new Date(value);
    return Number.isFinite(parsed.getTime()) && parsed.toISOString() === value ? value : helpers.error('any.invalid');
  }).required(),
}).or('name', 'surface_type', 'status').required().prefs({ stripUnknown: false });
