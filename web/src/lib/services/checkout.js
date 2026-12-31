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

export function checkoutErrorCode(error) {
  if (error?.status === 410 || error?.code === "BOOKING_EXPIRED" || error?.code === "gone") {
    return "hold_expired";
  }
  return error?.code || "api_error";
}

export async function runCheckout(deps, { selection, useWalletCredits = true }) {
  const hold = await createBookingHold(deps, { selection });
  try {
    const result = await confirmHeldBooking(deps, { bookingId: hold.bookingId, useWalletCredits });
    return { ...result, expiresAt: result.expiresAt || hold.expiresAt };
  } catch (error) {
    return {
      kind: "error", bookingId: hold.bookingId, expiresAt: hold.expiresAt,
      code: checkoutErrorCode(error),
      message: error?.message || "Could not start payment. Please try again.",
    };
  }
}

// The payment worker retries after 15 seconds. Give it time to finish, but
// bound the wait even if a status request stalls. Only the ready order needs
// another initiation request to obtain the checkout details.
export function waitForPaymentOrder(pending, { getStatus, resumePayment, signal, immediate = false }) {
  const { bookingId, paymentId, expiresAt } = pending;
  const deadline = Math.min(Date.now() + 20_000, Date.parse(expiresAt));
  if (!paymentId || !Number.isFinite(deadline)) return Promise.resolve(pending);

  return new Promise((resolve) => {
    let stopped = false;
    let timer;
    const finish = (result) => {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(timeout);
      signal.removeEventListener("abort", cancel);
      resolve(result);
    };
    const cancel = () => finish(pending);
    const timeout = setTimeout(cancel, deadline - Date.now());
    if (signal.aborted) return cancel();
    signal.addEventListener("abort", cancel, { once: true });

    async function check() {
      if (stopped || Date.now() >= deadline) return;
      const status = await getStatus(bookingId).catch(() => null);
      if (stopped || Date.now() >= deadline) return;
      if (status?.ok) {
        const booking = status.data;
        if (booking.status === "expired" || (booking.status === "pending_payment" && Date.parse(booking.expiresAt) <= Date.now())) {
          return finish({ kind: "error", bookingId, code: "hold_expired" });
        }
        if (booking.status !== "pending_payment") return finish({ kind: "payment_pending", bookingId });
        const payment = booking.payments.find((item) => item.id === paymentId);
        if (!payment || payment.status === "failed" || payment.lastAttemptFailed) {
          return finish({ kind: "error", message: "Could not prepare your payment. Please retry." });
        }
        if (payment.status === "success") return finish({ kind: "payment_pending", bookingId });
        if (payment.status === "initiated") {
          const result = await resumePayment(bookingId).catch(() => pending);
          if (stopped || Date.now() >= deadline) return;
          if (result.kind === "checkout" && (result.paymentId !== paymentId || result.bookingId !== bookingId)) {
            return finish({ kind: "error", message: "Could not verify your payment order. Please retry." });
          }
          if (result.kind !== "order_pending") return finish(result);
        }
      } else if ([400, 401, 403, 404].includes(status?.error?.status)) {
        return finish({ kind: "error", bookingId, code: checkoutErrorCode(status.error), message: status.error.message });
      }
      timer = setTimeout(check, 2000);
    }

    timer = setTimeout(check, immediate ? 0 : 2000);
  });
}
