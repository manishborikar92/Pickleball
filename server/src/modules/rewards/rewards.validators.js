import Joi from 'joi';
import { expectedRevision } from '../../validators/common.validator.js';

import { PROBABILITY_SUM_TOLERANCE } from './rewards.constants.js';

const id = Joi.string().guid({ version: ['uuidv4'] }).required();

// Enum values mirror prisma/schema.prisma. System supports scratch_card as the sole mechanism type.
const SUPPORTED_MECHANISM_TYPES = ['scratch_card'];
const TRIGGER_EVENTS = ['booking_confirmed'];
const INSTANCE_STATUSES = ['pending', 'revealed', 'expired'];
const PRIZE_TYPES = ['no_prize', 'voucher'];

// A single entry of `config.prizes`. A voucher is an external offer (e.g. the
// venue's F&B stall) redeemed outside the booking flow: the label names the
// offer, `terms` carries any smallprint shown to the customer, and
// `validity_days` bounds redemption after reveal.
const prizeSchema = Joi.object({
  id: Joi.string().trim().min(1).max(50).required(),
  label: Joi.string().trim().min(1).max(255).required(),
  type: Joi.string().valid(...PRIZE_TYPES).required(),
  probability: Joi.number().greater(0).max(1).required(),
  terms: Joi.string().trim().max(500).when('type', {
    is: 'voucher',
    then: Joi.optional(),
    otherwise: Joi.forbidden(),
  }),
  validity_days: Joi.number().integer().min(1).max(365).when('type', {
    is: 'voucher',
    then: Joi.optional(),
    otherwise: Joi.forbidden(),
  }),
});

const validatePrizePool = (prizes, helpers) => {
  const ids = new Set(prizes.map((prize) => prize.id));
  if (ids.size !== prizes.length) {
    return helpers.error('any.custom', { message: 'prize ids must be unique' });
  }

  const sum = prizes.reduce((total, prize) => total + prize.probability, 0);
  if (Math.abs(sum - 1) > PROBABILITY_SUM_TOLERANCE) {
    return helpers.error('any.custom', {
      message: `prize probabilities must sum to exactly 1.0 (got ${sum})`,
    });
  }

  return prizes;
};

const configSchema = Joi.object({
  card_theme: Joi.string().trim().max(50).optional(),
  segment_count: Joi.number().integer().min(2).max(12).optional(),
  prizes: Joi.array().items(prizeSchema).min(1).max(20).required().custom(validatePrizePool),
}).messages({ 'any.custom': '{{#message}}' });

// POST venue reward management
export const createMechanismSchema = Joi.object({
  name: Joi.string().trim().min(1).max(255).required(),
  type: Joi.string().valid(...SUPPORTED_MECHANISM_TYPES).required(),
  trigger_event: Joi.string().valid(...TRIGGER_EVENTS).default('booking_confirmed'),
  instance_expiry_days: Joi.number().integer().min(1).max(365).default(7),
  is_active: Joi.boolean().default(false),
  valid_from: Joi.date().iso().optional(),
  valid_until: Joi.date().iso().optional(),
  config: configSchema.required(),
}).prefs({ stripUnknown: false });

// PATCH validates the entire prize pool when a configuration is supplied.
export const updateMechanismSchema = Joi.object({
  name: Joi.string().trim().min(1).max(255),
  instance_expiry_days: Joi.number().integer().min(1).max(365),
  is_active: Joi.boolean(),
  valid_from: Joi.date().iso().allow(null),
  valid_until: Joi.date().iso().allow(null),
  config: configSchema,
  expected_updated_at: expectedRevision,
}).min(2).prefs({ stripUnknown: false });

// GET /rewards/instances
export const myInstancesQuerySchema = Joi.object({
  booking_id: Joi.string().guid({ version: ['uuidv4'] }),
  page: Joi.number().integer().min(1).max(10000000).default(1),
  limit: Joi.number().integer().min(1).max(100).default(20),
  status: Joi.string().valid(...INSTANCE_STATUSES).optional(),
});

// GET venue reward management
export const moderationInstancesQuerySchema = Joi.object({
  search: Joi.string().trim().max(80),
  sort: Joi.string().valid('userName', 'expiresAt'),
  direction: Joi.string().valid('asc', 'desc'),
  status: Joi.string().valid(...INSTANCE_STATUSES).optional(),
  mechanism_id: Joi.string().guid({ version: ['uuidv4'] }).optional(),
  voucher_code: Joi.string().trim().uppercase().max(20).optional(),
  redeemed: Joi.boolean().optional(),
  limit: Joi.number().integer().min(1).max(100).default(20),
  page: Joi.number().integer().min(1).max(10000000).default(1),
}).prefs({ stripUnknown: false });

export const instanceIdParamsSchema = Joi.object({
  instanceId: id,
});

export const redeemVoucherSchema = Joi.object({
  note: Joi.string().trim().max(500).allow('').optional(),
});
