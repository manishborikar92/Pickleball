/**
 * dal/notifications.js — Admin notification settings + dispatch-log reads for
 * the Notifications page.
 *
 * Per-venue, permission-gated, and moderation-sensitive → uncached,
 * session-verified at the boundary (ADR-W002). The role check here is the
 * frontend gate; the backend independently enforces `manage_venues` (settings)
 * / `manage_bookings` (log) per route, so a stale client role can never over-read.
 */

import "server-only";
import { adminVenueRequest } from "@/lib/dal/adminOperations";
import {
  normalizeNotificationLogRow,
  normalizeNotificationSettings,
} from "@/lib/normalizers";
/**
 * The venue's notification toggle settings (reminders + review requests).
 * `manage_venues`. Returns both-off defaults when no row exists yet.
 * @returns {Promise<{ venueId: string, settings: object }>}
 */
export async function getNotificationSettings(venueId) {
  const payload = await adminVenueRequest(venueId, "manage_venues", "/notification-settings");
  return {
    venueId,
    settings: normalizeNotificationSettings(payload.data),
  };
}

/**
 * Recent notification dispatch activity for the venue, plus per-status counts.
 * `manage_bookings`.
 * @param {{ limit?: number, page?: number, status?: string, type?: string }} [opts]
 * @returns {Promise<{ venueId: string, rows: object[], pagination: object, summary: object }>}
 */
export async function getNotificationLog(venueId, { status, type, page = 1, limit = 8 }) {
  const payload = await adminVenueRequest(venueId, "manage_bookings", "/notifications?" + new URLSearchParams({
    ...(status && { status }), ...(type && { type }), page, limit,
  }));
  return {
    venueId,
    pagination: payload.meta.pagination,
    rows: payload.data.map(normalizeNotificationLogRow),
    summary: payload.meta?.summary || {},
  };
}
