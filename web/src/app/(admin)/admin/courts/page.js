import { Suspense } from "react";
import { CourtsManager, AdminSkeleton } from "@/components/features/admin";
import { FormAlert } from "@/components/shared";
import { getAdminCourts, getOperationsVenue, venuePermission } from "@/lib/dal/adminOperations";
import { requireRouteAccess } from "@/lib/dal/session";

async function CourtsContent({ session }) {
  const venue = await getOperationsVenue();
  if (!venuePermission(session, venue.id, "manage_courts")) return <FormAlert message="You cannot manage courts at this venue." />;
  const courts = await getAdminCourts(venue.id);
  return <CourtsManager venueId={venue.id} courts={courts} />;
}

export default async function CourtsPage() {
  const session = await requireRouteAccess("/admin/courts");
  return (
    <Suspense fallback={<AdminSkeleton metrics={0} />}>
      <CourtsContent session={session} />
    </Suspense>
  );
}
