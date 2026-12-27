import { Suspense } from "react";
import { CourtsManager, AdminSkeleton } from "@/components/features/admin";
import { FormAlert } from "@/components/shared";
import { getAdminCourts, getOperationsVenue, venuePermission } from "@/lib/dal/adminOperations";
import { requireRouteAccess } from "@/lib/dal/session";

async function CourtsContent({ session, searchParams }) {
  const venue = await getOperationsVenue();
  if (!venuePermission(session, venue.id, "manage_courts")) return <FormAlert message="You cannot manage courts at this venue." />;
  const courts = await getAdminCourts(venue.id);
  const status = (await searchParams).status;
  return <CourtsManager venueId={venue.id} courts={courts} activeOnly={status === "active"}
    canSchedule={venuePermission(session, venue.id, "edit_schedule")} canBlock={venuePermission(session, venue.id, "manage_bookings")} />;
}

export default async function CourtsPage({ searchParams }) {
  const session = await requireRouteAccess("/admin/courts");
  return (
    <Suspense fallback={<AdminSkeleton metrics={0} />}>
      <CourtsContent {...{ session, searchParams }} />
    </Suspense>
  );
}
