import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import test from 'node:test';
import { createPaymentsService } from '../../src/modules/payments/payments.service.js';
import { RazorpayError } from '../../src/modules/payments/razorpay.js';

const now = new Date('2026-06-20T08:00:00Z');
const orderId = 'order_example123';
const providerId = 'pay_example123';
const localId = 'local-id';
const storedOrder = { id: orderId, receipt: 'booking-receipt', amount: 50000, currency: 'INR' };
const storedPayment = { id: providerId, order_id: orderId, amount: 50000, currency: 'INR', method: 'upi', status: 'captured', captured: true, amount_refunded: 0 };

function fixture({ initialStatus = 'initiated', razorpay = {}, refundRepository = {}, rejectPendingOrder } = {}) {
  const booking = { id: 'booking', status: 'pending_payment', expiresAt: new Date(now.getTime() + 600000), totalAmount: 500 };
  const local = { id: localId, bookingId: booking.id, booking, status: initialStatus, amount: 500, currency: 'INR',
    createdAt: now, receipt: storedOrder.receipt, razorpayOrderId: initialStatus === 'initiated' ? orderId : null, refunds: [] };
  const log = [];
  let claimed = false;
  const repository = {
    claimPayment() {
      if (claimed) return null;
      claimed = true;
      return now;
    },
    getPayment: async () => local,
    finishPayment: async () => {},
    findOwnedPayment: async ({ userId }) => userId === 'owner' ? local : null,
    findByOrderId: async () => local,
    attachOrder: async (_id, order) => { local.razorpayOrderId = order.id; local.status = 'initiated'; },
    recordFailedAttempt: async () => { log.push('attempt_failed'); },
    listDueWebhooks: async () => [{ id: 'delivery' }],
    claimWebhook: async () => now,
    getWebhook: async () => ({ eventType: 'payment.failed', event: { orderId, paymentId: providerId }, attempts: 1 }),
    finishWebhook: async ({ data }) => { if (data.processedAt) log.push('event_processed'); },
    listDueRefunds: async () => [],
    listDuePayments: async () => [],
    ...refundRepository,
  };
  const service = createPaymentsService({
    clock: () => now, checkoutSecret: 'test-only', repository,
    bookingRepository: {
      reservePayment: async () => ({ booking, payment: local, kind: 'gateway', existing: initialStatus === 'initiated' }),
      rejectPendingOrder: async (input) => {
        rejectPendingOrder(input);
        local.status = 'failed';
      },
      applyRazorpayCapture: async ({ capture, signature }) => {
        log.push({ captured: capture.id, signature });
        local.razorpayPaymentId = capture.id;
        local.status = 'success';
        local.appliedAt = now;
        booking.status = 'confirmed';
        return { booking, payment: local };
      },
    },
    razorpay: { keyId: 'rzp_test_example', fetchPayment: async () => storedPayment, ...razorpay },
  });
  return { service, log };
}

test('a timeout after order acceptance recovers the same receipt and provider order', async () => {
  let creates = 0;
  const { service } = fixture({ initialStatus: 'order_pending', razorpay: {
    findOrders: async (receipt) => {
      assert.equal(receipt, storedOrder.receipt);
      return { items: creates ? [storedOrder] : [] };
    },
    createOrder: async () => {
      creates += 1;
      throw new RazorpayError('create_order', 503, { retryable: true });
    },
  } });
  const response = await service.initiatePayment({ bookingId: 'booking', userId: 'owner' });
  assert.equal(response.type, 'razorpay');
  assert.equal(response.razorpay_order_id, orderId);
  assert.equal(creates, 1);
});

test('a definitive order rejection checks for an accepted receipt before releasing wallet credits', async () => {
  const attempts = [];
  const { service } = fixture({
    initialStatus: 'order_pending',
    razorpay: {
      findOrders: async () => { attempts.push('lookup'); return { items: [] }; },
      createOrder: async () => {
        attempts.push('create');
        throw new RazorpayError('create_order', 400, { retryable: false });
      },
    },
    rejectPendingOrder: (input) => {
      assert.deepEqual(input, { id: localId, bookingId: 'booking', leaseUntil: now });
      attempts.push('release');
    },
  });
  await assert.rejects(service.initiatePayment({ bookingId: 'booking', userId: 'owner' }),
    { details: { code: 'ORDER_CREATION_FAILED' } });
  assert.deepEqual(attempts, ['lookup', 'create', 'lookup', 'release']);
});

test('verification rejects an unknown owner, wrong signature and amount mismatch', async () => {
  const { service, log } = fixture({ razorpay: { fetchPayment: async () => ({ ...storedPayment, amount: 100 }) } });
  const signature = createHmac('sha256', 'test-only').update(`${orderId}|${providerId}`).digest('hex');
  const input = { razorpay_order_id: orderId, razorpay_payment_id: providerId, razorpay_signature: signature };
  await assert.rejects(service.verifyPayment({ id: localId, userId: 'other', input }), { statusCode: 404 });
  await assert.rejects(service.verifyPayment({ id: localId, userId: 'owner', input: { ...input, razorpay_signature: '0'.repeat(64) } }),
    { details: { code: 'INVALID_PAYMENT_SIGNATURE' } });
  await assert.rejects(service.verifyPayment({ id: localId, userId: 'owner', input }), { details: { code: 'PAYMENT_MISMATCH' } });
  assert.deepEqual(log, []);
});

test('authorization stays pending and only a trusted current capture confirms', async () => {
  let observed = { ...storedPayment, status: 'authorized', captured: false };
  const { service, log } = fixture({ razorpay: { fetchPayment: async () => observed } });
  const signature = createHmac('sha256', 'test-only').update(`${orderId}|${providerId}`).digest('hex');
  const proof = { razorpay_order_id: orderId, razorpay_payment_id: providerId, razorpay_signature: signature };
  assert.equal((await service.verifyPayment({ id: localId, userId: 'owner', input: proof })).booking_status, 'pending_payment');
  assert.deepEqual(log, []);
  observed = storedPayment;
  await service.run();
  assert.deepEqual(log, [{ captured: providerId, signature: undefined }, 'event_processed']);
  const result = await service.verifyPayment({ id: localId, userId: 'owner', input: proof });
  assert.equal(result.booking_status, 'confirmed');
  assert.equal(log.at(-1).signature, signature);
});

test('a lost refund response recovers the accepted refund without a second provider request', async () => {
  const refund = { id: 'local-refund', paymentId: localId, razorpayPaymentId: providerId,
    receipt: 'rf-refund-fixture', requestKey: 'fixture-refund-key', amount: 125, attempts: 1 };
  const accepted = { id: 'rfnd_fixture', payment_id: providerId, receipt: refund.receipt, amount: 12500,
    currency: 'INR', status: 'processed' };
  const requested = [];
  const scheduled = [];
  const recorded = [];
  const { service } = fixture({
    refundRepository: {
      listDueWebhooks: async () => [],
      listDueRefunds: async () => [{ id: refund.id }],
      claimRefund: async () => now,
      getRefund: async () => refund,
      finishRefund: async ({ data }) => { scheduled.push(data); },
      applyRefund: async ({ observed, expectedId }) => {
        assert.equal(expectedId, refund.id);
        recorded.push(observed);
      },
    },
    razorpay: {
      fetchPaymentRefunds: async () => ({ items: requested.length ? [accepted] : [] }),
      createRefund: async (input) => {
        requested.push(input);
        throw new RazorpayError('create_refund', 503, { retryable: true });
      },
    },
  });
  await service.run();
  assert.ok(scheduled[0].nextAttemptAt > now);
  await service.run();
  assert.deepEqual(requested, [{ paymentId: providerId, amount: 12500, receipt: refund.receipt, idempotencyKey: refund.requestKey }]);
  assert.deepEqual(recorded, [{ id: accepted.id, paymentId: providerId, receipt: refund.receipt,
    amount: 12500, currency: 'INR', status: 'processed' }]);
});

test('a stored failed-refund delivery reconciles the provider failure without submitting a new refund', async () => {
  const failed = { id: 'rfnd_fixture', payment_id: providerId, receipt: 'rf-refund-fixture', amount: 12500,
    currency: 'INR', status: 'failed' };
  const recorded = [];
  const { service, log } = fixture({
    refundRepository: {
      getWebhook: async () => ({ eventType: 'refund.failed', event: { refundId: failed.id, paymentId: providerId }, attempts: 1 }),
      applyRefund: async ({ observed }) => { recorded.push(observed); },
    },
    razorpay: {
      fetchRefund: async (paymentId, refundId) => {
        assert.equal(paymentId, providerId);
        assert.equal(refundId, failed.id);
        return failed;
      },
      createRefund: async () => { throw Error('A failed webhook must not create a refund'); },
    },
  });
  await service.run();
  assert.deepEqual(recorded, [{ id: failed.id, paymentId: providerId, receipt: failed.receipt,
    amount: 12500, currency: 'INR', status: 'failed' }]);
  assert.equal(log.at(-1), 'event_processed');
});
