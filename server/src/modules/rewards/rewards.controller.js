import { ApiResponse } from '../../utils/api-response.js';
import { asyncHandler } from '../../utils/api-error.js';

const context = req => ({
  venueId: req.validated.params.venueId, principal: req.auth, requestId: req.id, userId: req.auth.subject,
});

export const createRewardsController = ({ rewardsService }) => ({
  // ── Customer ──────────────────────────────────────────────────────────

  getMyInstances: asyncHandler(async (req, res) => {
    const result = await rewardsService.getUserInstances({
      userId: req.auth.subject,
      status: req.validated.query.status,
      page: req.validated.query.page,
      limit: req.validated.query.limit,
      ...(req.validated.query.booking_id && { bookingId: req.validated.query.booking_id }),
    });
    res.json(ApiResponse.paginated(result.data, result.pagination));
  }),

  getInstance: asyncHandler(async (req, res) => {
    const result = await rewardsService.getInstance({
      userId: req.auth.subject,
      instanceId: req.validated.params.instanceId,
    });
    res.json(ApiResponse.success(result));
  }),

  revealInstance: asyncHandler(async (req, res) => {
    const result = await rewardsService.revealInstance({
      userId: req.auth.subject,
      instanceId: req.validated.params.instanceId,
    });
    res.json(ApiResponse.success(result, 'Reward revealed'));
  }),

  // ── Mechanism management (edit_pricing) ──────────────────────────────

  getVenueMechanisms: asyncHandler(async (req, res) => {
    const result = await rewardsService.getVenueMechanisms({
      venueId: req.validated.params.venueId,
    });
    res.json(ApiResponse.success(result));
  }),

  createMechanism: asyncHandler(async (req, res) => {
    const result = await rewardsService.createMechanism({
      ...context(req),
      input: req.validated.body,
    });
    res.status(201).json(ApiResponse.success(result, 'Reward mechanism created'));
  }),

  updateMechanism: asyncHandler(async (req, res) => {
    const result = await rewardsService.updateMechanism({
      ...context(req),
      mechanismId: req.validated.params.id,
      input: req.validated.body,
    });
    res.json(ApiResponse.success(result, 'Reward mechanism updated'));
  }),

  // ── Instance moderation (manage_bookings) ────────────────────────────

  getModerationInstances: asyncHandler(async (req, res) => {
    const result = await rewardsService.getModerationInstances({
      venueId: req.validated.params.venueId,
      status: req.validated.query.status,
      search: req.validated.query.search,
      sort: req.validated.query.sort,
      direction: req.validated.query.direction,
      mechanismId: req.validated.query.mechanism_id,
      voucherCode: req.validated.query.voucher_code,
      redeemed: req.validated.query.redeemed,
      page: req.validated.query.page,
      limit: req.validated.query.limit,
    });
    res.json(ApiResponse.paginated(result.data, result.pagination, 'Reward instances retrieved'));
  }),

  expireInstance: asyncHandler(async (req, res) => {
    const result = await rewardsService.expireInstanceManually({
      ...context(req),
      instanceId: req.validated.params.id,
    });
    res.json(ApiResponse.success(result, 'Reward expired'));
  }),

  redeemVoucher: asyncHandler(async (req, res) => {
    const result = await rewardsService.redeemVoucher({
      ...context(req),
      instanceId: req.validated.params.id,
      note: req.validated.body.note,
    });
    res.json(ApiResponse.success(result, 'Voucher redeemed'));
  }),
});
