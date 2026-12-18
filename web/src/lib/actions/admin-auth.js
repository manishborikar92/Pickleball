"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE_NAMES } from "@/config/auth.config";
import { extractCookieValue } from "@/lib/auth";
import { clearSessionCookies, setSessionCookies } from "@/lib/cookies";
import { apiRequest } from "@/lib/dal/httpClient";
import { verifySession } from "@/lib/dal/session";
import { ok, fail } from "@/lib/actions/result";
import {
  adminChangePasswordSchema, adminEmailSchema, adminInvitationSchema,
  adminNewPasswordSchema, adminTokenSchema,
} from "@/lib/schemas/admin-auth";

const passwordInput = (formData) => ({
  password: formData.get("password"),
  confirmation: formData.get("password_confirm"),
});

const validationFailure = (error) => fail(null, {
  code: "validation_error", message: error.issues[0].message,
});

function requestFailure(error) {
  const messages = {
    INVALID_ACTIVATION_TOKEN: "This invitation is invalid or expired. Ask a super admin to resend it.",
    INVALID_RESET_TOKEN: "This reset link is invalid or expired. Request a new link.",
    INVALID_CURRENT_PASSWORD: "The current password is incorrect.",
    PASSWORD_UNCHANGED: "Choose a different password.",
    PASSWORD_TOO_WEAK: "Use at least 8 characters and at most 72 bytes.",
    PASSWORD_MISMATCH: "The passwords do not match.",
    EMAIL_ALREADY_EXISTS: "That email already belongs to an account or an invitation with a different assignment.",
    INVITATION_REVOKED: "This invitation was revoked or withdrawn. Use Resend invitation to reopen it.",
    FORCE_PASSWORD_CHANGE_REQUIRED: "Change your password before continuing.",
    RATE_LIMITED: "Too many requests. Please try again later.",
  };
  return fail(error, {
    message: messages[error?.code] || (error?.status === 403 ? "You don’t have permission for this action."
      : error?.status === 401 ? "Sign in as an administrator to continue."
        : "We couldn’t complete the request. Please try again."),
  });
}

async function authenticatedRequest(path, body) {
  const store = await cookies();
  return apiRequest(`/api/v1/auth/admin/${path}`, {
    method: "POST", body,
    accessToken: store.get(COOKIE_NAMES.ACCESS_TOKEN)?.value,
    refreshToken: store.get(COOKIE_NAMES.REFRESH_TOKEN)?.value,
    retryOnUnauthorized: true,
  });
}

export async function requestAdminResetAction(_state, formData) {
  const parsed = adminEmailSchema.safeParse(formData.get("email"));
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const { payload } = await apiRequest("/api/v1/auth/admin/forgot-password", {
      method: "POST", body: { email: parsed.data },
    });
    return ok({ message: payload.message });
  } catch (error) {
    return requestFailure(error);
  }
}

async function confirmPassword(path, formData) {
  const token = adminTokenSchema.safeParse(formData.get("token"));
  if (!token.success) {
    return requestFailure({ code: path === "activate" ? "INVALID_ACTIVATION_TOKEN" : "INVALID_RESET_TOKEN" });
  }
  const parsed = adminNewPasswordSchema.safeParse(passwordInput(formData));
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    await apiRequest(`/api/v1/auth/admin/${path}`, {
      method: "POST",
      body: { token: token.data, password: parsed.data.password, password_confirm: parsed.data.confirmation },
    });
    await clearSessionCookies();
    return ok({ message: path === "activate" ? "Your account is active. You can sign in now."
      : "Your password was reset. Sign in with your new password." });
  } catch (error) {
    return requestFailure(error);
  }
}

export async function activateAdminAction(_state, formData) {
  return confirmPassword("activate", formData);
}

export async function resetAdminPasswordAction(_state, formData) {
  return confirmPassword("reset-password", formData);
}

export async function changeAdminPasswordAction(_state, formData) {
  const parsed = adminChangePasswordSchema.safeParse({
    currentPassword: formData.get("current_password"), ...passwordInput(formData),
  });
  if (!parsed.success) return validationFailure(parsed.error);
  try {
    const { payload, setCookie } = await authenticatedRequest("change-password", {
      current_password: parsed.data.currentPassword,
      new_password: parsed.data.password,
      new_password_confirm: parsed.data.confirmation,
    });
    const refreshToken = extractCookieValue(setCookie, COOKIE_NAMES.REFRESH_TOKEN);
    if (!refreshToken) {
      await clearSessionCookies();
      return fail(null, { message: "Your password changed. Please sign in again." });
    }
    await setSessionCookies({ accessToken: payload.data.access_token, refreshToken, user: payload.data.user });
  } catch (error) {
    return requestFailure(error);
  }
  redirect("/admin");
}

export async function inviteAdminAction(_state, formData) {
  const parsed = adminInvitationSchema.safeParse({
    email: formData.get("email"), name: formData.get("name"), role: formData.get("role"),
    venue_id: formData.get("venue_id"), resend: formData.get("intent") === "resend",
  });
  if (!parsed.success) return validationFailure(parsed.error);
  const session = await verifySession();
  if (!session) return requestFailure({ status: 401 });
  if (session.forcePasswordChange) return requestFailure({ code: "FORCE_PASSWORD_CHANGE_REQUIRED" });
  if (!session.venueRoles.some(({ role, venueId }) => role === "super_admin" && venueId === parsed.data.venue_id)) {
    return requestFailure({ status: 403 });
  }
  try {
    const { payload, status } = await authenticatedRequest("invitations", parsed.data);
    return ok({ ...payload.data, message: payload.message, queued: status === 201 || status === 202 });
  } catch (error) {
    return requestFailure(error);
  }
}
