"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { TimerReset } from "lucide-react";

import { Button, Card } from "@/components/shared";
import { ActiveHold } from "./ActiveHold";
import { AuthFlow } from "./AuthFlow";
import { BookingHeader } from "./BookingHeader";
import { DatePicker } from "./DatePicker";
import { OrderSummary } from "./OrderSummary";
import { SlotGrid } from "./SlotGrid";
import { VenueHero } from "./VenueHero";
import { useBookingSelection } from "@/hooks/useBookingSelection";
import { couponErrorMessage, isCouponError } from "@/lib/couponFeedback";
import { useCountdown } from "@/hooks/useCountdown";
import { formatCountdown } from "@/lib/bookingEngine";
import { openRazorpayCheckout } from "@/lib/services/razorpayCheckout";
import { waitForPaymentOrder } from "@/lib/services/checkout";
import {
  checkoutBookingAction,
  confirmHeldBookingAction,
  getBookingStatusAction,
  getWalletBalanceAction,
  retryPaymentAction,
  verifyPaymentAction,
} from "@/lib/actions/booking";

const INITIAL_AUTH = {
  step: "closed",
  name: "",
  phone: "",
  otp: "",
  error: "",
};

// Reuse the request key if an initial commit loses its response.
function readCommitRequest(venueId) {
  try {
    return JSON.parse(window.sessionStorage.getItem(`pb:commit:${venueId}`));
  } catch {
    return null;
  }
}

function persistCommitRequest(venueId, request) {
  try {
    const key = `pb:commit:${venueId}`;
    if (request) window.sessionStorage.setItem(key, JSON.stringify(request));
    else window.sessionStorage.removeItem(key);
  } catch {}
}

// The slot hold created at checkout commit (commit-on-confirm):
//   idle    — nothing reserved; the user is browsing/reviewing freely
//   active  — Confirm & Pay reserved the slots and initiated payment; the
//             countdown runs from `expiresAt` until the gateway step completes
//   expired — the 10-minute payment window lapsed before payment
// Keep the current modal's summary while its slots are reserved. Returning
// customers recover the booking from the server through the booking page.
const INITIAL_HOLD = {
  status: "idle",
  bookingId: "",
  expiresAt: null,
  resume: null,
};

/**
 * BookingClient — thin orchestrator for the checkout wizard.
 *
 * Selection / availability / coupon / pricing state lives in `useBookingSelection`
 * (HI-12). This component owns the checkout + auth-step orchestration. Checkout
 * is commit-on-confirm: the confirm modal opens instantly with the live price
 * preview and reserves NOTHING; the whole hold → waiver → initiate-payment
 * transaction runs on the server only when the user clicks Confirm & Pay
 * (`checkoutBookingAction`, HI-13). From that moment the 10-minute payment
 * window counts down. A dismissed gateway can resume in place until expiry.
 */
export function BookingClient({
  venue,
  availability,
  todayDate,
  lastBookableDate,
  session: activeSession,
  walletBalance: initialWalletBalance = 0,
  activeHolds = [],
}) {
  const selection = useBookingSelection({
    venue,
    initialAvailability: availability,
    todayDate,
    lastBookableDate,
  });

  const [auth, setAuth] = useState(INITIAL_AUTH);
  const [hold, setHold] = useState(INITIAL_HOLD);
  const [walletBalance, setWalletBalance] = useState(initialWalletBalance);
  const [waiver, setWaiver] = useState({ time: false, policy: false });
  const [checkoutError, setCheckoutError] = useState("");
  const [checkoutLoading, setCheckoutLoading] = useState(false);
  const [pendingOrder, setPendingOrder] = useState(null);
  const orderWait = useRef(null);
  const checkoutBusy = useRef(false);
  const commitRequest = useRef(null);

  useEffect(() => () => orderWait.current?.abort(), []);

  const handleDateSelect = useCallback((date) => {
    selection.selectDate(date);
    setCheckoutError("");
  }, [selection]);

  /**
   * The hold's 10-minute window lapsed. With the waiver step open, surface the
   * expired panel there; otherwise (modal closed) release the hold silently.
   * Either way the grid is refreshed — the freed slots are back in the pool for
   * everyone, including this user.
   */
  const handleHoldExpire = () => {
    orderWait.current?.abort();
    setPendingOrder(null);
    if (auth.step === "waiver") {
      setHold((current) => ({ ...current, status: "expired" }));
    } else {
      setHold(INITIAL_HOLD);
    }
    selection.refreshAvailability();
  };

  const countdown = useCountdown(
    hold.status === "active" ? hold.expiresAt : null,
    handleHoldExpire,
  );

  const { clearSelections, refreshAvailability } = selection;

  /** Releases all checkout state and returns the user to the selection grid. */
  const handleReturnToGrid = useCallback(() => {
    setPendingOrder(null);
    setAuth(INITIAL_AUTH);
    setHold(INITIAL_HOLD);
    setWaiver({ time: false, policy: false });
    setCheckoutError("");
    clearSelections();
    refreshAvailability();
  }, [clearSelections, refreshAvailability]);

  /** Opens the checkout modal at the right step for the session state. */
  function openCheckoutModal() {
    if (activeSession?.user && activeSession.user.name) {
      setAuth({ step: "waiver", name: activeSession.user.name, phone: activeSession.user.phone, otp: "", error: "" });
    } else if (activeSession?.user && !activeSession.user.name) {
      setAuth({ step: "name", name: "", phone: activeSession.user.phone, otp: "", error: "" });
    } else {
      setAuth({ ...INITIAL_AUTH, step: "phone" });
    }
  }

  function handleStartCheckout() {
    setCheckoutError("");
    if (!selection.canCheckout || !selection.selectionPayload.ok) {
      setCheckoutError(
        selection.selectionPayload.message || selection.quoteError || "Complete a valid selection first.",
      );
      return;
    }

    // Nothing is reserved yet — the modal opens instantly with the live price
    // preview, and the slots are held only at the final Confirm & Pay click.
    openCheckoutModal();
  }

  /**
   * Reopens checkout for the hold created in this page. No selection validation —
   * the held booking is the source of truth and Pay resumes its payment.
   */
  function handleResumeCheckout() {
    setCheckoutError("");
    openCheckoutModal();
  }

  /**
   * Closes the checkout modal. Before commit this is side-effect free — nothing
   * was reserved. After commit (active hold), the grid selection would collide
   * with our own hold (its slots now read "pending" server-side and can no
   * longer be re-priced), so release the selection and refresh the grid; the
   * resume banner remains the way back into the payment.
   */
  const handleCloseModal = useCallback(() => {
    if (checkoutBusy.current && !orderWait.current) return;
    orderWait.current?.abort();
    setPendingOrder(null);
    if (hold.status === "expired") {
      handleReturnToGrid();
      return;
    }
    setAuth(INITIAL_AUTH);
    if (hold.status === "active") {
      setCheckoutError("");
      clearSelections();
      refreshAvailability();
    }
  }, [hold.status, handleReturnToGrid, clearSelections, refreshAvailability]);

  function handleAuthSuccess(userData) {
    setAuth((current) => ({
      ...current,
      step: "waiver",
      name: userData.name,
      phone: userData.phone,
      error: "",
    }));
    // The user just signed in inside the modal; the server-rendered balance was
    // for an anonymous page load. Refresh it so the confirm step shows the real
    // wallet/UPI split before they pay.
    getWalletBalanceAction()
      .then((res) => { if (res.ok) setWalletBalance(res.data.balance); })
      .catch(() => {});
  }

  async function handleConfirmPayment() {
    if (checkoutBusy.current || !waiver.time || !waiver.policy) return;

    // First click commits (hold → waiver → pay in one server pass); once a hold
    // exists (cancelled gateway popup, resumed checkout), Pay resumes the same
    // booking and the backend reuses its initiated payment order.
    const resuming = hold.status === "active" && Boolean(hold.bookingId);
    if (!resuming && !selection.selectionPayload.ok) {
      setCheckoutError(selection.selectionPayload.message || "Complete a valid selection first.");
      return;
    }

    checkoutBusy.current = true;
    setCheckoutLoading(true);
    setCheckoutError("");

    try {
      if (!resuming) {
        const selectionKey = JSON.stringify(selection.selectionPayload.value);
        const saved = commitRequest.current || readCommitRequest(venue.id);
        commitRequest.current = saved?.selectionKey === selectionKey && saved.expiresAt > Date.now()
          ? saved : { selectionKey, requestKey: crypto.randomUUID(), expiresAt: Date.now() + 10 * 60 * 1000 };
        persistCommitRequest(venue.id, commitRequest.current);
      }
      let result = pendingOrder;
      if (!result) {
        result = resuming
          ? await confirmHeldBookingAction(hold.bookingId, { useWalletCredits: true })
          : await checkoutBookingAction(selection.selectionPayload.value, {
            useWalletCredits: true, requestKey: commitRequest.current.requestKey,
          });
      }

      // Another user took one of the slots between preview and commit — back to
      // the grid with fresh availability so the user reselects against truth.
      if (result.kind === "conflict") {
        commitRequest.current = null;
        persistCommitRequest(venue.id, null);
        setAuth(INITIAL_AUTH);
        setCheckoutError(result.message || "Some of your selected slots were just taken.");
        selection.clearSelections();
        selection.refreshAvailability();
        return;
      }

      const expiresAt = result.expiresAt || hold.expiresAt;
      const bookingId = result.bookingId || hold.bookingId;
      if (bookingId && expiresAt && ["checkout", "order_pending", "payment_pending", "error"].includes(result.kind)
          && result.code !== "hold_expired" && !isCouponError(result.code)) {
        commitRequest.current = null;
        persistCommitRequest(venue.id, null);
        const snapshot = hold.resume ?? {
          date: selection.selectedDate,
          courtsData: selection.selectedCourtsData,
          quote: selection.quote,
        };
        setHold({ status: "active", bookingId, expiresAt, resume: snapshot });

        if (result.kind === "order_pending") {
          const controller = new AbortController();
          orderWait.current = controller;
          setPendingOrder(result);
          result = await waitForPaymentOrder(result, {
            getStatus: getBookingStatusAction,
            resumePayment: retryPaymentAction,
            signal: controller.signal,
            immediate: Boolean(pendingOrder),
          });
          orderWait.current = null;
          if (controller.signal.aborted) return;
          if (result.kind === "order_pending" && Date.parse(expiresAt) > Date.now()) {
            setCheckoutError("Your payment is taking longer than expected. Retry while your slots are reserved.");
            return;
          }
        }
      }
      setPendingOrder(null);

      if (result.kind === "confirmed" || result.kind === "payment_pending") {
        persistCommitRequest(venue.id, null);
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Read current payment status in a fresh document request.
        window.location.assign(`/booking/${bookingId}`);
        return;
      }
      if (result.code === "hold_expired" || (expiresAt && Date.parse(expiresAt) <= Date.now())) {
        commitRequest.current = null;
        persistCommitRequest(venue.id, null);
        handleHoldExpire();
        return;
      }
      if (isCouponError(result.code)) {
        commitRequest.current = null;
        persistCommitRequest(venue.id, null);
        setHold(INITIAL_HOLD);
        setAuth(INITIAL_AUTH);
        selection.removeCoupon(couponErrorMessage(result.code));
        selection.refreshAvailability();
        return;
      }
      if (result.kind === "checkout") {
        const outcome = await openRazorpayCheckout({ ...result, expiresAt }, {
          contact: auth.phone,
          onFailure: () => setCheckoutError("Payment failed. You can retry in Razorpay or close checkout."),
        });
        if (outcome.kind === "submitted") {
          const verification = await verifyPaymentAction(result.paymentId, outcome.proof).catch(() => null);
          if (isCouponError(verification?.error?.code)) {
            selection.removeCoupon();
          }
          // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- Read the verified payment status in a fresh document request.
          window.location.assign(`/booking/${bookingId}`);
          return;
        }
        setCheckoutError(outcome.kind === "failed" ? "Payment failed. You can retry before your hold expires."
          : "Checkout closed. You can resume payment before your hold expires.");
        return;
      }

      setCheckoutError(result.message || "Payment could not be initiated. Please try again.");
    } catch (error) {
      setCheckoutError(error.message || "Could not complete booking.");
    } finally {
      checkoutBusy.current = false;
      setCheckoutLoading(false);
    }
  }

  // What the checkout modal displays: the live selection normally, or the
  // in-memory snapshot when resuming the current hold (the held slots read as
  // "pending" in availability by then, so the live pipeline can't rebuild it).
  const checkoutView = hold.resume ?? {
    date: selection.selectedDate,
    courtsData: selection.selectedCourtsData,
    quote: selection.quote,
  };

  return (
    <main className="min-h-screen bg-background pb-24 text-foreground sm:pb-32">
      <BookingHeader />

      <div className="mx-auto grid max-w-7xl gap-5 px-4 py-5 sm:gap-6 sm:px-6 sm:py-8 lg:grid-cols-[1fr_400px] xl:grid-cols-[1fr_440px]">
        <div className="min-w-0 space-y-5 sm:space-y-6">
          <VenueHero venue={venue} />

          {activeHolds.filter((item) => item.id !== hold.bookingId).map((item) => (
            <ActiveHold key={item.id} hold={item} />
          ))}

          {/* Resume in place after dismissing checkout on this page. */}
          {hold.status === "active" && auth.step === "closed" && (
            <div className="flex flex-col gap-3 rounded-2xl border border-accent/30 bg-accent/5 p-4 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
              <div className="flex items-start gap-2.5">
                <TimerReset className="mt-0.5 h-4 w-4 shrink-0 text-accent" aria-hidden="true" />
                <p className="text-sm font-semibold leading-snug text-foreground">
                  Your slots are still reserved —{" "}
                  <span className="font-mono font-black tabular-nums text-accent">
                    {formatCountdown(countdown.remainingSeconds)}
                  </span>{" "}
                  left to complete payment.
                </p>
              </div>
              <Button
                type="button"
                onClick={handleResumeCheckout}
                className="w-full shrink-0 px-5 py-2.5 text-sm font-bold sm:w-auto"
              >
                Resume checkout
              </Button>
            </div>
          )}

          <Card className="p-4 sm:p-6">
            <DatePicker
              dates={selection.dates}
              selectedDate={selection.selectedDate}
              onSelect={handleDateSelect}
            />

            {selection.availabilityError && (
              <div role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm font-semibold text-red-200">
                {selection.availabilityError}
              </div>
            )}
            {typeof selection.selectionNotice === "string" && (
              <div role="alert" className="mt-4 rounded-xl border border-accent/30 bg-accent/10 px-4 py-3 text-sm text-accent">
                {selection.selectionNotice}
              </div>
            )}

            <SlotGrid
              availability={selection.availabilityData}
              venueClosed={selection.venueClosed}
              courts={venue.courts}
              courtSelections={selection.courtSelections}
              sharedSlotTimes={selection.sharedSlotTimes}
              selectionNotice={selection.selectionNotice}
              isFetching={selection.isFetchingAvailability || selection.isNavigating}
              availabilityError={selection.availabilityError}
              onSlotSelect={selection.selectSlot}
            />
          </Card>
        </div>

        <aside className="lg:sticky lg:top-20 lg:self-start">
          <OrderSummary
            selectedCourtsData={selection.selectedCourtsData}
            selectedDate={selection.selectedDate}
            hasSelection={selection.hasSelection}
            quote={selection.quote}
            walletBalance={walletBalance}
            couponCode={selection.couponCode}
            couponFeedback={selection.couponFeedback}
            quotePending={selection.quotePending}
            quoteError={selection.quoteError || checkoutError}
            canCheckout={selection.canCheckout}
            onCouponCodeChange={selection.changeCouponCode}
            onApplyCoupon={selection.applyCoupon}
            onRemoveCoupon={selection.removeCoupon}
            onCheckout={handleStartCheckout}
          />
        </aside>
      </div>

      {auth.step !== "closed" && (
        <AuthFlow
          auth={auth}
          selectedDate={checkoutView.date}
          selectedCourtsData={checkoutView.courtsData}
          quote={checkoutView.quote}
          walletBalance={walletBalance}
          waiver={waiver}
          setWaiver={setWaiver}
          hold={hold}
          holdRemainingSeconds={countdown.remainingSeconds}
          checkoutError={checkoutError}
          checkoutLoading={checkoutLoading}
          orderPending={Boolean(pendingOrder)}
          onAuthSuccess={handleAuthSuccess}
          confirmPayment={handleConfirmPayment}
          onReturnToGrid={handleReturnToGrid}
          onClose={handleCloseModal}
        />
      )}
    </main>
  );
}
