import { asyncHandler, BadRequestError } from '../../utils/api-error.js';
import { ApiResponse } from '../../utils/api-response.js';
import { uuid } from '../../validators/common.validator.js';

export const createPaymentsController = ({ paymentsService }) => ({
  getPaymentStatus: asyncHandler(async (req, res) => {
    const status = await paymentsService.getPaymentStatus({ id: req.validated.params.paymentId, userId: req.auth.subject });
    res.set('Cache-Control', 'no-store').json(ApiResponse.success(status));
  }),
  verifyPayment: asyncHandler(async (req, res) => {
    const status = await paymentsService.verifyPayment({
      id: req.validated.params.paymentId, userId: req.auth.subject, input: req.validated.body,
    });
    res.status(status.payment_status === 'success' ? 200 : 202).json(ApiResponse.success(status));
  }),
  requestRefund: asyncHandler(async (req, res) => {
    const requestKey = uuid.required().validate(req.get('Idempotency-Key'));
    if (requestKey.error) throw new BadRequestError('Supply a UUID Idempotency-Key', { code: 'INVALID_IDEMPOTENCY_KEY' });
    const result = await paymentsService.requestRefund({
      ...req.validated.params, userId: req.auth.subject, requestKey: requestKey.value, input: req.validated.body,
    });
    const { replay, ...refund } = result;
    res.status(replay ? 200 : 202).json(ApiResponse.success(refund));
    paymentsService.wake();
  }),
  getRefundStatus: asyncHandler(async (req, res) => {
    const status = await paymentsService.getRefundStatus({ ...req.validated.params, userId: req.auth.subject });
    res.set('Cache-Control', 'no-store').json(ApiResponse.success(status));
  }),
});
