import { Suspense } from "react";
import { AdminSkeleton, RewardsManager } from "@/components/features/admin";
import { getRewardMechanisms, getRewardInstancesForModeration } from "@/lib/dal/rewardsAdmin";
import { getAdminPage } from "@/lib/dal/adminOperations";
import { FormAlert } from "@/components/shared";
import { collectionQuery } from "@/lib/schemas/collection";

async function RewardsContent({ searchParams }) {
  const { venue, params, tabs, activeTab } = await getAdminPage("rewards", searchParams);
  if (!activeTab) return <FormAlert message="You cannot view rewards at this venue." />;
  const query = collectionQuery(params, ["pending", "revealed", "expired", "redeemed"]);
  const sort = params.sort === "userName" ? "userName" : "expiresAt";
  const direction = params.direction === "asc" ? "asc" : "desc";
  const limit = [5, 10, 20, 50, 100].includes(Number(params.limit)) ? Number(params.limit) : 10;
  const data = activeTab === "configuration" ? await getRewardMechanisms(venue.id)
    : activeTab === "issued" ? await getRewardInstancesForModeration(venue.id, {
      ...query, limit, sort, direction,
    }) : null;
  return <RewardsManager {...{ venue, tabs, activeTab, data, sort, direction }} status={query.status} />;
}

export default function AdminRewardsPage({ searchParams }) {
  return <Suspense fallback={<AdminSkeleton metrics={0} />}><RewardsContent searchParams={searchParams} /></Suspense>;
}
