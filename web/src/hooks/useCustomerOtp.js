"use client";

import { useEffect, useRef, useState } from "react";
import { sendCustomerOtpAction, verifyCustomerOtpAction, completeOnboardingAction } from "@/lib/actions/auth";
import { otpCooldown } from "@/lib/customerOtp";
import { useCountdown } from "@/hooks/useCountdown";

/** Shared request and cooldown state for the dedicated and checkout auth flows. */
export function useCustomerOtp({ initialPhone = "", initialStep = "phone" } = {}) {
  const [step, setStep] = useState(initialStep);
  const [phone, setPhone] = useState(initialPhone);
  const [cooldown, setCooldown] = useState(() => initialStep === "otp" ? otpCooldown() : null);
  const [pending, setPending] = useState(null);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const cooldownRef = useRef(cooldown);
  const inFlight = useRef(false);
  const mounted = useRef(false);
  const verified = useRef(false);
  const { remainingSeconds } = useCountdown(cooldown?.expiresAt);
  const countdown = cooldown ? Math.min(remainingSeconds, cooldown.duration) : 0;

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function cooldownActive() {
    return cooldownRef.current && Date.parse(cooldownRef.current.expiresAt) > Date.now();
  }

  function startCooldown(seconds, extendOnly = false) {
    const next = otpCooldown(seconds);
    if (extendOnly && cooldownRef.current && cooldownRef.current.expiresAt > next.expiresAt) return;
    cooldownRef.current = next;
    setCooldown(next);
  }

  async function runRequest(operation, request, handleResult, fallback) {
    if (inFlight.current || !mounted.current) return false;
    inFlight.current = true;
    setPending(operation);
    setError("");
    setSuccess("");
    try {
      const result = await request();
      if (!mounted.current) return false;
      if (!result.ok) {
        const { status, message } = result.error;
        setError(status >= 400 && status < 500 ? message : fallback);
      }
      handleResult(result);
      return result.ok;
    } catch {
      if (mounted.current) setError(fallback);
      return false;
    } finally {
      inFlight.current = false;
      if (mounted.current) setPending(null);
    }
  }

  function requestCode(targetPhone, resend = false) {
    if (verified.current || inFlight.current) return false;
    if (resend && cooldownActive()) return false;
    return runRequest(
      resend ? "resend" : "send",
      () => sendCustomerOtpAction(targetPhone),
      (result) => {
        if (result.ok) {
          setPhone(targetPhone);
          startCooldown(result.data?.resend_after_seconds);
          setStep("otp");
          if (resend) setSuccess("Verification code resent.");
        } else if (result.error.code === "OTP_COOLDOWN") {
          // A previous send (possibly from another tab) already has a challenge.
          setPhone(targetPhone);
          startCooldown(result.error.retryAfterSeconds);
          setStep("otp");
        } else if (resend && result.error.status === 429) {
          startCooldown(result.error.retryAfterSeconds);
        }
      },
      "Unable to send the verification code. Please try again."
    );
  }

  function verify(code, onVerified) {
    if (verified.current) return false;
    return runRequest("verify", () => verifyCustomerOtpAction(phone, code), (result) => {
      if (result.ok) {
        verified.current = true;
        onVerified(result.data, phone);
      } else if (result.error.status === 429) {
        startCooldown(result.error.retryAfterSeconds, true);
      }
    }, "Unable to verify the code. Please try again.");
  }

  function completeName(name, onCompleted) {
    return runRequest("name", () => completeOnboardingAction(name), (result) => {
      if (result.ok) onCompleted(name, phone);
    }, "Unable to save your profile. Please try again.");
  }

  return {
    step, setStep, phone, pending, error, success, countdown,
    send: requestCode,
    resend: () => requestCode(phone, true),
    verify, completeName,
  };
}
