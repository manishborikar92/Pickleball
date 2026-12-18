import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../../middleware/authenticate.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { normalizeIndianPhone } from '../auth/auth.utils.js';
import { uuid, paginationQuerySchema } from '../../validators/common.validator.js';
import { asyncHandler, BadRequestError } from '../../utils/api-error.js';
import { ApiResponse } from '../../utils/api-response.js';
import { myBookingsQuerySchema } from './users.validators.js';

const venue = Joi.object({ venueId: uuid.required() });
const item = venue.keys({ id: uuid.required() });
const phone = Joi.string().trim().max(25).pattern(/^[+\d\s()-]+$/).custom((value, helpers) => normalizeIndianPhone(value) || helpers.error('any.invalid')).required();
export const searchQuery = Joi.object({ phone }).required();
export const creditBody = Joi.object({ amount: Joi.number().min(0.01).max(99999999.99).custom((value, helpers) => Math.round(value * 100) / 100 === value ? value : helpers.error('number.precision', { limit: 2 })).required(), reason: Joi.string().trim().min(1).max(500).required(), booking_id: uuid }).required().prefs({ stripUnknown: false });
export const phoneChallengeBody = Joi.object({ phone }).required().prefs({ stripUnknown: false });
export const phoneUpdateBody = phoneChallengeBody.keys({ challenge_id: uuid.required(), otp: Joi.string().pattern(/^\d{6}$/).required() });

export function createAdminUsersRouter({ service, authMiddleware = authenticate() }) {
  const router = Router({ mergeParams: true });
  const context = (req) => ({ ...req.validated.params, principal: req.auth, input: req.validated.body, query: req.validated.query, requestId: req.id });
  const base = [authMiddleware, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }];
  router.get('/users', ...base, validate(venue, 'params'), validate(searchQuery, 'query'), asyncHandler(async (req, res) => res.json(ApiResponse.success(await service.lookup(context(req))))));
  for (const operation of ['bookings', 'rewards', 'wallet']) {
    router.get(`/users/:id/${operation}`, ...base, validate(item, 'params'), validate(operation === 'bookings' ? myBookingsQuerySchema : paginationQuerySchema, 'query'), asyncHandler(async (req, res) => {
      const { rows, pagination, balance, currency } = await service[operation](context(req));
      res.json(ApiResponse.paginated(rows, pagination, 'Success', operation === 'wallet' ? { balance, currency } : {}));
    }));
  }
  router.post('/users/:id/credits', ...base, validate(item, 'params'), validate(creditBody), asyncHandler(async (req, res) => {
    const key = uuid.required().validate(req.get('Idempotency-Key'));
    if (key.error) throw new BadRequestError('Supply a UUID Idempotency-Key', { code: 'INVALID_IDEMPOTENCY_KEY' });
    const result = await service.credits({ ...context(req), requestKey: key.value });
    res.status(result.replay ? 200 : 201).json(ApiResponse.success(result.entry));
  }));
  router.post('/users/:id/phone-verification', ...base, validate(item, 'params'), validate(phoneChallengeBody), asyncHandler(async (req, res) => res.status(202).json(ApiResponse.success(await service.initiatePhoneChange(context(req))))));
  router.patch('/users/:id/phone', ...base, validate(item, 'params'), validate(phoneUpdateBody), asyncHandler(async (req, res) => res.json(ApiResponse.success(await service.updatePhone(context(req))))));
  return router;
}
