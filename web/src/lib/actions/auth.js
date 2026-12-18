"use server";

/**
 * lib/actions/auth.js — Authentication mutation actions (route-independent).
 *
 * Relocated out of `app/(auth)/actions.js` so that reusable components and route
 * files both import from `@/lib/actions/*` and nothing under components/lib/hooks
 * imports from `@/app/` (ADR-W009). Each action: validate → call backend →
 * persist cookies → return the typed result (or redirect).
 */

import { cookies } from "next/headers";
import { redirect } from "next/navigation";

import { apiRequest } from "@/lib/dal/httpClient";
import { verifySession } from "@/lib/dal/session";
import { COOKIE_NAMES, CUSTOMER_ROLE } from "@/config/auth.config";
import { extractCookieValue, resolveRole } from "@/lib/auth";
import { setSessionCookies, clearSessionCookies } from "@/lib/cookies";
import { adminDestination, ADMIN_CHANGE_PASSWORD_PATH } from "@/lib/admin-navigation";
import { adminLockoutMessage } from "@/lib/admin-lockout";
import { phoneSchema, otpSchema, nameSchema } from "@/lib/schemas";
import { ok, fail } from "@/lib/actions/result";
import { isCustomerOtpResponse } from "@/lib/customerOtp";

function otpFailure(error) {
  const result = fail(error);
  const retryAfter = error?.details?.retry_after_seconds;
  if (Number.isInteger(retryAfter) && retryAfter > 0) {
    result.error.retryAfterSeconds = retryAfter;
  }
  return result;
}

export async function sendCustomerOtpAction(phone) {
  const parsed = phoneSchema.safeParse(phone);
  if (!parsed.success) {
    return fail(null, { code: "bad_request", message: parsed.error.issues[0]?.message });
  }
  try {
    const { payload } = await apiRequest("/api/v1/auth/otp/send", {
      method: "POST",
      body: { phone: parsed.data },
    });
    return ok(payload.data);
  } catch (error) {
    return otpFailure(error);
  }
}

export async function verifyCustomerOtpAction(phone, otp) {
  const parsedPhone = phoneSchema.safeParse(phone);
  const parsedOtp = otpSchema.safeParse(otp);
  if (!parsedPhone.success || !parsedOtp.success) {
    return fail(null, {
      code: "bad_request",
      message: parsedOtp.success
        ? "Enter a valid phone number."
        : "Enter the 6-digit verification code.",
    });
  }

  try {
    const { payload, setCookie } = await apiRequest("/api/v1/auth/otp/verify", {
      method: "POST",
      body: { phone: parsedPhone.data, otp: parsedOtp.data },
    });

    if (!isCustomerOtpResponse(payload.data)) {
      throw new Error("Invalid customer authentication response.");
    }

    await setSessionCookies({
      accessToken: payload.data.access_token,
      refreshToken: extractCookieValue(setCookie, COOKIE_NAMES.REFRESH_TOKEN),
      user: payload.data.user,
      role: CUSTOMER_ROLE,
    });

    return ok({ user: payload.data.user, next_step: payload.data.next_step });
  } catch (error) {
    return otpFailure(error);
  }
}

export async function completeOnboardingAction(name) {
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) {
    return fail(null, { code: "bad_request", message: parsed.error.issues[0]?.message });
  }

  try {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get(COOKIE_NAMES.ACCESS_TOKEN)?.value || "";
    const { payload } = await apiRequest("/api/v1/auth/onboarding", {
      method: "POST",
      body: { name: parsed.data },
      accessToken,
    });

    const role = resolveRole(payload.data.user);
    if (!role) {
      throw new Error("Onboarding response did not include a role.");
    }
    await setSessionCookies({ accessToken, user: payload.data.user, role });
    return ok(payload.data);
  } catch (error) {
    return fail(error);
  }
}

export async function updateProfileAction(name) {
  const parsed = nameSchema.safeParse(name);
  if (!parsed.success) {
    return fail(null, { code: "bad_request", message: parsed.error.issues[0]?.message });
  }

  const session = await verifySession();
  if (!session?.user) {
    return fail(null, { code: "unauthorized", message: "Authentication required." });
  }

  try {
    const cookieStore = await cookies();
    const accessToken = cookieStore.get(COOKIE_NAMES.ACCESS_TOKEN)?.value || "";
    const refreshToken = cookieStore.get(COOKIE_NAMES.REFRESH_TOKEN)?.value || "";
    const { payload } = await apiRequest("/api/v1/users/me", {
      method: "PATCH",
      body: { name: parsed.data },
      accessToken,
      refreshToken,
      retryOnUnauthorized: true,
    });

    return ok(payload.data);
  } catch (error) {
    return fail(error);
  }
}

export async function signOutCustomerAction() {
  await revokeAndClear();
  redirect("/");
}

export async function signOutAdminAction() {
  await revokeAndClear();
  redirect("/admin/login");
}

/**
 * Revokes the refresh token server-side and clears local cookies. Surfaces a
 * failure via console (ME-16) while still clearing locally — the short 15-min
 * access TTL bounds any residual validity.
 */
async function revokeAndClear() {
  const cookieStore = await cookies();
  const refreshToken = cookieStore.get(COOKIE_NAMES.REFRESH_TOKEN)?.value || "";

  if (refreshToken) {
    try {
      await apiRequest("/api/v1/auth/logout", { method: "POST", refreshToken });
    } catch (error) {
      console.error("Logout revocation failed (clearing local session anyway):", error?.message);
    }
  }
  await clearSessionCookies();
}

export async function signInAdminAction(_prevState, formData) {
  const email = String(formData?.get("email") || "");
  const password = String(formData?.get("password") || "");
  const next = adminDestination(formData?.get("next"));
  let forcePasswordChange = false;

  try {
    const { payload, setCookie } = await apiRequest("/api/v1/auth/admin/login", {
      method: "POST",
      body: { email, password },
    });

    const role = resolveRole(payload.data.user);
    if (!role || role === CUSTOMER_ROLE) {
      throw new Error("Admin authentication response did not include an admin role.");
    }
    await setSessionCookies({
      accessToken: payload.data.access_token,
      refreshToken: extractCookieValue(setCookie, COOKIE_NAMES.REFRESH_TOKEN),
      user: payload.data.user,
      role,
    });
    forcePasswordChange = payload.data.next_step === "force_password_change";
  } catch (error) {
    const messages = {
      ACCOUNT_LOCKED: adminLockoutMessage(error?.details?.locked_until),
      ACCOUNT_NOT_ACTIVATED: "Activate your account using the link in your invitation email.",
      ACCOUNT_SUSPENDED: "This account is suspended. Contact your administrator.",
      RATE_LIMITED: "Too many sign-in attempts. Please try again shortly.",
    };
    const message = messages[error?.code] || (error?.status === 401 || error?.status === 400
      ? "Invalid email or password."
      : "Unable to sign in right now. Please try again.");
    return { success: false, error: message };
  }

  // redirect() throws NEXT_REDIRECT; keep it OUTSIDE the try so it propagates.
  redirect(forcePasswordChange ? ADMIN_CHANGE_PASSWORD_PATH : next);
}
