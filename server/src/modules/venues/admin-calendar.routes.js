import { Router } from 'express';
import { authenticate } from '../../middleware/authenticate.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { asyncHandler } from '../../utils/api-error.js';
import { ApiResponse } from '../../utils/api-response.js';
import {
  calendarItemParams, calendarListQuery, createExceptionSchema, createScheduleSchema,
  updateExceptionSchema, updateScheduleSchema, venueAdminParams,
} from './admin-calendar.validators.js';

export const createAdminCalendarRouter = ({
  service, requireVenuePermission, authMiddleware = authenticate(),
}) => {
  const router = Router({ mergeParams: true });
  const authorize = (schema = venueAdminParams) => [
    authMiddleware,
    validate(schema, 'params'),
    requireVenuePermission({ permission: 'edit_schedule', venueResolver: (req) => req.validated.params.venueId }),
  ];
  const input = (req) => ({
    ...req.validated.params, input: req.validated.body, query: req.validated.query,
    actorId: req.auth.subject, requestId: req.id,
  });
  const schedule = (status) => asyncHandler(async (req, res) => {
    const result = await service.saveSchedule(input(req));
    res.status(status).json(ApiResponse.success(result));
  });
  const exception = (status) => asyncHandler(async (req, res) => {
    const result = await service.changeException({ ...input(req), remove: status === 204 });
    if (status === 204) return res.status(status).end();
    return res.status(status).json(ApiResponse.success(result));
  });

  router.get('/schedules', ...authorize(), asyncHandler(async (req, res) => {
    res.json(ApiResponse.success(await service.listSchedules(input(req))));
  }));
  router.post('/schedules', ...authorize(), validate(createScheduleSchema), schedule(201));
  router.patch('/schedules/:id', ...authorize(calendarItemParams), validate(updateScheduleSchema), schedule(200));
  router.get('/exceptions', ...authorize(), validate(calendarListQuery, 'query'), asyncHandler(async (req, res) => {
    const { rows, pagination } = await service.listExceptions(input(req));
    res.json(ApiResponse.paginated(rows, pagination));
  }));
  router.post('/exceptions', ...authorize(), validate(createExceptionSchema), exception(201));
  router.patch('/exceptions/:id', ...authorize(calendarItemParams), validate(updateExceptionSchema), exception(200));
  router.delete('/exceptions/:id', ...authorize(calendarItemParams), exception(204));
  return router;
};
