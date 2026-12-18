import { phoneSchema } from "./schemas/phone.js";

export const OTP_RESEND_SECONDS = 30;

export function nationalPhone(phone) {
  const parsed = phoneSchema.safeParse(phone);
  return parsed.success ? parsed.data.slice(3) : "";
}

export function maskCustomerPhone(phone) {
  const national = nationalPhone(phone);
  return national ? `+91 XXXXX ${national.slice(-5)}` : "+91 XXXXX XXXXX";
}

export function isCustomerOtpResponse(data) {
  return data?.user?.role === "customer" &&
    ["complete_onboarding", "resume_booking"].includes(data.next_step);
}

export function otpCooldown(seconds, now = Date.now()) {
  const duration = Number.isInteger(seconds) && seconds > 0 ? seconds : OTP_RESEND_SECONDS;
  return { expiresAt: new Date(now + duration * 1000).toISOString(), duration };
}
