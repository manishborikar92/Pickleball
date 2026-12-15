import { createHmac, timingSafeEqual } from 'node:crypto';

const BASE_URL = 'https://api.razorpay.com/v1';

export const toPaise = (amount) => Math.round(Number(amount) * 100);

const verifyHmac = (secret, message, signature) => {
  if (!secret || typeof signature !== 'string' || !/^[a-f\d]{64}$/i.test(signature)) return false;
  const expected = createHmac('sha256', secret).update(message).digest();
  return timingSafeEqual(expected, Buffer.from(signature, 'hex'));
};

export const verifyCheckoutSignature = ({ secret, orderId, paymentId, signature }) =>
  verifyHmac(secret, `${orderId}|${paymentId}`, signature);

export const verifyWebhookSignature = ({ secret, rawBody, signature }) =>
  Buffer.isBuffer(rawBody) && verifyHmac(secret, rawBody, signature);

export class RazorpayError extends Error {
  constructor(operation, status, { retryable, duplicate = false, unavailable = false } = {}) {
    super('Razorpay request failed');
    this.name = 'RazorpayError';
    this.operation = operation;
    this.status = status;
    this.retryable = retryable;
    this.duplicate = duplicate;
    this.unavailable = unavailable;
  }
}

export function createRazorpayClient({ keyId, keySecret, fetchImpl = fetch, timeoutMs = 5000 } = {}) {
  async function request(operation, path, { body, idempotencyKey } = {}) {
    if (!keyId || !keySecret) throw new RazorpayError(operation, 503, { retryable: true, unavailable: true });
    const headers = {
      Authorization: `Basic ${Buffer.from(`${keyId}:${keySecret}`).toString('base64')}`,
      Accept: 'application/json',
    };
    if (body) headers['Content-Type'] = 'application/json';
    if (idempotencyKey) headers['X-Refund-Idempotency'] = idempotencyKey;

    let response;
    let payload;
    try {
      response = await fetchImpl(`${BASE_URL}${path}`, {
        method: body ? 'POST' : 'GET',
        body: body && JSON.stringify(body),
        headers,
        redirect: 'error',
        signal: AbortSignal.timeout(timeoutMs),
      });
      payload = await response.json();
    } catch {
      throw new RazorpayError(operation, response?.status || 503, { retryable: true });
    }
    if (!response.ok) {
      const description = payload?.error?.description || '';
      const duplicate = /duplicate|already (?:been )?(?:processed|used|created)/i.test(description);
      const retryable = response.status >= 500 || [408, 409, 429].includes(response.status)
        || /another .* in progress/i.test(description);
      throw new RazorpayError(operation, response.status, { retryable, duplicate });
    }
    return payload;
  }

  const paymentPath = (id) => `/payments/${encodeURIComponent(id)}`;
  const orderPath = (id) => `/orders/${encodeURIComponent(id)}`;

  return {
    keyId,
    createOrder: ({ amount, currency, receipt }) => request('create_order', '/orders', {
      body: { amount, currency, receipt, partial_payment: false },
    }),
    findOrders: (receipt) => request('find_orders', `/orders?${new URLSearchParams({ receipt })}`),
    fetchOrder: (orderId) => request('fetch_order', orderPath(orderId)),
    fetchPayment: (paymentId) => request('fetch_payment', paymentPath(paymentId)),
    fetchOrderPayments: (orderId) => request('fetch_order_payments', `${orderPath(orderId)}/payments`),
    createRefund: ({ paymentId, amount, receipt, idempotencyKey }) => request('create_refund', `${paymentPath(paymentId)}/refund`, {
      body: { amount, receipt, speed: 'normal' }, idempotencyKey,
    }),
    fetchRefund: (paymentId, refundId) => request('fetch_refund', `${paymentPath(paymentId)}/refunds/${encodeURIComponent(refundId)}`),
    fetchPaymentRefunds: (paymentId, skip = 0) => request('fetch_refunds', `${paymentPath(paymentId)}/refunds?count=100&skip=${skip}`),
  };
}
