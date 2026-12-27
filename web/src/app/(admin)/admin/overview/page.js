import { getOperationsVenue } from "@/lib/dal/adminOperations";
import { Suspense } from "react";
import { AdminOverview, AdminSkeleton } from "@/components/features/admin";
import { getAdminOverview } from "@/lib/dal/admin";
import { requireRouteAccess } from "@/lib/dal/session";

export const metadata = {
  title: "Admin",
};

async function OverviewContent({ session }) {
  const overview = await getAdminOverview();
  const launch = await getOperationsVenue().catch(() => null);
  return <AdminOverview overview={overview} permissions={session.venueRoles.find(role => role.venueId === overview.venue.id)?.permissions || []} operational={overview.venue.id === launch?.id} />;
}

export default async function AdminOverviewPage() {
  const session = await requireRouteAccess("/admin/overview");
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <OverviewContent session={session} />
    </Suspense>
  );
}
