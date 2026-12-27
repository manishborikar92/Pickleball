import { Suspense } from "react";
import { ScheduleManager } from "@/components/features/admin";
import { AdminSkeleton } from "@/components/features/admin";
import { getAdminSchedule, getAdminPage } from "@/lib/dal/adminOperations";
import { getTodayDateString } from "@/lib/bookingEngine";
import { FormAlert } from "@/components/shared";
import { getScheduleFilters } from "@/lib/schemas/admin-operations";

async function ScheduleContent({ searchParams }) {
  const { params, venue, permissions, tabs, activeTab } = await getAdminPage("schedule", searchParams);
  if (!activeTab) return <FormAlert message="You cannot edit schedules at this venue." />;
  const { query, filterError } = getScheduleFilters(params, getTodayDateString(venue.timezone));
  const queryString = new URLSearchParams(query);
  queryString.delete("history");
  const props = await getAdminSchedule(venue.id, filterError || activeTab !== "exceptions" ? null : queryString);
  return <ScheduleManager {...{ tabs, activeTab }} canBlock={permissions.includes("manage_bookings")} {...props} query={query} filterError={filterError} />;
}

export default async function SchedulePage({ searchParams }) {
  return <Suspense fallback={<AdminSkeleton metrics={0} />}><ScheduleContent searchParams={searchParams} /></Suspense>;
}
