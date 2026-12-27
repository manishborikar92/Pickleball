import { Suspense } from "react";
import { AdminSkeleton, BookingsManager } from "@/components/features/admin";
import { FormAlert } from "@/components/shared";
import { adminVenueRequest, getAdminPage } from "@/lib/dal/adminOperations";
import { getTodayDateString } from "@/lib/bookingEngine";
import { bookingFilters } from "@/lib/schemas/admin-operations";

async function BookingsContent({ searchParams }) {
  const { venue, params, permissions, tabs, activeTab } = await getAdminPage("bookings", searchParams);
  if (!activeTab) return <FormAlert message="You cannot manage bookings at this venue." />;
  const { query, filterError } = bookingFilters(params, activeTab);
  const payload = activeTab !== "walk-in" && !filterError
    ? await adminVenueRequest(venue.id, "manage_bookings", "/bookings?" + new URLSearchParams(query))
    : null;
  return <BookingsManager {...{ venue, query, tabs, activeTab, filterError }}
    canCancel={permissions.includes("issue_credits")} canSchedule={permissions.includes("edit_schedule")}
    today={getTodayDateString(venue.timezone)} rows={payload?.data || []} pagination={payload?.meta?.pagination} />;
}

export default function AdminBookingsPage({ searchParams }) {
  return <Suspense fallback={<AdminSkeleton metrics={0} />}><BookingsContent searchParams={searchParams} /></Suspense>;
}
