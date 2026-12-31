"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Clock, Loader2, XCircle } from "lucide-react";
import { Button, Card } from "@/components/shared";
import { VENUE } from "@/config/venue.config";
import { useBookingStatusPoll } from "@/hooks/useBookingStatusPoll";
import { useCountdown } from "@/hooks/useCountdown";
import { confirmHeldBookingAction, getBookingStatusAction, retryPaymentAction, verifyPaymentAction } from "@/lib/actions/booking";
import { formatCurrency } from "@/lib/bookingEngine";
import { isCouponError } from "@/lib/couponFeedback";
import { waitForPaymentOrder } from "@/lib/services/checkout";
import { openRazorpayCheckout } from "@/lib/services/razorpayCheckout";
import { HoldCountdown, WaiverCheckbox } from "./AuthFlow";

export function BookingPaymentView({ booking, failed }) {
  const router = useRouter();
  const [waiverChecked, setWaiverChecked] = useState(false);
  const [busy, setBusy] = useState(false);
  const [settling, setSettling] = useState(false);
  const [error, setError] = useState("");
  const activeAttempt = useRef(null);
  const { id: bookingId, waiverAccepted, expiresAt } = booking;
  const { remainingSeconds, isExpired } = useCountdown(expiresAt, () => router.refresh());
  const { message, refresh } = useBookingStatusPoll({
    bookingId,
    enabled: !busy && !isExpired && (!failed || settling),
    showFailed: !failed,
    onComplete: () => {
      setSettling(false);
      router.refresh();
    },
  });

  useEffect(() => () => activeAttempt.current?.abort(), []);

  async function handleContinue() {
    if (activeAttempt.current || isExpired || (!waiverAccepted && !waiverChecked)) return;
    const controller = new AbortController();
    activeAttempt.current = controller;
    setBusy(true);
    setError("");
    try {
      const initiate = waiverAccepted ? retryPaymentAction : confirmHeldBookingAction;
      let result = await initiate(bookingId);
      if (controller.signal.aborted) return;
      if (result.kind === "order_pending") {
        result = await waitForPaymentOrder(result, {
          getStatus: getBookingStatusAction,
          resumePayment: retryPaymentAction,
          signal: controller.signal,
        });
      }
      if (controller.signal.aborted) return;
      if (result.kind === "confirmed" || result.code === "hold_expired" || isCouponError(result.code)) {
        router.refresh();
        return;
      }
      if (result.kind === "payment_pending") {
        setSettling(true);
        refresh();
        router.refresh();
        return;
      }
      if (result.kind === "checkout") {
        setSettling(false);
        const outcome = await openRazorpayCheckout(result);
        if (outcome.kind === "submitted") {
          const verification = await verifyPaymentAction(result.paymentId, outcome.proof).catch(() => null);
          if (controller.signal.aborted) return;
          if (!verification?.ok || verification.data.bookingStatus === "pending_payment") {
            setSettling(true);
            refresh();
          }
          router.refresh();
        } else if (!controller.signal.aborted) {
          setError(outcome.kind === "failed" ? "Payment failed. You can try again." : "Checkout closed. You can continue before your hold expires.");
          router.refresh();
        }
        return;
      }
      setError(result.kind === "order_pending" ? "Payment is taking longer than expected. Try again before the hold expires."
        : result.message || "Could not continue payment. Please try again.");
    } catch (error) {
      if (!controller.signal.aborted) setError(error.message || "Could not continue payment. Please try again.");
    } finally {
      activeAttempt.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const showFailed = failed && !settling;
  const StatusIcon = showFailed ? XCircle : settling ? Loader2 : Clock;
  const venueSlug = booking.venueSlug || VENUE.slug;

  return (
    <div className="flex w-full items-center justify-center px-4 py-16 sm:py-24">
      <Card className="w-full max-w-lg space-y-5 p-8 text-center">
        <StatusIcon className={`mx-auto h-10 w-10 ${showFailed ? "text-danger" : "text-accent"} ${settling && !message ? "motion-safe:animate-spin" : ""}`} aria-hidden="true" />
        <h1 className="text-2xl font-bold text-foreground">
          {isExpired ? "Payment window ended" : showFailed ? "Payment Failed" : settling ? "Processing Payment" : "Payment Pending"}
        </h1>
        <div className="space-y-1 rounded-lg border border-line p-4 text-sm">
          <p className="font-semibold text-foreground">{booking.courtNames.join(", ")} · {booking.venueName}</p>
          <p className="text-muted">{booking.slotDate} · {booking.time}</p>
          <p className="font-semibold text-foreground">Booking total {formatCurrency(booking.totalAmount)}</p>
          {booking.creditsApplied > 0 && <p className="text-muted">Wallet credits applied {formatCurrency(booking.creditsApplied)}</p>}
        </div>
        {!isExpired && <HoldCountdown remainingSeconds={remainingSeconds} />}
        {showFailed && <p className="text-sm text-muted">Your last attempt failed. You can try again while your slots are held.</p>}
        {settling && <p className="text-sm text-muted" role="status">{message || "Checking your existing payment. If it is still pending, your booking will update when it is confirmed."}</p>}
        {!isExpired && !waiverAccepted && <WaiverCheckbox checked={waiverChecked} disabled={busy} onChange={setWaiverChecked} />}
        {error && <p className="text-sm text-danger" role="status">{error}</p>}
        <div className="flex flex-wrap justify-center gap-3">
          {!isExpired && (
            <Button type="button" onClick={handleContinue} disabled={busy || (!waiverAccepted && !waiverChecked)}>
              {busy ? "Preparing your payment…" : showFailed ? "Try Again" : settling ? "Check and continue" : "Continue payment"}
            </Button>
          )}
          <Button type="button" variant="secondary" onClick={() => { refresh(); router.refresh(); }} disabled={busy}>Check Status</Button>
          <Button href={`/venues/${venueSlug}/book`} variant="secondary">Booking Calendar</Button>
          <Button href="/dashboard/bookings" variant="secondary">My Bookings</Button>
          {showFailed && <Button href="/support" variant="secondary">Contact Support</Button>}
        </div>
      </Card>
    </div>
  );
}
