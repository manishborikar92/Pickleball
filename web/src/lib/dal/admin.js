/**
 * dal/admin.js — Admin overview read (ME-3).
 *
 * The backend does not yet expose an admin-analytics endpoint (revenue,
 * utilization, or pending aggregates),
 * so this DAL sources the data that genuinely exists — the venue's real courts,
 * from the live venue read — and derives `activeCourts` from them. Aggregate
 * KPIs that require a backend endpoint are surfaced as `null` (rendered as "—")
 * rather than fabricated numbers, so the admin console never shows fiction.
 *
 * When a `GET /admin/overview` (or equivalent) endpoint lands, swap the body of
 * `getAdminOverview` to call it; the return shape is already the contract the
 * admin components consume.
 */

import "server-only";

import { verifySession } from "@/lib/dal/session";
import { getLiveVenue, getLiveVenueById } from "@/lib/dal/venues";
import { venuePermission } from "@/lib/dal/adminOperations";
import { ApiError } from "@/lib/dal/httpClient";
import { VENUE } from "@/config/venue.config";

/** @param {() => ReturnType<typeof getLiveVenue>} readVenue */
async function readAvailableVenue(readVenue) {
  try {
    return await readVenue();
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/**
 * @param {import("./session").Session} session
 * @param {import("./session").Session["venueRoles"]} assignments
 */
async function getOverviewVenue(session, assignments) {
  if (assignments.length > 1) {
    const launchVenue = await readAvailableVenue(() => getLiveVenue(VENUE.slug));
    if (launchVenue && venuePermission(session, launchVenue.id, "manage_bookings")) return launchVenue;
  }

  for (const { venueId } of assignments) {
    const venue = await readAvailableVenue(() => getLiveVenueById(venueId));
    if (venue) return venue;
  }
  throw new ApiError("No active venue is available for this admin overview", { status: 404, code: "not_found" });
}

/**
 * @typedef {Object} AdminOverview
 * @property {{ revenueToday: number|null, utilization: string|null, pendingBookings: number|null, activeCourts: number }} stats
 * @property {object[]} bookings
 * @property {object[]} courts
 */

/**
 * Admin operational overview. Requires the `manage_bookings` permission.
 * @returns {Promise<AdminOverview>}
 */
export async function getAdminOverview() {
  const session = await verifySession();
  if (!session || session.forcePasswordChange || !session.permissions.includes("manage_bookings")) {
    const err = new Error("Not authorized to view admin overview");
    err.code = "forbidden";
    throw err;
  }

  const assignments = session.venueRoles.filter(({ permissions }) => permissions.includes("manage_bookings"));
  if (!assignments.length) {
    const err = new Error("Not authorized to view this venue");
    err.code = "forbidden";
    throw err;
  }
  const venue = await getOverviewVenue(session, assignments);
  const courts = (venue.courts || []).map((court) => ({
    id: court.id,
    name: court.name,
    status: court.status || "active",
    environment: court.environment,
    surfaceType: court.surfaceType,
  }));

  return {
    stats: {
      // Real, derivable-now metric.
      activeCourts: courts.filter((court) => court.status === "active").length,
      // Require a backend analytics endpoint — null → rendered as "—".
      revenueToday: null,
      utilization: null,
      pendingBookings: null,
    },
    bookings: [],
    courts,
  };
}
