import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createRazorpayClient, RazorpayError, toPaise, verifyCheckoutSignature, verifyWebhookSignature } from '../../src/modules/payments/razorpay.js';

test('checkout and webhook signatures use independent secrets and exact input', () => {
  const sign = (secret, body) => createHmac('sha256', secret).update(body).digest('hex');
  const rawBody = Buffer.from('{"event": "order.paid"}');
  const input = { secret: 'checkout-test-key', orderId: 'order_1', paymentId: 'pay_1' };
  assert.equal(verifyCheckoutSignature({ ...input, signature: sign(input.secret, 'order_1|pay_1') }), true);
  assert.equal(verifyCheckoutSignature({ ...input, signature: sign(input.secret, 'order_2|pay_1') }), false);
  const signed = sign('webhook-test-secret', rawBody);
  assert.equal(verifyWebhookSignature({ secret: 'webhook-test-secret', rawBody, signature: signed }), true);
  assert.equal(verifyWebhookSignature({ secret: input.secret, rawBody, signature: signed }), false);
  assert.equal(verifyWebhookSignature({ secret: 'webhook-test-secret', rawBody: Buffer.from('{"event":"order.paid"}'), signature: signed }), false);
  assert.equal(verifyWebhookSignature({ secret: 'webhook-test-secret', rawBody, signature: 'xyz' }), false);
  assert.equal(toPaise('499.75'), 49975);
});

test('order lookup and normal refund use the documented REST inputs', async () => {
  const calls = [];
  const client = createRazorpayClient({ keyId: 'rzp_test_example', keySecret: 'test-only', fetchImpl: async (url, options) => {
    calls.push({ url: new URL(url), options });
    return Response.json({ items: [] });
  } });
  await client.createOrder({ receipt: 'booking-1', amount: 50000, currency: 'INR' });
  await client.findOrders('booking-1');
  await client.createRefund({ paymentId: 'pay_example', amount: 1250, receipt: 'rf-example', idempotencyKey: 'stable-refund-key' });
  assert.deepEqual(JSON.parse(calls[0].options.body), { receipt: 'booking-1', amount: 50000, currency: 'INR', partial_payment: false });
  assert.equal(calls[1].url.searchParams.get('receipt'), 'booking-1');
  assert.equal(calls[2].url.pathname, '/v1/payments/pay_example/refund');
  assert.equal(calls[2].options.headers['X-Refund-Idempotency'], 'stable-refund-key');
  assert.deepEqual(JSON.parse(calls[2].options.body), { receipt: 'rf-example', amount: 1250, speed: 'normal' });
});

test('a lost response stays retryable and a duplicate order is recognizable', async () => {
  const disconnected = createRazorpayClient({ keyId: 'rzp_test_example', keySecret: 'test-only', fetchImpl: async () => { throw Error('private upstream error'); } });
  await assert.rejects(disconnected.fetchPayment('pay_example'), (error) => error instanceof RazorpayError
    && error.retryable && !error.message.includes('private'));
  const client = createRazorpayClient({ keyId: 'rzp_test_example', keySecret: 'test-only', fetchImpl: async () =>
    Response.json({ error: { description: 'Duplicate request. This request has already been processed.' } }, { status: 400 }) });
  await assert.rejects(client.createOrder({ amount: 100, receipt: 'booking-1', currency: 'INR' }), { duplicate: true, status: 400 });
});
