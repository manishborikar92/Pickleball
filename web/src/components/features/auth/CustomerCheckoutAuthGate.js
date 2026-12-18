"use client";

import Link from "next/link";
import { Card, FormAlert } from "@/components/shared";
import { useCustomerOtp } from "@/hooks/useCustomerOtp";
import { PhoneForm } from "./steps/PhoneForm";
import { OtpForm } from "./steps/OtpForm";
import { NameForm } from "./steps/NameForm";

/**
 * CustomerCheckoutAuthGate — Inline phone verification and profile onboarding.
 * Calls server actions directly instead of going through AuthContext.
 */
export function CustomerCheckoutAuthGate({
  inline = false,
  onSuccess,
  showAdminLoginLink = false,
  collectName = true,
  initialPhone = "",
  initialStep = "phone",
}) {
  const auth = useCustomerOtp({ initialPhone, initialStep });
  const { step, phone, pending, countdown } = auth;

  function handleOtpSubmit(otpCode) {
    return auth.verify(otpCode, (data, verifiedPhone) => {
      // The verify response already carries the user + next_step, so there is no
      // need for a second /users/me round-trip via getSessionAction (ME-17).
      const nextStep = data.next_step;
      const existingName = data.user?.name || "";

      if (nextStep !== "complete_onboarding" && existingName) {
        if (onSuccess) {
          onSuccess({ name: existingName, phone: verifiedPhone, isNew: false });
        }
      } else {
        if (collectName) {
          auth.setStep("name");
        } else if (onSuccess) {
          onSuccess({ name: "", phone: verifiedPhone, isNew: true });
        }
      }
    });
  }

  function handleNameSubmit(fullName) {
    return auth.completeName(fullName, (name, verifiedPhone) => {
      onSuccess?.({ name, phone: verifiedPhone, isNew: true });
    });
  }

  const innerForm = (
    <div className="space-y-6">
      {step === "phone" && (
        <PhoneForm
          initialPhone={phone}
          onSubmit={auth.send}
          loading={Boolean(pending)}
          title="Verify to Continue"
          subtitle="Enter your phone to receive a 6-digit WhatsApp OTP."
        />
      )}

      {step === "otp" && (
        <OtpForm
          phone={phone}
          onSubmit={handleOtpSubmit}
          onResend={auth.resend}
          pending={pending}
          countdown={countdown}
          title="Enter Code"
        />
      )}

      {step === "name" && (
        <NameForm
          onSubmit={handleNameSubmit}
          loading={Boolean(pending)}
          title="Almost there!"
          subtitle="Tell us your name to finish your onboarding profile."
        />
      )}

      <FormAlert type="error" message={auth.error} />
      <FormAlert type="success" message={auth.success} />

      {showAdminLoginLink && (
        <div className="mt-4 text-center border-t border-line/40 pt-4">
          <p className="text-xs text-muted">
            Accessing admin portal?{" "}
            <Link
              href="/admin/login"
              className="font-bold text-accent hover:underline"
            >
              Admin Sign-In
            </Link>
          </p>
        </div>
      )}
    </div>
  );

  if (inline) {
    return innerForm;
  }

  return <Card className="p-8">{innerForm}</Card>;
}
