/**
 * dal/rewardsAdmin.js — Staff/manager reward reads for the admin panel.
 *
 * Per-venue, permission-gated, and moderation-sensitive → uncached,
 * session-verified at the boundary (ADR-W002). The role check here is the
 * frontend gate; the backend independently enforces `edit_pricing` /
 * `manage_bookings` per route, so a stale client role can never over-read.
 */

import "server-only";
import { readVenuePanel } from "@/lib/dal/adminOperations";
import {
  normalizeModerationInstance,
  normalizeRewardMechanism,
} from "@/lib/normalizers";
/**
 * The venue's reward mechanisms (active and inactive). `edit_pricing`.
 * @returns {Promise<{ venueId: string, mechanisms: object[] }>}
 */
export async function getRewardMechanisms() {
  const { venueId, payload } = await readVenuePanel("edit_pricing", "rewards/mechanisms");
  return {
    venueId,
    mechanisms: payload.data.map(normalizeRewardMechanism),
  };
}

/**
 * Paginated moderation listing of the venue's reward instances.
 * `manage_bookings`.
 *
 * @param {{ search?: string, sort?: string, direction?: string, status?: string, voucherCode?: string, redeemed?: boolean, page?: number, limit?: number }} [filters]
 * @returns {Promise<{ venueId: string, instances: object[], pagination: object }>}
 */
export async function getRewardInstancesForModeration(filters = {}) {
  const params = new URLSearchParams();
  for (const key of ["search", "sort", "direction"]) {
    if (filters[key]) params.set(key, filters[key]);
  }
  if (filters.status) params.set("status", filters.status);
  if (filters.voucherCode) params.set("voucher_code", filters.voucherCode.trim().toUpperCase());
  if (filters.redeemed !== undefined) params.set("redeemed", String(filters.redeemed));
  params.set("page", String(filters.page || 1));
  params.set("limit", String(filters.limit || 20));

  const { venueId, payload } = await readVenuePanel("manage_bookings", "rewards/instances/moderation", params);
  return {
    venueId,
    instances: payload.data.map(normalizeModerationInstance),
    pagination: payload.meta.pagination,
  };
}
