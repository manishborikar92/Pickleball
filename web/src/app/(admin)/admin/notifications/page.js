import { Suspense } from "react";
import { AdminSkeleton, NotificationsManager } from "@/components/features/admin";
import { FormAlert } from "@/components/shared";
import { getAdminPage } from "@/lib/dal/adminOperations";
import { getNotificationLog, getNotificationSettings } from "@/lib/dal/notifications";
import { collectionQuery } from "@/lib/schemas/collection";

async function NotificationsContent({ searchParams }) {
  const { venue, params, tabs, activeTab } = await getAdminPage("notifications", searchParams);
  if (!activeTab) return <FormAlert message="You cannot view notifications at this venue." />;
  const query = collectionQuery(params, ["scheduled", "sending", "sent", "failed", "cancelled", "skipped"]);
  const { type } = collectionQuery(params, ["reminder_t24", "reminder_t2h", "review_request", "wallet_credit_issued"], "type");
  const data = activeTab === "delivery" ? await getNotificationSettings(venue.id)
    : await getNotificationLog(venue.id, { ...query, type });
  return <NotificationsManager {...{ tabs, activeTab, venue, data, type }} status={query.status} />;
}

export default function NotificationsPage({ searchParams }) {
  return <Suspense fallback={<AdminSkeleton metrics={0} />}><NotificationsContent searchParams={searchParams} /></Suspense>;
}
