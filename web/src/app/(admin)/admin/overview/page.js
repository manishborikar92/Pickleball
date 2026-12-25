import { getOperationsVenue } from "@/lib/dal/adminOperations";
import { Suspense } from "react";
import { AdminOverview, AdminSkeleton } from "@/components/features/admin";
import { getAdminOverview } from "@/lib/dal/admin";
import { requireRouteAccess } from "@/lib/dal/session";

export const metadata = {
  title: "Admin",
};

async function OverviewContent() {
  const overview = await getAdminOverview();
  const launch = await getOperationsVenue().catch(() => null);
  return <AdminOverview overview={overview} operational={overview.venue.id === launch?.id} />;
}

export default async function AdminOverviewPage() {
  await requireRouteAccess("/admin/overview");
  return (
    <Suspense fallback={<AdminSkeleton />}>
      <OverviewContent />
    </Suspense>
  );
}
