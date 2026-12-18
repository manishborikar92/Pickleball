import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../../middleware/authenticate.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { ADMIN_ROLES } from '../../shared/auth-constants.js';
import { uuid, paginationQuerySchema } from '../../validators/common.validator.js';
import { asyncHandler } from '../../utils/api-error.js';
import { ApiResponse } from '../../utils/api-response.js';

const venue = Joi.object({ venueId: uuid.required() });
const item = venue.keys({ id: uuid.required() });
export const accountQuery = paginationQuerySchema.keys({ role: Joi.string().valid(...ADMIN_ROLES), status: Joi.string().valid('invited', 'invitation_expired', 'invitation_revoked', 'withdrawn', 'active', 'locked', 'suspended') });
export const accountPatch = Joi.object({ name: Joi.string().trim().replace(/\s+/g, ' ').min(2).max(255), email: Joi.string().trim().lowercase().email().max(255), role: Joi.string().valid(...ADMIN_ROLES) }).min(1).required().prefs({ stripUnknown: false });
export const suspensionBody = Joi.object({ reason: Joi.string().trim().min(1).max(500).required() }).required().prefs({ stripUnknown: false });

export function createAdminAccountsRouter({ service, authMiddleware = authenticate() }) {
  const router = Router({ mergeParams: true });
  const context = (req) => ({ ...req.validated.params, principal: req.auth, input: req.validated.body, query: req.validated.query, requestId: req.id });
  const base = [authMiddleware, (_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); }];
  router.get('/accounts', ...base, validate(venue, 'params'), validate(accountQuery, 'query'), asyncHandler(async (req, res) => {
    const { rows, pagination } = await service.list(context(req));
    res.json(ApiResponse.paginated(rows, pagination));
  }));
  const mutate = (operation, status = 200) => asyncHandler(async (req, res) => {
    const result = await service.mutate({ ...context(req), operation });
    if (status === 204) return res.status(204).end();
    res.status(result.queued && operation === 'force-password-reset' ? 202 : status).json(ApiResponse.success(result.account));
  });
  router.patch('/accounts/:id', ...base, validate(item, 'params'), validate(accountPatch), mutate('update'));
  router.post('/accounts/:id/suspend', ...base, validate(item, 'params'), validate(suspensionBody), mutate('suspend'));
  for (const operation of ['activate', 'unlock', 'force-password-reset']) {
    router.post(`/accounts/:id/${operation}`, ...base, validate(item, 'params'), mutate(operation));
  }
  router.delete('/accounts/:id/invitation/link', ...base, validate(item, 'params'), mutate('revoke-invitation', 204));
  router.delete('/accounts/:id/invitation', ...base, validate(item, 'params'), mutate('withdraw-invitation', 204));
  return router;
}
