/**
 * dal/rewards.js — User-scoped reward reads with authorization.
 *
 * Per-user and reveal-sensitive → uncached, session-verified at the boundary
 * (ADR-W002). The backend scopes reads to the caller, so no extra ownership
 * check is needed here.
 */

import "server-only";
import { cookies } from "next/headers";

import { apiRequest } from "@/lib/dal/httpClient";
import { verifySession } from "@/lib/dal/session";
import { normalizeMyRewardsResponse } from "@/lib/normalizers";
import { COOKIE_NAMES } from "@/config/auth.config";

async function readTokens() {
  const store = await cookies();
  return {
    accessToken: store.get(COOKIE_NAMES.ACCESS_TOKEN)?.value || "",
    refreshToken: store.get(COOKIE_NAMES.REFRESH_TOKEN)?.value || "",
  };
}

function requireSession(session) {
  if (!session) {
    const err = new Error("Authentication required");
    err.code = "unauthorized";
    throw err;
  }
}

export async function getMyRewards({ status, bookingId, page = 1, limit = 20 } = {}) {
  requireSession(await verifySession());
  const params = new URLSearchParams({ page, limit });
  if (status) params.set("status", status);
  if (bookingId) params.set("booking_id", bookingId);
  const { payload } = await apiRequest(`/api/v1/rewards/instances?${params}`, {
    ...await readTokens(),
    retryOnUnauthorized: true,
  });
  return { rewards: normalizeMyRewardsResponse(payload.data), pagination: payload.meta.pagination };
}

// Booking confirmation remains available during a reward service failure.
export async function getRewardsForBooking(bookingId) {
  if (!bookingId) return [];
  try {
    const { rewards } = await getMyRewards({ bookingId, limit: 100 });
    return rewards;
  } catch {
    return [];
  }
}
