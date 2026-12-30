import { CourtStatus } from '@prisma/client';
import Joi from 'joi';
import { uuid, expectedRevision } from '../../validators/common.validator.js';
import { venueAdminParams } from './admin-calendar.validators.js';

export const courtAdminParams = venueAdminParams.keys({ courtId: uuid.required() });

const courtText = Joi.string().trim().min(1).custom((value, helpers) => (
  value.includes('\0') ? helpers.error('any.invalid') : value
));

export const courtPatchSchema = Joi.object({
  name: courtText.max(100),
  surface_type: courtText.max(50).allow(null),
  status: Joi.string().valid(...Object.values(CourtStatus)),
  expected_updated_at: expectedRevision,
}).or('name', 'surface_type', 'status').required().prefs({ stripUnknown: false });
