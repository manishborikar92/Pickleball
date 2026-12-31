import { useState, useEffect, useEffectEvent } from "react";
import { getBookingStatusAction } from "@/lib/actions/booking";
import { getLatestPayment } from "@/lib/bookingEngine";

export function useBookingStatusPoll({ bookingId, onComplete, showFailed = false, maxPolls = 15, enabled = true }) {
  const [message, setMessage] = useState("");
  const [cycle, setCycle] = useState(0);
  const complete = useEffectEvent(onComplete);

  useEffect(() => {
    if (!enabled) return;
    let stopped = false;
    let timer;
    let polls = 0;

    async function poll() {
      polls += 1;
      const result = await getBookingStatusAction(bookingId).catch(() => null);
      if (stopped) return;
      if (result?.ok) {
        const booking = result.data;
        const payment = getLatestPayment(booking);
        if (booking.status !== "pending_payment" || (showFailed && (payment?.status === "failed" || payment?.lastAttemptFailed))
          || (booking.expiresAt && new Date(booking.expiresAt).getTime() <= Date.now())) {
          complete();
          return;
        }
      } else if ([400, 401, 403, 404].includes(result?.error?.status)) {
        setMessage("We couldn't verify this payment. Please check your bookings.");
        return;
      }

      if (polls >= maxPolls) {
        setMessage("We’re still waiting for payment confirmation. You can check again or return to your bookings.");
        return;
      }
      timer = setTimeout(poll, Math.min(8000, 2200 + polls * 500));
    }

    timer = setTimeout(poll, cycle ? 0 : 2000);
    return () => { stopped = true; clearTimeout(timer); };
  }, [bookingId, cycle, maxPolls, showFailed, enabled]);

  function refresh() {
    setMessage("");
    setCycle((current) => current + 1);
  }

  return { message, refresh };
}
