const CHECKOUT_URL = "https://checkout.razorpay.com/v1/checkout.js";

let scriptPromise;

function loadCheckout() {
  if (typeof window.Razorpay === "function") return Promise.resolve(window.Razorpay);
  if (!scriptPromise) {
    scriptPromise = new Promise((resolve, reject) => {
      const script = document.createElement("script");
      const failed = () => {
        window.clearTimeout(timer);
        script.remove();
        reject(new Error("Checkout could not load. Please try again."));
      };
      const timer = window.setTimeout(failed, 12000);
      script.src = CHECKOUT_URL;
      script.async = true;
      script.onerror = failed;
      script.onload = () => {
        if (typeof window.Razorpay !== "function") {
          failed();
          return;
        }
        window.clearTimeout(timer);
        resolve(window.Razorpay);
      };
      document.head.append(script);
    }).catch((error) => {
      scriptPromise = undefined;
      throw error;
    });
  }
  return scriptPromise;
}

export async function openRazorpayCheckout(order, { contact, onFailure } = {}) {
  const Razorpay = await loadCheckout();
  const secondsLeft = Math.floor((new Date(order.expiresAt).getTime() - Date.now()) / 1000);
  if (!Number.isFinite(secondsLeft) || secondsLeft <= 0) throw new Error("Your booking hold has expired.");
  return new Promise((resolve, reject) => {
    let failed = false;
    let finished = false;
    const focus = document.activeElement;
    const finish = (result) => {
      if (finished) return;
      finished = true;
      if (focus instanceof HTMLElement && focus.isConnected) requestAnimationFrame(() => focus.focus());
      resolve(result);
    };
    try {
      const checkout = new Razorpay({
        key: order.keyId,
        order_id: order.orderId,
        amount: order.amountMinor,
        currency: order.currency,
        name: "Baseline Arena",
        description: "Court booking",
        timeout: secondsLeft,
        prefill: contact ? { contact } : undefined,
        retry: { enabled: true },
        config: {
          display: {
            blocks: { upi_only: { name: "UPI", instruments: [{ method: "upi" }] } },
            sequence: ["block.upi_only"],
            preferences: { show_default_blocks: false },
          },
        },
        modal: { ondismiss: () => finish({ kind: failed ? "failed" : "dismissed" }) },
        handler: (result) => finish({
          kind: "submitted",
          proof: {
            razorpay_order_id: result.razorpay_order_id,
            razorpay_payment_id: result.razorpay_payment_id,
            razorpay_signature: result.razorpay_signature,
          },
        }),
      });
      checkout.on("payment.failed", () => {
        failed = true;
        onFailure?.();
      });
      checkout.open();
    } catch {
      reject(new Error("Checkout could not open. Please try again."));
    }
  });
}
