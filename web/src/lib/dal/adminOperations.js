import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { VENUE } from "@/config/venue.config";
import { COOKIE_NAMES } from "@/config/auth.config";
import { apiRequest, ApiError } from "@/lib/dal/httpClient";
import { verifySession, requireRouteAccess } from "@/lib/dal/session";
import { getLiveVenue } from "@/lib/dal/venues";
import { adminTabs } from "@/lib/admin-navigation";
import { normalizeCourt } from "@/lib/normalizers";

export function venuePermission(session, venueId, permission) {
  return Boolean(session && !session.forcePasswordChange && session.venueRoles.some((role) => (
    role.venueId === venueId && role.permissions.includes(permission)
  )));
}

async function authorizedRequest(venueId, permission, path, options = {}) {
  const session = await verifySession();
  if (!session) throw new ApiError("Your session has expired. Sign in to continue.", { status: 401, code: "unauthorized" });
  if (!venuePermission(session, venueId, permission)) {
    throw new ApiError("You do not have this permission at the venue.", { status: 403, code: "forbidden" });
  }
  const store = await cookies();
  const { payload } = await apiRequest(path, {
    ...options,
    accessToken: store.get(COOKIE_NAMES.ACCESS_TOKEN)?.value,
    refreshToken: store.get(COOKIE_NAMES.REFRESH_TOKEN)?.value,
    retryOnUnauthorized: true,
  });
  return payload;
}

export function adminVenueRequest(venueId, permission, path, options) {
  return authorizedRequest(venueId, permission, `/api/v1/admin/venues/${venueId}${path}`, options);
}

export const getOperationsVenue = () => getLiveVenue(VENUE.slug);

export const getLaunchAssignment = cache(async (session) => {
  const venue = await getOperationsVenue().catch(error => {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  });
  return session.venueRoles.find(entry => entry.venueId === venue?.id);
});

export async function getAdminPage(page, searchParams) {
  const session = await requireRouteAccess("/admin/" + page);
  const [venue, params] = await Promise.all([getOperationsVenue(), searchParams]);
  const assignment = session.venueRoles.find(role => role.venueId === venue.id);
  const permissions = assignment?.permissions ?? [];
  return { venue, params, permissions, ...adminTabs(page, permissions, params.tab) };
}

export async function getAdminCourts(venueId) {
  const { data } = await adminVenueRequest(venueId, "manage_courts", "/courts");
  return data.map(normalizeCourt);
}

export async function getBaseRates(venueId) {
  try {
    const { data } = await adminVenueRequest(venueId, "edit_pricing", "/base-rates");
    return { rows: data };
  } catch {
    return { error: "Could not load base rates. Please retry." };
  }
}

export async function getAdminPricingList(venueId, path, page) {
  try {
    const payload = await adminVenueRequest(venueId, "edit_pricing", `${path}?page=${page}`);
    return { rows: payload.data, pagination: payload.meta.pagination };
  } catch {
    return { error: "Could not load this list. Please retry." };
  }
}

export async function getAdminSchedule(venueId, query) {
  const [schedules, exceptions] = await Promise.all([
    adminVenueRequest(venueId, "edit_schedule", "/schedules"),
    query === null ? null : adminVenueRequest(venueId, "edit_schedule", `/exceptions?${query}`),
  ]);
  return { calendar: schedules.data, exceptions: exceptions?.data || [], pagination: exceptions?.meta.pagination };
}
