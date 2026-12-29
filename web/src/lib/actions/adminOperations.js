"use server";

import { z } from "zod";
import { revalidatePath, updateTag } from "next/cache";

import { adminVenueRequest, venuePermission } from "@/lib/dal/adminOperations";
import { verifySession } from "@/lib/dal/session";
import { venueTag } from "@/lib/dal/venues";
import { VENUE } from "@/config/venue.config";
import { normalizeCourt } from "@/lib/normalizers";
import { ok, fail } from "@/lib/actions/result";
import {
  adminDate, adminWalkInPreviewSchema, adminWalkInSchema,
  cancelAdminBookingSchema, courtPatchSchema, createHoursSchema, exceptionPatchSchema, exceptionSchema, updateHoursSchema, venueIdSchema,
} from "@/lib/schemas/admin-operations";

async function request({ venueId, permission, path, method, schema, input, idempotencyKey, refreshPath, refreshVenue }) {
  if (!venueIdSchema.safeParse(venueId).success) return fail(null, { message: "Invalid venue reference." });
  const parsed = schema?.safeParse(input);
  if (parsed && !parsed.success) {
    return fail(null, {
      status: 400, code: "bad_request", message: "Check the highlighted fields.",
      fieldErrors: parsed.error.flatten().fieldErrors,
    });
  }
  try {
    const payload = await adminVenueRequest(venueId, permission, path, {
      method, body: parsed?.data, idempotencyKey,
    });
    if (refreshVenue) updateTag(venueTag(VENUE.slug));
    if (refreshPath) revalidatePath(refreshPath);
    if (["/admin/schedule", "/admin/courts"].includes(refreshPath)) revalidatePath("/admin/overview");
    return ok(payload?.data ?? null);
  } catch (error) {
    const details = error.status >= 400 && error.status < 500 ? error.details : null;
    const fieldErrors = {};
    for (const issue of details?.errors || []) {
      const field = issue.path.split(".")[0];
      (fieldErrors[field] ||= []).push(issue.message);
    }
    const result = fail(error, {
      ...(Object.keys(fieldErrors).length ? { fieldErrors } : {}),
      ...(!error.status || error.status >= 500 ? { message: "The request could not be completed. Please retry." } : {}),
    });
    return { ...result, error: { ...result.error, expectedAmount: details?.expected_amount,
      ...(["COURT_BOOKING_CONFLICT", "CALENDAR_BOOKING_CONFLICT"].includes(details?.code) && { bookingConflict: {
        courtId: details.court_id, bookingId: details.booking_id, date: details.slot_date, start: details.start_time, end: details.end_time,
      } }),
    } };
  }
}

export async function saveCourt(venueId, courtId, input) {
  if (!venueIdSchema.safeParse(courtId).success) return fail(null, { message: "Invalid court reference." });
  const result = await request({
    venueId, permission: "manage_courts", path: `/courts/${courtId}`, method: "PATCH",
    schema: courtPatchSchema, input, refreshPath: "/admin/courts", refreshVenue: true,
  });
  return result.ok ? ok(normalizeCourt(result.data)) : result;
}

export async function reloadCourts(venueId) {
  const result = await request({ venueId, permission: "manage_courts", path: "/courts", refreshPath: "/admin/courts" });
  return result.ok ? ok(result.data.map(normalizeCourt)) : result;
}

export async function saveOperatingHours(venueId, id, input) {
  if (id && !venueIdSchema.safeParse(id).success) return fail(null, { message: "Invalid schedule reference." });
  return request({
    venueId, permission: "edit_schedule", input, path: id ? `/schedules/${id}` : "/schedules",
    method: id ? "PATCH" : "POST", schema: id ? updateHoursSchema : createHoursSchema, refreshPath: "/admin/schedule",
  });
}

export async function saveScheduleException(venueId, id, input) {
  if (id && !venueIdSchema.safeParse(id).success) return fail(null, { message: "Invalid exception reference." });
  return request({
    venueId, permission: "edit_schedule", input, schema: id ? exceptionPatchSchema : exceptionSchema,
    path: id ? `/exceptions/${id}` : "/exceptions", method: id ? "PATCH" : "POST", refreshPath: "/admin/schedule",
  });
}

export async function reloadScheduleException(venueId, id, date) {
  if (!venueIdSchema.safeParse(venueId).success || !venueIdSchema.safeParse(id).success || !adminDate.safeParse(date).success) {
    return fail(null, { message: "Invalid exception reference." });
  }
  try {
    // Start at the original date. Scan the venue list only if the record moved.
    for (const scope of [{ from: date, to: date }, {}]) {
      for (let page = 1; ; page += 1) {
        const query = new URLSearchParams({ ...scope, page: String(page), limit: "100" });
        const payload = await adminVenueRequest(venueId, "edit_schedule", `/exceptions?${query}`);
        const row = payload.data.find(exception => exception.id === id);
        if (row) return ok(row);
        if (!payload.meta.pagination.hasNextPage) break;
      }
    }
    return ok(null);
  } catch (error) {
    return fail(error, { ...(!error.status || error.status >= 500 ? { message: "Could not load the latest exception. Please retry." } : {}) });
  }
}

const revision = z.iso.datetime({ precision: 3 });
export async function deleteScheduleException(venueId, id, expected) {
  if (!revision.safeParse(expected).success) return fail(null, { message: "Reload the exception before deleting it." });
  if (!venueIdSchema.safeParse(id).success) return fail(null, { message: "Invalid exception reference." });
  return request({ venueId, permission: "edit_schedule", path: `/exceptions/${id}?expected_updated_at=${encodeURIComponent(expected)}`, method: "DELETE", refreshPath: "/admin/schedule" });
}

export async function getWalkInSlots(venueId, date) {
  if (!adminDate.safeParse(date).success) {
    return fail(null, { message: "Select a valid booking date." });
  }
  const query = new URLSearchParams({ date, kind: "walk_in" });
  return request({
    venueId, permission: "walk_in_entry",
    path: `/bookings/availability?${query}`,
  });
}

export async function previewWalkIn(venueId, input) {
  return request({
    venueId, permission: "walk_in_entry", method: "POST", path: "/bookings/walk-in/price-preview",
    schema: adminWalkInPreviewSchema, input,
  });
}

export async function createWalkIn(venueId, idempotencyKey, input) {
  if (!venueIdSchema.safeParse(idempotencyKey).success) {
    return fail(null, { message: "Invalid booking submission." });
  }
  const result = await request({
    venueId, idempotencyKey, permission: "walk_in_entry",
    method: "POST", path: "/bookings/walk-in",
    schema: adminWalkInSchema, input, refreshPath: "/admin/bookings",
  });
  if (result.ok) revalidatePath("/admin/overview");
  return result;
}

export async function cancelAdminBooking(venueId, bookingId, idempotencyKey, input) {
  if (!venueIdSchema.safeParse(venueId).success || !venueIdSchema.safeParse(bookingId).success || !venueIdSchema.safeParse(idempotencyKey).success) {
    return fail(null, { message: "Invalid cancellation reference." });
  }
  const session = await verifySession();
  if (!session) return fail(null, { status: 401, code: "unauthorized", message: "Your session has expired. Sign in to continue." });
  if (!venuePermission(session, venueId, "manage_bookings") || !venuePermission(session, venueId, "issue_credits")) {
    return fail(null, { status: 403, code: "forbidden", message: "You do not have permission to cancel bookings and issue credits at this venue." });
  }
  const result = await request({
    venueId, permission: "issue_credits", method: "POST", path: `/bookings/${bookingId}/cancel`,
    schema: cancelAdminBookingSchema, input, idempotencyKey, refreshPath: "/admin/bookings",
  });
  if (result.ok) revalidatePath("/admin/overview");
  return result;
}
