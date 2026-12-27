/**
 * dal/rewardsAdmin.js — Staff/manager reward reads for the admin panel.
 *
 * Per-venue, permission-gated, and moderation-sensitive → uncached,
 * session-verified at the boundary (ADR-W002). The role check here is the
 * frontend gate; the backend independently enforces `edit_pricing` /
 * `manage_bookings` per route, so a stale client role can never over-read.
 */

import "server-only";
import { adminVenueRequest } from "@/lib/dal/adminOperations";
import {
  normalizeModerationInstance,
  normalizeRewardMechanism,
} from "@/lib/normalizers";
/**
 * The venue's reward mechanisms (active and inactive). `edit_pricing`.
 * @returns {Promise<{ venueId: string, mechanisms: object[] }>}
 */
export async function getRewardMechanisms(venueId) {
  const payload = await adminVenueRequest(venueId, "edit_pricing", "/reward-mechanisms");
  return {
    venueId,
    mechanisms: payload.data.map(normalizeRewardMechanism),
  };
}

/**
 * Paginated moderation listing of the venue's reward instances.
 * `manage_bookings`.
 *
 * @param {{ search?: string, sort?: string, direction?: string, status?: string, voucherCode?: string, page?: number, limit?: number }} [filters]
 * @returns {Promise<{ venueId: string, instances: object[], pagination: object }>}
 */
export async function getRewardInstancesForModeration(venueId, filters = {}) {
  const params = new URLSearchParams();
  for (const key of ["search", "sort", "direction"]) {
    if (filters[key]) params.set(key, filters[key]);
  }
  if (filters.status === "redeemed") {
    params.set("status", "revealed");
    params.set("redeemed", "true");
  } else if (filters.status) {
    params.set("status", filters.status);
    if (filters.status === "revealed") params.set("redeemed", "false");
  }
  if (filters.voucherCode) params.set("voucher_code", filters.voucherCode.trim().toUpperCase());
  params.set("page", String(filters.page || 1));
  params.set("limit", String(filters.limit || 20));

  const payload = await adminVenueRequest(venueId, "manage_bookings", "/reward-instances?" + params);
  return {
    venueId,
    instances: payload.data.map(normalizeModerationInstance),
    pagination: payload.meta.pagination,
  };
}
