import assert from 'node:assert/strict';
import { createHmac, randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import createApp from '../../src/app.js';
import { createBookingsRepository } from '../../src/modules/bookings/bookings.repository.js';
import { createPaymentsRepository } from '../../src/modules/payments/payments.repository.js';
import { createPaymentsService } from '../../src/modules/payments/payments.service.js';
import { createAdminOperationsFixture, dateOffset } from '../helpers/admin-operations-fixture.js';

const api = '/api/v1';
const couponCode = () => `PROMO-${randomUUID().toUpperCase()}`;
const auth = (call, actor) => call.auth(actor.token, { type: 'bearer' });
const keyed = (call, actor, key = randomUUID()) => auth(call, actor).set('Idempotency-Key', key);

test('checkout and walk-ins redeem coupons atomically and return typed eligibility errors', async (t) => {
  const fixture = await createAdminOperationsFixture();
  const other = await createAdminOperationsFixture({ app: fixture.app });
  t.after(async () => { await other.cleanUp(); await fixture.cleanUp(); });
  const { prisma, venue, today } = fixture;
  const court = await fixture.court('Discount Court');
  const customer = await fixture.person(null, 'customer_otp');
  const staff = await fixture.person('staff');
  const http = request(fixture.app);
  const base = `${api}/admin/venues/${venue.id}/bookings`;
  const makeCoupon = (data) => prisma.coupon.create({ data: {
    venueId: venue.id, code: couponCode(), discountType: 'percentage', discountValue: 100, ...data,
  } });
  const selection = (coupon, start = '11:00', slotDate = dateOffset(today, 1)) => ({
    venue_id: venue.id, court_ids: [court.id], slot_date: slotDate, slot_start_times: [start], coupon_code: coupon,
  });
  const preview = (coupon, actor, start) => {
    const call = http.post(`${api}/bookings/price-preview`).send(selection(coupon, start));
    return actor ? auth(call, actor) : call;
  };
  const hold = (coupon, start) => keyed(http.post(`${api}/bookings/hold`), customer).send(selection(coupon, start));
  const waive = (id) => auth(http.post(`${api}/bookings/${id}/waiver`), customer)
    .send({ time_acknowledged: true, policy_accepted: true }).expect(200);
  const confirm = (id) => auth(http.post(`${api}/bookings/${id}/initiate-payment`), customer).send({ use_wallet_credits: true });
  const error = (value) => ({ body }) => assert.equal(body.data.code, value);

  for (const code of ['MISSING', '@bad',
    (await makeCoupon({ isActive: false })).code,
    (await makeCoupon({ validUntil: new Date('2020-01-01T00:00:00Z') })).code,
    (await makeCoupon({ validFrom: new Date('2099-01-01T00:00:00Z') })).code,
    (await makeCoupon({ deletedAt: new Date() })).code,
    (await makeCoupon({ venueId: other.venue.id })).code,
    (await makeCoupon({ discountValue: 0 })).code,
  ]) await preview(code).expect(400).expect(error('COUPON_INVALID'));
  const freeSlot = await prisma.pricingRule.create({ data: {
    venueId: venue.id, courtId: court.id, name: 'Free slot', rule: {
      type: 'flash_sale', start_time: '16:00', end_time: '17:00', adjustment_type: 'percentage', value: -100,
    },
  } });
  await preview((await makeCoupon({})).code, undefined, '16:00').expect(400).expect(error('COUPON_INVALID'));
  await prisma.pricingRule.delete({ where: { id: freeSlot.id } });
  await hold('UNKNOWN', '11:00').expect(400).expect(error('COUPON_INVALID'));
  const free = await makeCoupon({});
  const unpaidPreview = (await preview(free.code.toLowerCase()).expect(200)).body.data;
  assert.equal(unpaidPreview.price_breakdown.coupon_discount, 500);
  assert.equal(unpaidPreview.coupon_check_pending, true);
  assert.equal((await preview(free.code, customer).expect(200)).body.data.coupon_check_pending, false);
  const holds = await Promise.all(['11:00', '12:00'].map(async (start) => (await hold(free.code, start).expect(201)).body.data.booking_id));
  await Promise.all(holds.map(waive));
  assert.equal(await prisma.couponUsage.count({ where: { couponId: free.id } }), 0);
  const outcomes = await Promise.all(holds.map(confirm));
  assert.deepEqual(outcomes.map(({ status }) => status).sort(), [200, 400]);
  const winner = holds[outcomes.findIndex(({ status }) => status === 200)];
  const loser = holds.find((id) => id !== winner);
  assert.equal(outcomes.find(({ status }) => status === 400).body.data.code, 'COUPON_LIMIT_REACHED');
  const usage = await prisma.couponUsage.findUniqueOrThrow({ where: { bookingId: winner } });
  assert.equal(usage.couponId, free.id);
  assert.equal(usage.userId, customer.user.id);
  assert.equal(usage.phone, customer.user.phone);
  assert.ok(usage.usedAt instanceof Date);
  await confirm(winner).expect(200).expect(({ body }) => assert.equal(body.data.type, 'already_confirmed'));
  await confirm(loser).expect(400).expect(error('COUPON_LIMIT_REACHED'));
  await hold(free.code, '13:00').expect(400).expect(error('COUPON_LIMIT_REACHED'));
  await preview(free.code, customer, '13:00').expect(400).expect(error('COUPON_LIMIT_REACHED'));
  await preview(free.code, undefined, '13:00').expect(200);
  assert.equal(await prisma.couponUsage.count({ where: { couponId: free.id } }), 1);

  const cashCoupon = await makeCoupon({ discountType: 'flat', discountValue: 150, maxUsesTotal: 1 });
  const phone = fixture.newPhone();
  const walkInSelection = { court_ids: [court.id], slot_date: today, slot_start_times: ['13:00'], coupon_code: cashCoupon.code };
  const walkIn = { ...walkInSelection, player_name: 'Walk In Customer', player_phone: phone.slice(3), amount_paid: 350, payment_method: 'cash' };
  await auth(http.post(`${base}/walk-in/price-preview`), staff).send({ ...walkInSelection, player_phone: phone }).expect(200)
    .expect(({ body }) => assert.equal(body.data.price_breakdown.total, 350));
  const key = randomUUID();
  const booking = (await keyed(http.post(`${base}/walk-in`), staff, key).send(walkIn).expect(201)).body.data;
  await keyed(http.post(`${base}/walk-in`), staff, key).send(walkIn).expect(200);
  await keyed(http.post(`${base}/walk-in`), staff, key).send({ ...walkIn, coupon_code: free.code }).expect(409).expect(error('IDEMPOTENCY_KEY_REUSED'));
  const cashUsage = await prisma.couponUsage.findUniqueOrThrow({ where: { bookingId: booking.id } });
  assert.equal(cashUsage.phone, phone);
  assert.equal(cashUsage.userId, (await prisma.user.findUniqueOrThrow({ where: { phone } })).id);
  assert.equal(await prisma.payment.count({ where: { bookingId: booking.id, amount: 350, gateway: 'cash' } }), 1);
  await preview(cashCoupon.code, undefined, '13:00').expect(400).expect(error('COUPON_LIMIT_REACHED'));
  await keyed(http.post(`${base}/block`), staff).send({ ...walkInSelection, reason: 'Block' }).expect(400);

  const walletCoupon = await makeCoupon({ discountType: 'flat', discountValue: 100 });
  await prisma.user.update({ where: { id: customer.user.id }, data: { walletCredits: 400 } });
  const walletId = (await hold(walletCoupon.code, '14:00').expect(201)).body.data.booking_id;
  await waive(walletId);
  await confirm(walletId).expect(200);
  assert.equal(await prisma.couponUsage.count({ where: { bookingId: walletId } }), 1);
  assert.equal(Number((await prisma.user.findUniqueOrThrow({ where: { id: customer.user.id } })).walletCredits), 0);

  const rollbackCoupon = await makeCoupon({});
  const rollbackId = (await hold(rollbackCoupon.code, '15:00').expect(201)).body.data.booking_id;
  await waive(rollbackId);
  const bookings = createBookingsRepository({ prisma, notificationPlanner: { async scheduleForBooking() { throw new Error('Injected failure'); } } });
  await assert.rejects(bookings.reservePayment({ bookingId: rollbackId, userId: customer.user.id, clock: () => new Date() }), /Injected failure/);
  assert.equal(await prisma.couponUsage.count({ where: { bookingId: rollbackId } }), 0);
  assert.equal(await prisma.payment.count({ where: { bookingId: rollbackId } }), 0);
  assert.equal((await prisma.booking.findUniqueOrThrow({ where: { id: rollbackId } })).status, 'pending_payment');
  await prisma.coupon.update({ where: { id: rollbackCoupon.id }, data: { isActive: false } });
  await confirm(rollbackId).expect(400).expect(error('COUPON_INVALID'));
});

test('Razorpay webhook and verify deliveries enforce a platform-wide cap across venues', async (t) => {
  const fixture = await createAdminOperationsFixture();
  const other = await createAdminOperationsFixture({ app: fixture.app });
  const { prisma } = fixture;
  const coupon = await prisma.coupon.create({ data: { code: couponCode(), discountType: 'flat', discountValue: 50, maxUsesTotal: 1 } });
  const eventId = `promo-${randomUUID()}`;
  t.after(async () => {
    await prisma.razorpayWebhookEvent.deleteMany({ where: { id: eventId } });
    await prisma.refund.deleteMany({ where: { payment: { booking: { couponId: coupon.id } } } });
    await other.cleanUp();
    await fixture.cleanUp();
    await prisma.coupon.delete({ where: { id: coupon.id } });
  });
  const bookings = createBookingsRepository({ prisma });
  const payments = createPaymentsRepository({ prisma });
  const clock = () => new Date();
  const checkoutSecret = 'pricing-checkout-secret';
  const observations = new Map();
  const service = createPaymentsService({ repository: payments, bookingRepository: bookings, clock, checkoutSecret, razorpay: {
    fetchPayment: async (id) => observations.get(id),
    fetchOrderPayments: async (id) => ({ items: [...observations.values()].filter((item) => item.order_id === id) }),
    fetchPaymentRefunds: async () => ({ items: [] }),
    createRefund: async () => { throw new Error('Keep the test refund in the retry ledger'); },
  } });
  const app = createApp({ configOverrides: { database: { enabled: true }, bookings: { taxRate: 0 } }, paymentsService: service });
  const http = request(app);
  const reservations = [];
  for (const item of [fixture, other]) {
    const person = await item.person(null, 'customer_otp');
    const court = await item.court('Gateway pricing court');
    await prisma.user.update({ where: { id: person.user.id }, data: { walletCredits: 100 } });
    const id = (await keyed(http.post(`${api}/bookings/hold`), person).send({ venue_id: item.venue.id,
      court_ids: [court.id], slot_date: dateOffset(item.today, 1), slot_start_times: ['11:00'], coupon_code: coupon.code,
    }).expect(201)).body.data.booking_id;
    await auth(http.post(`${api}/bookings/${id}/waiver`), person).send({ time_acknowledged: true, policy_accepted: true }).expect(200);
    const { payment } = await bookings.reservePayment({ bookingId: id, userId: person.user.id, useWalletCredits: true, clock });
    const orderId = `order_${payment.id.replaceAll('-', '')}`;
    const paymentId = orderId.replace('order_', 'pay_');
    await payments.attachOrder(payment.id, { id: orderId, amount: 35000, currency: 'INR', receipt: payment.receipt }, clock());
    observations.set(paymentId, { id: paymentId, order_id: orderId, status: 'captured', captured: true, currency: 'INR', amount: 35000, method: 'upi' });
    reservations.push({ id, person, payment, orderId, paymentId });
  }
  const verify = ({ person, payment, orderId, paymentId }) => auth(http.post(`${api}/payments/${payment.id}/verify`), person).send({
    razorpay_order_id: orderId, razorpay_payment_id: paymentId,
    razorpay_signature: createHmac('sha256', checkoutSecret).update(`${orderId}|${paymentId}`).digest('hex'),
  });
  const first = reservations[0];
  await service.enqueueWebhook({ id: eventId, eventType: 'payment.captured', event: { orderId: first.orderId, paymentId: first.paymentId } });
  const [, ...outcomes] = await Promise.all([service.run(), ...reservations.map(verify)]);
  assert.deepEqual(outcomes.map(({ status }) => status).sort(), [200, 400]);
  assert.equal(outcomes.find(({ status }) => status === 400).body.data.code, 'COUPON_LIMIT_REACHED');
  assert.ok((await prisma.razorpayWebhookEvent.findUniqueOrThrow({ where: { id: eventId } })).processedAt);
  const [usage] = await prisma.couponUsage.findMany({ where: { couponId: coupon.id } });
  assert.equal(await prisma.couponUsage.count({ where: { couponId: coupon.id } }), 1);
  const loser = reservations.find(({ id }) => id !== usage.bookingId);
  assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: loser.payment.id } })).appliedAt, null);
  assert.equal(await prisma.refund.count({ where: { paymentId: loser.payment.id, amount: 350 } }), 1);
  assert.equal(await prisma.walletTransaction.count({ where: { bookingId: loser.id, type: 'credit_issued', amount: 100 } }), 1);
  await verify(loser).expect(400);
  await auth(http.get(`${api}/payments/${loser.payment.id}`), loser.person).expect(200).expect(({ body }) => {
    assert.equal(body.data.coupon_rejection_code, 'COUPON_LIMIT_REACHED');
    assert.equal(body.data.refunds.length, 1);
  });
  await auth(http.get(`${api}/bookings/${loser.id}`), loser.person).expect(200).expect(({ body }) => {
    assert.equal(body.data.status, 'expired');
    assert.equal(body.data.coupon_rejection_code, 'COUPON_LIMIT_REACHED');
  });
  assert.equal(await prisma.refund.count({ where: { paymentId: loser.payment.id } }), 1);
});
