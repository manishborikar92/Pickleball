import { Suspense } from "react";
import { AdminSkeleton, BookingsManager } from "@/components/features/admin";
import { FormAlert } from "@/components/shared";
import { adminVenueRequest, getOperationsVenue, venuePermission } from "@/lib/dal/adminOperations";
import { requireUser } from "@/lib/dal/session";
import { getTodayDateString } from "@/lib/bookingEngine";
import { adminDate, bookingStatuses, venueIdSchema } from "@/lib/schemas/admin-operations";

async function BookingsContent({ session, searchParams }) {
  const [venue, params] = await Promise.all([getOperationsVenue(), searchParams]);
  const canManage = venuePermission(session, venue.id, "manage_bookings");
  const canCancel = canManage && venuePermission(session, venue.id, "issue_credits");
  const canWalkIn = venuePermission(session, venue.id, "walk_in_entry");
  if (!canManage && !canWalkIn) return <FormAlert message="You cannot manage bookings at this venue." />;
  const query = {};
  for (const field of ["from", "to"]) {
    if (adminDate.safeParse(params?.[field]).success) query[field] = params[field];
  }
  if (venueIdSchema.safeParse(params?.court_id).success) query.court_id = params.court_id;
  if (bookingStatuses.includes(params?.status)) query.status = params.status;
  if (typeof params?.page === "string" && /^[1-9]\d{0,5}$/.test(params.page)) query.page = params.page;
  const filterError = query.from && query.to && query.to < query.from
    ? "Choose an end date on or after the start date."
    : "";
  const payload = canManage && !filterError && await adminVenueRequest(venue.id, "manage_bookings", `/bookings?${new URLSearchParams(query)}`);
  return <BookingsManager showActions={params.view === "actions"} {...{ venue, query, canManage, canCancel, canWalkIn, filterError }} today={getTodayDateString(venue.timezone)} rows={payload?.data || []} pagination={payload?.meta?.pagination} />;
}

export default async function AdminBookingsPage({ searchParams }) {
  const session = await requireUser("/admin/bookings");
  return (
    <Suspense fallback={<AdminSkeleton metrics={0} />}>
      <BookingsContent {...{ session, searchParams }} />
    </Suspense>
  );
}
