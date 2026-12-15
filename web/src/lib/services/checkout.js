export async function createBookingHold({ createHold }, { selection }) {
  const hold = await createHold(selection);
  if (!hold.bookingId || !hold.expiresAt || Number.isNaN(new Date(hold.expiresAt).getTime())) {
    const error = new Error("Could not restore the booking hold. Please try again.");
    error.code = "hold_failed";
    throw error;
  }
  return hold;
}

export async function confirmHeldBooking({ acceptWaiver, initiatePayment }, { bookingId, useWalletCredits = true }) {
  if (!bookingId) {
    const error = new Error("Missing booking reference.");
    error.code = "bad_request";
    throw error;
  }
  await acceptWaiver(bookingId);
  const payment = await initiatePayment(bookingId, { useWalletCredits });
  if (payment.kind === "error") {
    const error = new Error("Payment could not be started. Please try again.");
    error.code = "payment_init_failed";
    throw error;
  }
  return { ...payment, bookingId };
}

export async function runCheckout(deps, { selection, useWalletCredits = true }) {
  const hold = await createBookingHold(deps, { selection });
  try {
    const result = await confirmHeldBooking(deps, { bookingId: hold.bookingId, useWalletCredits });
    return { ...result, expiresAt: result.expiresAt || hold.expiresAt };
  } catch (error) {
    return {
      kind: "error", bookingId: hold.bookingId, expiresAt: hold.expiresAt,
      code: error?.code === "gone" ? "hold_expired" : error?.code || "api_error",
      message: error?.message || "Could not start payment. Please try again.",
    };
  }
}
