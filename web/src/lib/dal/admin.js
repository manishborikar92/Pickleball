import "server-only";

import { verifySession } from "@/lib/dal/session";
import { getLiveVenue } from "@/lib/dal/venues";
import { adminVenueRequest, venuePermission } from "@/lib/dal/adminOperations";
import { ApiError } from "@/lib/dal/httpClient";
import { VENUE } from "@/config/venue.config";

async function readAvailableVenue(read) {
  try {
    return await read();
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/**
 * @param {import("./session").Session} session
 * @param {import("./session").Session["venueRoles"]} assignments
 */
async function readOverview(session, assignments) {
  const read = (venueId) => readAvailableVenue(async () => {
    const { data } = await adminVenueRequest(venueId, "manage_bookings", "/overview");
    return data;
  });
  let launchId;
  if (assignments.length > 1) {
    const launchVenue = await readAvailableVenue(() => getLiveVenue(VENUE.slug));
    if (launchVenue && venuePermission(session, launchVenue.id, "manage_bookings")) {
      launchId = launchVenue.id;
      const overview = await read(launchId);
      if (overview) return overview;
    }
  }

  for (const { venueId } of assignments) {
    if (venueId === launchId) continue;
    const overview = await read(venueId);
    if (overview) return overview;
  }
  throw new ApiError("No active venue is available for this admin overview", { status: 404, code: "not_found" });
}

/**
 * Admin operational overview. Requires the `manage_bookings` permission.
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
  return readOverview(session, assignments);
}
