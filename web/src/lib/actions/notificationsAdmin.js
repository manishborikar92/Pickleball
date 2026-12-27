"use server";

/**
 * lib/actions/notificationsAdmin.js — Admin notification-settings mutations
 * (route-independent, ADR-W009).
 *
 * Gates on a real session + frontend permission (CR-3) before calling the
 * backend, which independently enforces `manage_venues` on the route — a stale
 * client role can never over-write. Input is validated authoritatively with the
 * shared `notificationSettingsSchema` (HI-2). The settings read these actions
 * affect is an uncached DAL read.
 */

import { adminVenueRequest } from "@/lib/dal/adminOperations";
import { venueIdSchema } from "@/lib/schemas/admin-operations";
import { normalizeNotificationSettings } from "@/lib/normalizers";
import { notificationSettingsSchema } from "@/lib/schemas";
import { ok, fail } from "@/lib/actions/result";

export async function updateNotificationSettingsAction(venueId, input) {
  if (!venueIdSchema.safeParse(venueId).success) {
    return fail(null, { code: "bad_request", message: "Invalid venue reference." });
  }
  const parsed = notificationSettingsSchema.safeParse(input);
  if (!parsed.success) {
    return fail(null, {
      code: "bad_request",
      message: parsed.error.issues[0]?.message || "Please change at least one setting.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }

  try {
    const payload = await adminVenueRequest(venueId, "manage_venues", "/notification-settings", { method: "PATCH", body: parsed.data });
    return ok(normalizeNotificationSettings(payload.data));
  } catch (error) {
    if (error?.code === "bad_request") {
      return fail(error);
    }
    if (error?.code === "forbidden" || error?.code === "not_found") {
      return fail(error, { message: "You cannot change notification settings for this venue." });
    }
    return fail(error, { message: "We couldn't save the notification settings. Please try again." });
  }
}
