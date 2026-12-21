/**
 * auth.js — Pure auth utility functions.
 *
 * NO framework imports (no next/headers, no next/server).
 * Safe to import from ANY context: proxy, server components, server actions, tests.
 */

import { COOKIE_NAMES, COOKIE_MAX_AGE, CUSTOMER_ROLE, REFRESH_BUFFER_SECONDS } from "../config/auth.config.js";
import { getSetCookieHeader } from "./httpHeaders.js";

/**
 * Constructs cookie options for secure HttpOnly cookies.
 *
 * `secure` is enabled whenever the app is served over HTTPS. We treat any
 * non-development environment as HTTPS (so staging/preview deploys also get
 * `Secure`, closing HI-1), and allow an explicit `COOKIE_SECURE` override.
 *
 * `sameSite` defaults to "lax" — required so cookies survive the top-level GET
 * navigations the app depends on, including post-login redirects. Privileged
 * markers may opt into "strict".
 *
 * @param {number} maxAge - Cookie lifetime in seconds.
 * @param {{ sameSite?: "lax" | "strict" | "none" }} [options]
 */
export function secureCookieOptions(maxAge, { sameSite = "lax" } = {}) {
  const secure = process.env.COOKIE_SECURE
    ? process.env.COOKIE_SECURE === "true"
    : process.env.NODE_ENV !== "development";

  return {
    httpOnly: true,
    secure,
    sameSite,
    path: "/",
    maxAge,
  };
}

/**
 * Resolves the backend API base URL from environment variables.
 */
export function getApiBaseUrl() {
  return process.env.API_BASE_URL
    || "http://localhost:5000";
}

/**
 * Extracts a named value from a Set-Cookie response header string.
 */
export function extractCookieValue(setCookieHeader, name) {
  if (!setCookieHeader) return "";
  const match = setCookieHeader.match(new RegExp(`${name}=([^;]*)`));
  return match?.[1] || "";
}

/**
 * Decodes a JWT payload without signature verification.
 * Used only for reading the `exp` claim — the backend validates the signature.
 */
function decodeJwtPayload(token) {
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const payload = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    return JSON.parse(atob(payload));
  } catch {
    return null;
  }
}

/**
 * Checks whether a JWT access token is expired (or will expire within the buffer).
 */
export function isTokenExpired(token) {
  if (!token) return true;
  const payload = decodeJwtPayload(token);
  if (!payload?.exp) return true;
  return payload.exp * 1000 < Date.now() + REFRESH_BUFFER_SECONDS * 1000;
}

/**
 * Reads the canonical role from an API-authenticated user object.
 * Role values are server-authoritative; this helper is only used to populate
 * optimistic cookies after an API response has already been accepted.
 */
export function resolveRole(user) {
  return typeof user?.role === "string" && user.role.length > 0
    ? user.role
    : "";
}

/** Exchange an opaque refresh credential. Cookie persistence belongs to its caller. */
export async function exchangeRefreshToken(refreshToken) {
  if (!refreshToken) return null;
  try {
    const response = await fetch(`${getApiBaseUrl()}/api/v1/auth/refresh`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Cookie: `${COOKIE_NAMES.REFRESH_TOKEN}=${refreshToken}`,
      },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const { data } = await response.json();
    const role = resolveRole(data?.user);
    if (!role || typeof data?.access_token !== "string" || !data.access_token) return null;
    const rotatedRefreshToken = extractCookieValue(getSetCookieHeader(response.headers), COOKIE_NAMES.REFRESH_TOKEN);
    return {
      accessToken: data.access_token,
      refreshToken: rotatedRefreshToken || refreshToken,
      refreshTokenRotated: Boolean(rotatedRefreshToken),
      role,
      adminRole: role !== CUSTOMER_ROLE ? role : "",
      onboarded: Boolean(data.user.onboarding_complete),
    };
  } catch {
    return null;
  }
}

/** Apply the same security attributes in either writable Next cookie context. */
export function setRefreshedCookies(store, tokens) {
  store.set(COOKIE_NAMES.ACCESS_TOKEN, tokens.accessToken, secureCookieOptions(COOKIE_MAX_AGE.ACCESS_TOKEN));
  // Grace responses carry no successor cookie. Do not persist their old credential.
  if (tokens.refreshTokenRotated) {
    store.set(COOKIE_NAMES.REFRESH_TOKEN, tokens.refreshToken, secureCookieOptions(COOKIE_MAX_AGE.REFRESH_TOKEN));
  }
  store.set(COOKIE_NAMES.AUTH_ROLE, tokens.role, secureCookieOptions(COOKIE_MAX_AGE.SESSION));
  if (tokens.adminRole) {
    store.set(COOKIE_NAMES.ADMIN_ROLE, tokens.adminRole, secureCookieOptions(COOKIE_MAX_AGE.SESSION, { sameSite: "strict" }));
  } else {
    store.delete({ name: COOKIE_NAMES.ADMIN_ROLE, path: "/" });
  }
  store.set(COOKIE_NAMES.USER_ONBOARDED, String(tokens.onboarded), secureCookieOptions(COOKIE_MAX_AGE.SESSION));
}
