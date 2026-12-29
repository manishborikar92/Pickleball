import { Router } from 'express';
import Joi from 'joi';
import { authenticate } from '../../middleware/authenticate.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { Permissions } from '../../shared/auth-constants.js';
import { expectedRevision, paginationQuerySchema } from '../../validators/common.validator.js';
import { asyncHandler } from '../../utils/api-error.js';
import { ApiResponse } from '../../utils/api-response.js';
import { calendarItemParams, venueAdminParams } from './admin-calendar.validators.js';
import { courtAdminParams } from './admin-courts.validators.js';
import { baseRateSchema, pricingPreviewSchema } from './base-prices.js';
import { couponDefinitionSchema, couponPatchSchema } from './coupons.js';
import { pricingRuleCreateSchema, pricingRulePatchSchema } from './pricing-rules.js';

const pricingPage = paginationQuerySchema.keys({ page: Joi.number().integer().min(1).max(999999).default(1) })
  .prefs({ stripUnknown: false });

export const createAdminPricingRouter = ({ service, requireVenuePermission }) => {
  const router = Router({ mergeParams: true });
  const auth = authenticate();
  const permission = requireVenuePermission({
    permission: Permissions.EDIT_PRICING, venueResolver: (req) => req.validated.params.venueId,
  });
  const authorize = (params = venueAdminParams) => [auth, validate(params, 'params'), permission];

  router.get('/base-rates', ...authorize(), asyncHandler(async (req, res) => {
    const rates = await service.listRates(req.validated.params);
    res.set('Cache-Control', 'no-store').json(ApiResponse.success(rates));
  }));
  router.put('/base-rates/:courtId', ...authorize(courtAdminParams), validate(baseRateSchema), asyncHandler(async (req, res) => {
    const { created, rate } = await service.saveRate({
      ...req.validated.params, input: req.validated.body, principal: req.auth, requestId: req.id,
    });
    res.set('Cache-Control', 'no-store').status(created ? 201 : 200).json(ApiResponse.success(rate));
  }));
  router.get('/pricing-preview', ...authorize(), validate(pricingPreviewSchema, 'query'), asyncHandler(async (req, res) => {
    const preview = await service.preview({ ...req.validated.params, query: req.validated.query });
    res.set('Cache-Control', 'no-store').json(ApiResponse.success(preview));
  }));

  for (const [path, list, save, createSchema, patchSchema] of [
    ['/coupons', service.listCoupons, service.saveCoupon, couponDefinitionSchema, couponPatchSchema],
    ['/pricing-rules', service.listRules, service.saveRule, pricingRuleCreateSchema, pricingRulePatchSchema],
  ]) {
    const write = (status) => asyncHandler(async (req, res) => {
      const result = await save({ ...req.validated.params, input: req.validated.body, principal: req.auth, requestId: req.id });
      res.set('Cache-Control', 'no-store').status(status).json(ApiResponse.success(result));
    });
    router.get(path, ...authorize(), validate(pricingPage, 'query'), asyncHandler(async (req, res) => {
      const { rows, pagination } = await list({ ...req.validated.params, query: req.validated.query });
      res.set('Cache-Control', 'no-store').json(ApiResponse.paginated(rows, pagination));
    }));
    router.post(path, ...authorize(), validate(createSchema), write(201));
    router.patch(`${path}/:id`, ...authorize(calendarItemParams), validate(patchSchema.keys({ expected_updated_at: expectedRevision }).min(2)), write(200));
  }
  const revisionQuery = Joi.object({ expected_updated_at: expectedRevision }).prefs({ stripUnknown: false });
  router.delete('/pricing-rules/:id', ...authorize(calendarItemParams), validate(revisionQuery, 'query'), asyncHandler(async (req, res) => {
    await service.deleteRule({
      ...req.validated.params, expected: req.validated.query.expected_updated_at, principal: req.auth, requestId: req.id,
    });
    res.set('Cache-Control', 'no-store').status(204).end();
  }));
  return router;
};
