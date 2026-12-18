import { ApiResponse } from '../../utils/api-response.js';
import { asyncHandler, BadRequestError } from '../../utils/api-error.js';
import { uuid } from '../../validators/common.validator.js';

const requestContext = (req) => ({
  requestId: req.id,
  ipAddress: req.ip,
  userAgent: req.get('user-agent') || null,
});

export const createBookingsController = ({ bookingsService, paymentsService }) => ({
  pricePreview: asyncHandler(async (req, res) => {
    if (req.validated.body.coupon_code) res.set('Cache-Control', 'no-store');
    const result = await bookingsService.pricePreview({
      input: req.validated.body,
      ...(req.auth?.subject ? { userId: req.auth.subject } : {}),
      requestContext: requestContext(req),
    });
    res.json(ApiResponse.success(result, 'Price preview calculated'));
  }),

  createHold: asyncHandler(async (req, res) => {
    const requestKey = uuid.validate(req.get('Idempotency-Key'));
    if (requestKey.error) throw new BadRequestError('Supply a UUID Idempotency-Key', { code: 'INVALID_IDEMPOTENCY_KEY' });
    const result = await bookingsService.createHold({
      userId: req.auth.subject,
      input: req.validated.body,
      requestContext: requestContext(req),
      requestKey: requestKey.value,
    });
    const { replay, ...hold } = result;
    res.status(replay ? 200 : 201).json(ApiResponse.success(hold, 'Booking hold created'));
  }),

  acceptWaiver: asyncHandler(async (req, res) => {
    const result = await bookingsService.acceptWaiver({
      userId: req.auth.subject,
      bookingId: req.validated.params.bookingId,
      input: req.validated.body,
      requestContext: requestContext(req),
    });
    res.json(ApiResponse.success(result, 'Waiver accepted'));
  }),

  initiatePayment: asyncHandler(async (req, res) => {
    const result = await paymentsService.initiatePayment({
      userId: req.auth.subject,
      bookingId: req.validated.params.bookingId,
      input: req.validated.body,
      requestContext: requestContext(req),
    });
    res.status(['order_pending', 'payment_pending'].includes(result.type) ? 202 : 200)
      .json(ApiResponse.success(result, 'Payment initiated'));
  }),

  getBooking: asyncHandler(async (req, res) => {
    const result = await bookingsService.getBooking({
      userId: req.auth.subject,
      bookingId: req.validated.params.bookingId,
    });
    res.json(ApiResponse.success(result));
  }),
});
