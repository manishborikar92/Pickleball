import Joi from 'joi';

import { NotificationStatus, NotificationType } from './notifications.constants.js';

export const updateSettingsSchema = Joi.object({
  reminders_enabled: Joi.boolean(),
  review_requests_enabled: Joi.boolean(),
}).or('reminders_enabled', 'review_requests_enabled').messages({
  'object.missing': 'At least one of reminders_enabled or review_requests_enabled must be provided',
}).prefs({ stripUnknown: false });

/** GET /notifications?status=&type=&page=&limit= */
export const logQuerySchema = Joi.object({
  status: Joi.string().valid(...Object.values(NotificationStatus)),
  type: Joi.string().valid(...Object.values(NotificationType)),
  page: Joi.number().integer().min(1).max(10000000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
}).prefs({ stripUnknown: false });
