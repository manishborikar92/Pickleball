/**
 * dal/notifications.js — Admin notification settings + dispatch-log reads for
 * the settings panel.
 *
 * Per-venue, permission-gated, and moderation-sensitive → uncached,
 * session-verified at the boundary (ADR-W002). The role check here is the
 * frontend gate; the backend independently enforces `manage_venues` (settings)
 * / `manage_bookings` (log) per route, so a stale client role can never over-read.
 */

import "server-only";
import { readVenuePanel } from "@/lib/dal/adminOperations";
import {
  normalizeNotificationLogRow,
  normalizeNotificationSettings,
} from "@/lib/normalizers";
/**
 * The venue's notification toggle settings (reminders + review requests).
 * `manage_venues`. Returns both-off defaults when no row exists yet.
 * @returns {Promise<{ venueId: string, settings: object }>}
 */
export async function getNotificationSettings() {
  const { venueId, payload } = await readVenuePanel("manage_venues", "notifications/settings");
  return {
    venueId,
    settings: normalizeNotificationSettings(payload.data),
  };
}

/**
 * Recent notification dispatch activity for the venue, plus per-status counts.
 * `manage_bookings`.
 * @param {{ limit?: number, page?: number, status?: string }} [opts]
 * @returns {Promise<{ venueId: string, rows: object[], summary: object }>}
 */
export async function getNotificationLog({ status, page = 1, limit = 8 } = {}) {
  const { venueId, payload } = await readVenuePanel("manage_bookings", "notifications/log", {
    ...(status && { status }), page, limit,
  });
  return {
    venueId,
    pagination: payload.meta.pagination,
    rows: payload.data.map(normalizeNotificationLogRow),
    summary: payload.meta?.summary || {},
  };
}
