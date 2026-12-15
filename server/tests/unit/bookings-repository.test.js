import assert from 'node:assert/strict';
import { randomInt } from 'node:crypto';
import test from 'node:test';
import { getPrisma } from '../../src/lib/prisma.js';
import { createBookingsRepository } from '../../src/modules/bookings/bookings.repository.js';
import { createPaymentsRepository } from '../../src/modules/payments/payments.repository.js';

async function fixture(t) {
  const prisma = getPrisma();
  const time = (s) => new Date(`1970-01-01T${s}:00Z`);
  const user = await prisma.user.create({ data: { name: 'Payment DB fixture', phone: `+9198${randomInt(10000000, 99999999)}`, walletCredits: 400 } });
  const venue = await prisma.venue.create({ data: { name: 'Payment DB fixture', slug: user.id, address: 'Test', city: 'Test', timezone: 'UTC', rolloverTime: time('07:00') } });
  const court = await prisma.court.create({ data: { name: 'Test court', venueId: venue.id, environment: 'outdoor' } });
  const bookingRepo = createBookingsRepository({ prisma });
  const payments = createPaymentsRepository({ prisma });
  const now = new Date('2026-06-20T08:00:00Z');
  const clock = () => now;
  const eventId = `test-${user.id}`;

  t.after(async () => {
    await prisma.razorpayWebhookEvent.deleteMany({ where: { id: eventId } });
    await prisma.refund.deleteMany({ where: { payment: { booking: { userId: user.id } } } });
    await prisma.walletTransaction.deleteMany({ where: { userId: user.id } });
    await prisma.booking.deleteMany({ where: { userId: user.id } });
    await prisma.court.delete({ where: { id: court.id } });
    await prisma.venue.delete({ where: { id: venue.id } });
    await prisma.user.delete({ where: { id: user.id } });
  });

  async function hold(start, end, expiresAt = new Date(now.getTime() + 600000), waiverAccepted = true) {
    const slotDate = new Date('2026-06-21T00:00:00Z');
    const booking = await prisma.booking.create({ data: {
      venueId: venue.id, userId: user.id, slotDate, sessionStartTime: time(start), sessionEndTime: time(end),
      sessionDurationMins: 60, courtCount: 1, slotUnitCount: 1, baseAmount: 500, totalAmount: 500, expiresAt, waiverAccepted,
    } });
    await prisma.bookingSlot.create({ data: { bookingId: booking.id, courtId: court.id, slotDate, slotStartTime: time(start),
      slotEndTime: time(end), unitPrice: 500, status: 'pending_payment' } });
    return booking;
  }

  async function attach(local) {
    const ref = local.id.replaceAll('-', '');
    const orderId = `order_${ref}`;
    const order = { id: orderId, receipt: local.receipt, amount: Number(local.amount) * 100, currency: 'INR' };
    assert.equal((await payments.attachOrder(local.id, order, now)).count, 1);
    return { id: `pay_${ref}`, orderId, currency: order.currency, method: 'upi', amount: order.amount, refundedAmount: 0 };
  }

  const reserve = (booking) => bookingRepo.reservePayment({ userId: user.id, bookingId: booking.id, useWalletCredits: true, clock });
  return { prisma, bookingRepo, payments, user, now, clock, eventId, hold, attach, reserve };
}

test('PostgreSQL serializes booking capture, wallet debits, and webhook and refund duplicates', async (t) => {
  const { prisma, bookingRepo, payments, user, now, clock, eventId, hold, attach, reserve } = await fixture(t);
  const one = await hold('09:00', '10:00');
  const two = await hold('10:00', '11:00');
  const reservations = await Promise.all([reserve(one), reserve(one), reserve(two)]);
  assert.equal(reservations[0].payment.id, reservations[1].payment.id);
  assert.equal(await prisma.payment.count({ where: { booking: { userId: user.id } } }), 2);
  assert.equal(Number((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).walletCredits), 0);
  assert.deepEqual([reservations[0], reservations[2]].map(({ booking }) => Number(booking.creditsApplied)).sort(), [0, 400]);

  const local = reservations[0].payment;
  const capture = await attach(local);
  const next = await attach(reservations[2].payment);
  const confirm = (pay, current, currentClock = clock) => bookingRepo.applyRazorpayCapture({ bookingId: pay.bookingId, paymentId: pay.id, capture: current, clock: currentClock });
  await assert.rejects(confirm(local, { ...capture, amount: capture.amount + 100 }), { details: { code: 'PAYMENT_MISMATCH' } });
  const [first, repeat] = await Promise.all([confirm(local, capture), confirm(local, capture)]);
  assert.equal(first.booking.status, 'confirmed');
  assert.match(first.booking.accessPin, /^\d{4}$/);
  assert.equal(repeat.booking.accessPin, first.booking.accessPin);
  assert.equal((await prisma.bookingSlot.findFirstOrThrow({ where: { bookingId: one.id } })).status, 'confirmed');

  const lateClock = () => new Date(now.getTime() + 601000);
  const late = await Promise.all([confirm(reservations[2].payment, next, lateClock), confirm(reservations[2].payment, next, lateClock)]);
  assert.ok(late.every(({ booking }) => booking.status === 'expired' && !booking.accessPin));
  const lateKey = { bookingId: two.id, type: 'credit_issued' };
  assert.equal(await prisma.walletTransaction.count({ where: lateKey }), Number(reservations[2].booking.creditsApplied) > 0 ? 1 : 0);
  assert.equal(await prisma.refund.count({ where: { paymentId: reservations[2].payment.id, status: 'queued' } }), 1);
  await assert.rejects(payments.requestRefund({
    payment: await payments.getPayment(local.id), requestKey: user.id, actorId: user.id, reason: 'Policy check', now,
  }), { details: { code: 'REFUND_INELIGIBLE' } });
  await assert.rejects(reserve(await hold('11:00', '12:00', undefined, false)), { details: { code: 'WAIVER_REQUIRED' } });

  const delivery = { id: eventId, eventType: 'payment.captured', event: { paymentId: capture.id, orderId: capture.orderId }, now };
  await Promise.all([payments.enqueueWebhook(delivery), payments.enqueueWebhook(delivery)]);
  assert.equal(await prisma.razorpayWebhookEvent.count({ where: { id: eventId } }), 1);
});

test('a definitive order rejection restores credits exactly once and rejects a stale attachment', async (t) => {
  const { prisma, bookingRepo, payments, user, now, hold, attach, reserve } = await fixture(t);
  await prisma.user.update({ where: { id: user.id }, data: { walletCredits: 250 } });
  const rejectedHold = await hold('12:00', '13:00');
  const rejectedOrder = await reserve(rejectedHold);
  assert.equal(Number(rejectedOrder.payment.amount), 250);
  const leaseUntil = await payments.claimPayment(rejectedOrder.payment.id, now);
  assert.ok(leaseUntil);
  const rejection = { id: rejectedOrder.payment.id, bookingId: rejectedHold.id, leaseUntil };
  await bookingRepo.rejectPendingOrder({ ...rejection, leaseUntil: now });
  assert.equal(Number((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).walletCredits), 0);
  await Promise.all([bookingRepo.rejectPendingOrder(rejection), bookingRepo.rejectPendingOrder(rejection)]);
  assert.equal((await payments.getPayment(rejectedOrder.payment.id)).status, 'failed');
  const released = await prisma.booking.findUniqueOrThrow({ where: { id: rejectedHold.id } });
  assert.equal(released.status, 'pending_payment');
  assert.equal(Number(released.creditsApplied), 0);
  assert.equal(Number((await prisma.user.findUniqueOrThrow({ where: { id: user.id } })).walletCredits), 250);
  assert.equal(await prisma.walletTransaction.count({ where: { bookingId: rejectedHold.id, type: 'credit_issued' } }), 1);
  await prisma.user.update({ where: { id: user.id }, data: { walletCredits: 150 } });
  const retriedOrder = await reserve(rejectedHold);
  assert.equal(retriedOrder.payment.id, rejectedOrder.payment.id);
  assert.equal(retriedOrder.payment.receipt, rejectedOrder.payment.receipt);
  assert.equal(Number(retriedOrder.payment.amount), 350);
  assert.equal(Number(retriedOrder.booking.creditsApplied), 150);
  const staleOrder = { id: 'order_stale', receipt: rejectedOrder.payment.receipt, amount: 25000, currency: 'INR' };
  assert.equal((await payments.attachOrder(retriedOrder.payment.id, staleOrder, now)).count, 0);
  await attach(retriedOrder.payment);
});
