import { ConflictError } from '../../utils/api-error.js';
import { toPaise } from '../payments/razorpay.js';
import { getBookingEndUtc, getBookingStartUtc } from './booking-time.js';

export const isCancellableBooking = (booking) => (
  (booking.bookingType === 'online' && booking.status === 'confirmed')
  || (booking.bookingType === 'walk_in' && booking.status === 'walk_in')
);

export const canReleaseBlock = (booking, timezone, now) => (
  booking.bookingType === 'admin_block' && booking.status === 'admin_block'
  && now < getBookingEndUtc(booking, timezone)
);

export function cancellationCredit(booking) {
  const invalid = () => new ConflictError('Booking settlement requires review before cancellation', {
    code: 'CANCELLATION_SETTLEMENT_CONFLICT',
  });
  // A late unapplied capture may coexist with an internally settled booking.
  // Its independent refund workflow must not increase the cancellation credit.
  const payments = booking.payments.filter((payment) => payment.status === 'success'
    && (booking.bookingType === 'walk_in' ? payment.gateway === 'cash' : payment.appliedAt));
  if (payments.length !== 1) throw invalid();
  const [payment] = payments;
  const total = toPaise(booking.totalAmount);
  const applied = toPaise(booking.creditsApplied);
  const paid = toPaise(payment.amount);
  if (payment.currency !== 'INR' || booking.venue.currency !== 'INR') throw invalid();
  if (booking.bookingType === 'walk_in') {
    if (payment.gateway !== 'cash' || paid !== total || applied !== 0) throw invalid();
  } else if (payment.gateway === 'razorpay') {
    if (paid + applied !== total) throw invalid();
  } else if (payment.gateway !== 'wallet' || paid !== 0 || applied !== total) {
    throw invalid();
  }
  const refunds = payment.refunds || [];
  if (refunds.some(({ status }) => ['queued', 'pending'].includes(status))) throw invalid();
  const refunded = refunds.filter(({ status }) => status === 'processed')
    .reduce((sum, refund) => sum + toPaise(refund.amount), 0);
  if (refunded > paid) throw invalid();
  return (total - refunded) / 100;
}

export function bookingActions(booking, now, { calculateCredit = true } = {}) {
  const timezone = booking.venue.timezone;
  const start = getBookingStartUtc(booking, timezone);
  const end = getBookingEndUtc(booking, timezone);
  let credit = null;
  if (calculateCredit && isCancellableBooking(booking) && now < start) {
    try {
      credit = cancellationCredit(booking);
    } catch (error) {
      if (error.details?.code !== 'CANCELLATION_SETTLEMENT_CONFLICT') throw error;
    }
  }
  return {
    session_start_at: start.toISOString(),
    session_end_at: end.toISOString(),
    cancellation_credit: credit,
    can_release: canReleaseBlock(booking, timezone, now),
  };
}
