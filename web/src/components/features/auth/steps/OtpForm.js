"use client";

import { useState } from "react";
import { Button, Input, FormField } from "@/components/shared";
import { otpSchema } from "@/lib/schemas";
import { maskCustomerPhone } from "@/lib/customerOtp";
import { formatCountdown } from "@/lib/bookingEngine";

/**
 * OtpForm - Step 2: Verification of the 6-digit OTP code.
 * Validation uses the shared `otpSchema` (reused server-side by the verify action).
 */
export function OtpForm({
  phone,
  onSubmit,
  onResend,
  pending,
  countdown = 0,
  title = "Enter Code",
}) {
  const [otp, setOtp] = useState("");
  const [error, setError] = useState("");
  const loading = Boolean(pending);

  function handleChange(e) {
    setOtp(e.target.value);
    setError("");
  }

  function handleSubmit(e) {
    e.preventDefault();
    setError("");

    const parsed = otpSchema.safeParse(otp);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Enter the 6-digit verification code.");
      return;
    }

    onSubmit(parsed.data);
  }

  async function handleResendCode() {
    if (loading || countdown > 0 || !onResend) return;
    setError("");
    if (await onResend()) setOtp("");
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5" noValidate>
      <div className="text-center">
        <h2 className="text-2xl font-black sm:text-3xl">{title}</h2>
        <p className="mt-2 text-sm text-muted font-medium">
          Sent to {maskCustomerPhone(phone)}
        </p>
      </div>

      <FormField error={error}>
        {(id, errorId) => <Input
          id={id}
          aria-label="Verification code"
          aria-invalid={!!error}
          aria-describedby={errorId}
          autoComplete="one-time-code"
          value={otp}
          onChange={handleChange}
          placeholder="123456"
          inputMode="numeric"
          maxLength={6}
          autoFocus
          disabled={loading}
          error={!!error}
          className="py-4 text-center text-3xl md:text-3xl font-black tracking-[0.35em] rounded-xl"
        />}
      </FormField>

      <button
        type="button"
        onClick={handleResendCode}
        disabled={loading || countdown > 0 || !onResend}
        className="mx-auto block rounded-md p-2 text-sm font-bold text-accent hover:underline active:opacity-70 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent disabled:cursor-not-allowed disabled:opacity-50"
      >
        {pending === "resend" ? "Sending code…" : countdown > 0
          ? `Resend Code in ${formatCountdown(countdown).padStart(5, "0")}`
          : "Resend Code"}
      </button>

      <Button
        className="w-full py-4 text-base justify-center"
        type="submit"
        disabled={loading}
      >
        {pending === "verify" ? "Verifying..." : "Verify OTP"}
      </Button>
    </form>
  );
}
