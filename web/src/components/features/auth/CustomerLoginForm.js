"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Card, FormAlert } from "@/components/shared";
import { useCustomerOtp } from "@/hooks/useCustomerOtp";
import { safeNext } from "@/lib/safeNext";
import { PhoneForm } from "./steps/PhoneForm";
import { OtpForm } from "./steps/OtpForm";

/**
 * CustomerLoginForm — Phone + OTP authentication using server actions directly.
 */
export function CustomerLoginForm({ onSuccess, showAdminLink = false, inline = false }) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const auth = useCustomerOtp();
  const { step, phone, pending, countdown } = auth;

  function handleOtpSubmit(otpCode) {
    return auth.verify(otpCode, ({ next_step: nextStep }, verifiedPhone) => {
      if (onSuccess) {
        onSuccess({ phone: verifiedPhone, isNew: nextStep === "complete_onboarding" });
      } else {
        const next = safeNext(searchParams.get("next"), "/dashboard/overview");
        if (nextStep === "complete_onboarding") {
          router.push(`/onboarding?next=${encodeURIComponent(next)}`);
        } else {
          router.push(next);
        }
        router.refresh();
      }
    });
  }

  const content = (
    <div className="space-y-6">
      {step === "phone" && (
        <PhoneForm
          onSubmit={auth.send}
          loading={Boolean(pending)}
        />
      )}

      {step === "otp" && (
        <OtpForm
          phone={phone}
          onSubmit={handleOtpSubmit}
          onResend={auth.resend}
          pending={pending}
          countdown={countdown}
        />
      )}

      <FormAlert type="error" message={auth.error} />
      <FormAlert type="success" message={auth.success} />

      {showAdminLink && (
        <div className="mt-4 border-t border-line/40 pt-4 text-center">
          <p className="text-xs text-muted">
            Accessing the admin portal?{" "}
            <Link
              href="/admin/login"
              className="font-bold text-accent hover:underline"
            >
              Admin Sign-In →
            </Link>
          </p>
        </div>
      )}
    </div>
  );

  if (inline) return content;
  return <Card className="p-8">{content}</Card>;
}
