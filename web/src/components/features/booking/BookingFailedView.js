"use client";

import { useEffect, useRef, useState } from "react";
import { Button, Card } from "@/components/shared";
import { XCircle, RefreshCw, ArrowRight, Loader2 } from "lucide-react";
import { getBookingStatusAction, retryPaymentAction, verifyPaymentAction } from "@/lib/actions/booking";
import { waitForPaymentOrder } from "@/lib/services/checkout";
import { openRazorpayCheckout } from "@/lib/services/razorpayCheckout";

export function BookingFailedView({ booking }) {
  const [retrying, setRetrying] = useState(false);
  const [error, setError] = useState("");
  const busy = useRef(false);
  const orderWait = useRef(null);
  const bookingId = booking?.id;

  useEffect(() => () => orderWait.current?.abort(), [bookingId]);

  async function handleRetry() {
    if (!bookingId || busy.current) return;
    busy.current = true;
    setRetrying(true);
    setError("");
    try {
      let result = await retryPaymentAction(bookingId);
      if (result.kind === "order_pending") {
        const controller = new AbortController();
        orderWait.current = controller;
        result = await waitForPaymentOrder(result, {
          getStatus: getBookingStatusAction,
          resumePayment: retryPaymentAction,
          signal: controller.signal,
        });
        orderWait.current = null;
        if (controller.signal.aborted) return;
      }
      if (result.kind === "confirmed" || result.kind === "payment_pending" || result.code === "hold_expired") {
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Reload the status page after the payment retry changes its state.
        window.location.assign(`/booking/${bookingId}`);
        return;
      }
      if (result.kind === "checkout") {
        const outcome = await openRazorpayCheckout(result);
        if (outcome.kind === "submitted") {
          await verifyPaymentAction(result.paymentId, outcome.proof).catch(() => {});
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Reload the status page after verifying the payment.
          window.location.assign(`/booking/${bookingId}`);
        } else {
          setError(outcome.kind === "failed" ? "Payment failed. You can try again." : "Checkout closed.");
        }
        return;
      }
      setError(result.kind === "order_pending" ? "Your payment is taking longer than expected. Try again before the hold expires."
        : result.message || "Could not restart the payment. Please try again.");
    } catch (error) {
      setError(error.message || "Could not restart the payment. Please try again.");
    } finally {
      busy.current = false;
      setRetrying(false);
    }
  }

  return (
    <div className="flex items-center justify-center px-4 py-16 sm:py-24 w-full">
      <Card className="w-full max-w-lg p-8 text-center">
        <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-red-500/10">
          <XCircle className="h-10 w-10 text-red-400" aria-hidden="true" />
        </div>
        <h1 className="mb-2 text-2xl font-bold text-foreground">Payment Failed</h1>
        <p className="mb-6 text-muted">
          Your last attempt failed. Your slots are still held, and you can retry before the hold expires.
        </p>
        {error && <p role="status" className="mb-6 text-sm text-muted">{error}</p>}
        <div className="flex flex-col gap-3 sm:flex-row sm:justify-center">
          <Button variant="primary" onClick={handleRetry} disabled={retrying}>
            {retrying ? <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
              : <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />}
            {retrying ? "Restarting…" : "Try Again"}
          </Button>
          <Button href="/support" variant="secondary">
            <ArrowRight className="mr-2 h-4 w-4" aria-hidden="true" />
            Contact Support
          </Button>
        </div>
      </Card>
    </div>
  );
}
