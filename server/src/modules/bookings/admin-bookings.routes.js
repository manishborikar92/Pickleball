import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler, BadRequestError } from '../../utils/api-error.js';
import { ApiResponse } from '../../utils/api-response.js';
import { Permissions } from '../../shared/auth-constants.js';
import { venueAdminParams } from '../venues/admin-calendar.validators.js';
import { classifyCouponInput } from '../venues/coupons.js';
import {
  adminAvailabilityQuery, adminBookingListQuery, adminBookingParams, adminRequestKey,
  cancelAdminBookingSchema, createWalkInSchema, walkInPreviewSchema,
} from './admin-bookings.validators.js';

export const createAdminBookingsRouter = ({
  bookingsService, requireVenuePermission, authMiddleware = authenticate(),
}) => {
  const router = Router({ mergeParams: true });
  const base = [authMiddleware, validate(venueAdminParams, 'params')];
  const can = (permission) => requireVenuePermission({
    permission, venueResolver: (req) => req.validated.params.venueId,
  });
  const canWalkIn = can(Permissions.WALK_IN_ENTRY);
  const canManage = can(Permissions.MANAGE_BOOKINGS);
  const canCredit = can(Permissions.ISSUE_CREDITS);
  const requestKey = (req) => {
    const key = adminRequestKey.validate(req.get('Idempotency-Key'));
    if (key.error) throw new BadRequestError('Supply a UUID Idempotency-Key header', { code: 'INVALID_IDEMPOTENCY_KEY' });
    return key.value;
  };
  const createWalkIn = asyncHandler(async (req, res) => {
    const result = await bookingsService.createWalkIn({
      ...req.validated.params, input: req.validated.body, actorId: req.auth.subject, principal: req.auth,
      requestId: req.id, requestKey: requestKey(req),
    });
    res.status(result.replay ? 200 : 201).json(ApiResponse.success(result.booking));
  });

  router.get('/overview', ...base, canManage, asyncHandler(async (req, res) => {
    res.json(ApiResponse.success(await bookingsService.getAdminOverview(req.validated.params)));
  }));
  router.get('/bookings', ...base, canManage, validate(adminBookingListQuery, 'query'), asyncHandler(async (req, res) => {
    const { rows, pagination } = await bookingsService.listAdminBookings({
      ...req.validated.params, query: req.validated.query, principal: req.auth,
    });
    res.json(ApiResponse.paginated(rows, pagination));
  }));
  router.get('/bookings/availability', ...base, canWalkIn, validate(adminAvailabilityQuery, 'query'),
    asyncHandler(async (req, res) => {
      const availability = await bookingsService.getWalkInAvailability({ ...req.validated.params, date: req.validated.query.date });
      res.json(ApiResponse.success(availability));
    }),
  );
  router.post('/bookings/walk-in/price-preview', ...base, canWalkIn, validate(walkInPreviewSchema, 'body', classifyCouponInput),
    asyncHandler(async (req, res) => {
      res.json(ApiResponse.success(await bookingsService.previewWalkIn({ ...req.validated.params, input: req.validated.body })));
    }),
  );
  router.post('/bookings/walk-in', ...base, canWalkIn, validate(createWalkInSchema, 'body', classifyCouponInput), createWalkIn);
  router.post('/bookings/:id/cancel', authMiddleware, validate(adminBookingParams, 'params'), canManage, canCredit,
    validate(cancelAdminBookingSchema), asyncHandler(async (req, res) => {
      res.json(ApiResponse.success(await bookingsService.cancelAdminBooking({
        ...req.validated.params, principal: req.auth, requestId: req.id,
        requestKey: requestKey(req), reason: req.validated.body.reason,
      })));
    }));
  return router;
};
