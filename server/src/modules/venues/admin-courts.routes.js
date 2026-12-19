import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { Permissions } from '../../shared/auth-constants.js';
import { asyncHandler } from '../../utils/api-error.js';
import { ApiResponse } from '../../utils/api-response.js';
import { venueAdminParams } from './admin-calendar.validators.js';
import { courtAdminParams, courtPatchSchema } from './admin-courts.validators.js';

export const createAdminCourtsRouter = ({ service, requireVenuePermission }) => {
  const router = Router({ mergeParams: true });
  const authorize = (schema) => [authenticate(), validate(schema, 'params'), requireVenuePermission({
    permission: Permissions.MANAGE_COURTS, venueResolver: (req) => req.validated.params.venueId,
  })];

  router.get('/courts', ...authorize(venueAdminParams), asyncHandler(async (req, res) => {
    const courts = await service.listCourts(req.validated.params);
    res.set('Cache-Control', 'no-store').json(ApiResponse.success(courts));
  }));
  router.patch('/courts/:courtId', ...authorize(courtAdminParams), validate(courtPatchSchema), asyncHandler(async (req, res) => {
    const court = await service.updateCourt({
      ...req.validated.params, input: req.validated.body, principal: req.auth, requestId: req.id,
    });
    res.set('Cache-Control', 'no-store').json(ApiResponse.success(court));
  }));
  return router;
};
