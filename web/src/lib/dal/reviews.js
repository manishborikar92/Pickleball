/**
 * dal/reviews.js — Review reads.
 *
 * Owner-scoped review reads are uncached and session-verified.
 */

import "server-only";
import { cookies } from "next/headers";

import { apiRequest } from "@/lib/dal/httpClient";
import { verifySession } from "@/lib/dal/session";
import { normalizeReviewResponse } from "@/lib/normalizers";
import { COOKIE_NAMES } from "@/config/auth.config";

/**
 * The authenticated user's own review for a booking, or `null` when none
 * exists yet — a normal state for the review page, not an error. The backend
 * scopes `/reviews/me` to the caller, so another user's review also resolves
 * to `null` here (surfaced as 404 upstream).
 *
 * @param {string} bookingId
 * @returns {Promise<object|null>} Normalized review or null.
 */
export async function getMyBookingReview(bookingId) {
  const session = await verifySession();
  if (!session) {
    const err = new Error("Authentication required");
    err.code = "unauthorized";
    throw err;
  }

  const store = await cookies();
  const tokens = {
    accessToken: store.get(COOKIE_NAMES.ACCESS_TOKEN)?.value || "",
    refreshToken: store.get(COOKIE_NAMES.REFRESH_TOKEN)?.value || "",
  };

  try {
    const { payload } = await apiRequest(
      `/api/v1/reviews/me?booking_id=${encodeURIComponent(bookingId)}`,
      { ...tokens, retryOnUnauthorized: true },
    );
    return normalizeReviewResponse(payload.data);
  } catch (error) {
    if (error?.code === "not_found") return null;
    throw error;
  }
}
