import { BadRequestError, UnauthorizedError, asyncHandler } from '../../utils/api-error.js';
import { verifyWebhookSignature } from './razorpay.js';

const paymentEvents = new Set(['payment.captured', 'payment.failed', 'order.paid']);
const refundEvents = new Set(['refund.processed', 'refund.failed']);
const paymentId = /^pay_[A-Za-z0-9]{1,60}$/;
const orderId = /^order_[A-Za-z0-9]{1,58}$/;
const refundId = /^rfnd_[A-Za-z0-9]{1,59}$/;

function normalizeEvent(body) {
  const eventType = body?.event;
  if (refundEvents.has(eventType)) {
    const refund = body.payload?.refund?.entity;
    if (!refundId.test(refund?.id) || !paymentId.test(refund?.payment_id)) throw new BadRequestError('Invalid refund event');
    return { eventType, event: { paymentId: refund.payment_id, refundId: refund.id } };
  }
  if (paymentEvents.has(eventType)) {
    const payment = body.payload?.payment?.entity;
    const order = body.payload?.order?.entity;
    if (!paymentId.test(payment?.id)) throw new BadRequestError('Invalid payment event');
    // A shared account can also receive standalone payments from other products.
    if (eventType === 'payment.failed' && payment.order_id === null) return null;
    if (!orderId.test(payment.order_id)) throw new BadRequestError('Invalid payment order');
    const event = { paymentId: payment.id, orderId: payment.order_id };
    if (eventType === 'order.paid') {
      if (order?.id !== event.orderId || !Number.isSafeInteger(order.amount) || !/^[A-Z]{3}$/.test(order.currency)) {
        throw new BadRequestError('Invalid paid order event');
      }
      event.orderAmount = order.amount;
      event.orderCurrency = order.currency;
    }
    return { eventType, event };
  }
  return null;
}

export const createWebhookController = ({ paymentsService, secret }) => asyncHandler(async (req, res) => {
  const signature = req.get('X-Razorpay-Signature');
  if (!verifyWebhookSignature({ secret, rawBody: req.body, signature })) {
    throw new UnauthorizedError('Invalid webhook signature');
  }
  let body;
  try {
    body = JSON.parse(req.body.toString('utf8'));
  } catch {
    throw new BadRequestError('Invalid webhook body');
  }
  const delivery = normalizeEvent(body);
  if (!delivery) return res.sendStatus(204);
  const id = req.get('X-Razorpay-Event-Id');
  if (!id || !/^[A-Za-z0-9_-]{1,100}$/.test(id)) throw new BadRequestError('Invalid webhook event ID');

  await paymentsService.enqueueWebhook({ id, ...delivery });
  res.sendStatus(204);
  paymentsService.wake();
});
