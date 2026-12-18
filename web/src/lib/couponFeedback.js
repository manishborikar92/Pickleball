export const isCouponError = (code) => code === "COUPON_INVALID" || code === "COUPON_LIMIT_REACHED";

export function couponErrorMessage(code) {
  return code === "COUPON_LIMIT_REACHED"
    ? "This promo code has reached its usage limit."
    : "This promo code is invalid or unavailable for this booking.";
}

export function couponQuoteFeedback(code, quote) {
  if (!(quote?.discountAmount > 0)) return { kind: "error", message: couponErrorMessage("COUPON_INVALID") };
  return quote.couponCheckPending
    ? { kind: "pending", message: `${code} shows estimated savings. Eligibility is checked when you sign in and book.` }
    : { kind: "success", message: `${code} applied.` };
}
