import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import createApp from '../../src/app.js';
import { createBookingsRouter } from '../../src/modules/bookings/bookings.routes.js';
import { createPaymentsRouter, createRefundsRouter } from '../../src/modules/payments/payments.routes.js';
import { NotFoundError } from '../../src/utils/api-error.js';

const bookingId = '44444444-4444-4444-8444-444444444444';
const userId = '33333333-3333-4333-8333-333333333333';
const otherId = '22222222-2222-4222-8222-222222222222';
const paymentId = '55555555-5555-4555-8555-555555555555';
const refundId = '66666666-6666-4666-8666-666666666666';
const api = '/api/v1';
const secret = 'independent-test-webhook-secret';
const proof = { razorpay_order_id: 'order_example', razorpay_payment_id: 'pay_example', razorpay_signature: 'a'.repeat(64) };

function fixture({ admin = false, paymentsService = {}, bookingsService = {} } = {}) {
  const authMiddleware = (req, res, next) => {
    if (req.headers.authorization !== 'Bearer test') return res.sendStatus(401);
    req.auth = { subject: req.get('Test-Other') ? otherId : userId, authMethod: admin ? 'admin_password' : 'customer_otp' };
    next();
  };
  const onboardingMiddleware = (req, res, next) => req.get('Test-Onboarded') === 'no' ? res.sendStatus(403) : next();
  const app = createApp({
    paymentsService, webhookSecret: secret,
    configureRoutes(router) {
      router.use('/payments', createPaymentsRouter({ paymentsService, authMiddleware, onboardingMiddleware }));
      router.use('/admin/venues/:venueId', createRefundsRouter({ paymentsService, authMiddleware }));
      router.use('/bookings', createBookingsRouter({ bookingsService, paymentsService, authMiddleware, onboardingMiddleware }));
    },
  });
  return request(app);
}

test('the owner can initiate, verify and obtain status through the authenticated API', async () => {
  const calls = [];
  const http = fixture({ paymentsService: {
    initiatePayment({ bookingId, userId, input }) {
      calls.push({ bookingId, userId, input });
      return { type: 'order_pending' };
    },
    async verifyPayment({ id, userId, input }) {
      calls.push({ id, userId, input });
      return { payment_status: 'initiated' };
    },
    async getPaymentStatus({ id, userId: actor }) {
      if (actor !== userId) throw new NotFoundError('Payment not found');
      return { payment_id: id, payment_status: 'success' };
    },
  } });
  const status = `${api}/payments/${paymentId}`;
  await http.post(`${api}/bookings/${bookingId}/initiate-payment`).auth('test', { type: 'bearer' })
    .send({ use_wallet_credits: true }).expect(202);
  await http.post(`${status}/verify`).send(proof).expect(401);
  const invalidSignature = await http.post(`${status}/verify`).auth('test', { type: 'bearer' })
    .send({ ...proof, razorpay_signature: 'do-not-echo-this-signature' }).expect(400);
  assert.doesNotMatch(invalidSignature.text, /do-not-echo-this-signature/);
  await http.post(`${status}/verify`).auth('test', { type: 'bearer' }).send({ ...proof, merchant: 'other' }).expect(400);
  await http.post(`${status}/verify`).auth('test', { type: 'bearer' }).send(proof).expect(202);
  await http.get(status).auth('test', { type: 'bearer' }).set('Test-Onboarded', 'no').expect(403);
  await http.get(status).auth('test', { type: 'bearer' }).set('Test-Other', 'yes').expect(404);
  await http.get(status).auth('test', { type: 'bearer' }).expect('Cache-Control', 'no-store').expect(200);
  assert.deepEqual(calls, [
    { bookingId, userId, input: { use_wallet_credits: true } },
    { id: paymentId, userId, input: proof },
  ]);
});

test('Razorpay signs raw bytes and receives acknowledgement only after the event is stored', async () => {
  const saved = [];
  let failPersist = false;
  const http = fixture({ paymentsService: {
    async enqueueWebhook(delivery) {
      if (failPersist) throw new Error('Database unavailable');
      if (!saved.some((item) => item.id === delivery.id)) saved.push(delivery);
    },
    wake() { assert.equal(saved.length, 1); },
  } });
  const raw = '{ "event": "payment.captured",\n "payload": {"payment":{"entity":{"id":"pay_example","order_id":"order_example","email":"private@example.com"}}}}';
  const signature = createHmac('sha256', secret).update(raw).digest('hex');
  const deliver = (body, id = 'event_1') => http.post(`${api}/payments/webhooks/razorpay`)
    .set('Content-Type', 'application/json').set('X-Razorpay-Signature', signature).set('X-Razorpay-Event-Id', id).send(body);
  await deliver(raw.replace(' ', '')).expect(401);
  await deliver(raw).expect(204);
  await deliver(raw).expect(204);
  assert.deepEqual(saved, [{ id: 'event_1', eventType: 'payment.captured', event: { paymentId: 'pay_example', orderId: 'order_example' } }]);
  failPersist = true;
  await deliver(raw, 'event_2').expect(500);
});

test('refund endpoints require an admin password session, a UUID key, and integer paise', async () => {
  const path = `${api}/admin/venues/${bookingId}/payments/${paymentId}/refunds`;
  const data = { amount_minor: 1250, reason: 'Unallocated capture' };
  await fixture().post(path).auth('test', { type: 'bearer' }).set('Idempotency-Key', otherId).send(data).expect(403);
  const http = fixture({ admin: true, paymentsService: {
    async requestRefund({ venueId, requestKey, input }) {
      assert.equal(venueId, bookingId);
      assert.equal(requestKey, otherId);
      assert.deepEqual(input, data);
      return { refund_id: refundId, replay: false, status: 'queued' };
    },
    async getRefundStatus({ refundId: id }) { return { refund_id: id, status: 'processed' }; },
    wake() {},
  } });
  await http.post(path).auth('test', { type: 'bearer' }).send(data).expect(400);
  await http.post(path).auth('test', { type: 'bearer' }).set('Idempotency-Key', otherId).send({ ...data, amount_minor: 0.15 }).expect(400);
  await http.post(path).auth('test', { type: 'bearer' }).set('Idempotency-Key', otherId).send(data).expect(202);
  await http.get(`${path}/${refundId}`).auth('test', { type: 'bearer' }).expect(200);
});
