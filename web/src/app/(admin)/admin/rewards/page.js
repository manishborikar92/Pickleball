import { collectionQuery } from "@/lib/schemas/collection";
import { Suspense } from "react";

import { AdminSkeleton, RewardsManager } from "@/components/features/admin";
import { getRewardInstancesForModeration, getRewardMechanisms } from "@/lib/dal/rewardsAdmin";
import { requireRouteAccess } from "@/lib/dal/session";
import { getOperationsVenue, venuePermission } from "@/lib/dal/adminOperations";
import { FormAlert } from "@/components/shared";

async function RewardsContent({ query, canEditPricing }) {
  // Staff hold manage_bookings but not edit_pricing — the mechanisms read
  // would 403, so it is only issued for managers. The redemption desk and
  // instance list are the staff surface.
  const [moderation, mechanismsResult] = await Promise.all([
    getRewardInstancesForModeration({ ...query, limit: 10, sort: "expiresAt", direction: "desc" }),
    canEditPricing ? getRewardMechanisms() : Promise.resolve(null),
  ]);

  return (
    <RewardsManager
      venueId={moderation.venueId}
      mechanisms={mechanismsResult?.mechanisms || []}
      instances={moderation.instances} pagination={moderation.pagination} status={query.status}
      canEditPricing={canEditPricing}
    />
  );
}

export default async function AdminRewardsPage({ searchParams }) {
  const session = await requireRouteAccess("/admin/rewards");
  const venue = await getOperationsVenue();
  if (!venuePermission(session, venue.id, "manage_bookings")) return <FormAlert message="You cannot view rewards at this venue." />;
  const canEditPricing = venuePermission(session, venue.id, "edit_pricing");

  return (
    <Suspense fallback={<AdminSkeleton metrics={0} />}>
      <RewardsContent query={collectionQuery(await searchParams, ["pending", "revealed", "expired"])} canEditPricing={canEditPricing} />
    </Suspense>
  );
}
