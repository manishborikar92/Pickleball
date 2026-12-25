import { collectionQuery } from "@/lib/schemas/collection";
import { Suspense } from "react";

import { AdminSkeleton, SettingsView } from "@/components/features/admin";
import { getNotificationLog, getNotificationSettings } from "@/lib/dal/notifications";
import { requireRouteAccess } from "@/lib/dal/session";
import { getOperationsVenue, venuePermission } from "@/lib/dal/adminOperations";
import { FormAlert } from "@/components/shared";

async function SettingsContent({ query, canManageBookings }) {
  // Settings toggles need manage_venues (already enforced by requireRouteAccess);
  // the recent-activity log additionally requires manage_bookings.
  const [settingsResult, logResult] = await Promise.all([
    getNotificationSettings(),
    canManageBookings ? getNotificationLog({ ...query, limit: 8 }) : Promise.resolve(null),
  ]);

  return (
    <SettingsView
      venueId={settingsResult.venueId}
      settings={settingsResult.settings}
      status={query.status} activity={logResult?.rows || []} pagination={logResult?.pagination}
      summary={logResult?.summary || null}
      canViewLog={canManageBookings}
    />
  );
}

export default async function SettingsPage({ searchParams }) {
  const session = await requireRouteAccess("/admin/settings");
  const venue = await getOperationsVenue();
  if (!venuePermission(session, venue.id, "manage_venues")) return <FormAlert message="You cannot manage settings at this venue." />;
  const canManageBookings = venuePermission(session, venue.id, "manage_bookings");

  return (
    <Suspense fallback={<AdminSkeleton metrics={0} />}>
      <SettingsContent query={collectionQuery(await searchParams, ["scheduled", "sending", "sent", "failed", "cancelled", "skipped"])} canManageBookings={canManageBookings} />
    </Suspense>
  );
}
