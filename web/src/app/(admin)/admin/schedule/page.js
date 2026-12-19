import { Suspense } from "react";
import { ScheduleManager } from "@/components/features/admin";
import { AdminSkeleton } from "@/components/features/admin";
import { getAdminSchedule, getOperationsVenue, venuePermission } from "@/lib/dal/adminOperations";
import { requireUser } from "@/lib/dal/session";
import { getTodayDateString } from "@/lib/bookingEngine";
import { FormAlert } from "@/components/shared";
import { getScheduleFilters } from "@/lib/schemas/admin-operations";

async function ScheduleContent({ searchParams, session }) {
  const [params, venue] = await Promise.all([searchParams, getOperationsVenue()]);
  if (!venuePermission(session, venue.id, "edit_schedule")) return <FormAlert message="You cannot edit schedules at this venue." />;
  const { query, filterError } = getScheduleFilters(params, getTodayDateString(venue.timezone));
  const queryString = new URLSearchParams(query);
  queryString.delete("history");
  const props = await getAdminSchedule(venue.id, filterError ? null : queryString);
  return <ScheduleManager key={new URLSearchParams(query).toString()} {...props} query={query} filterError={filterError} />;
}

export default async function SchedulePage({ searchParams }) {
  const session = await requireUser("/admin/schedule");
  return <Suspense fallback={<AdminSkeleton metrics={0} />}><ScheduleContent searchParams={searchParams} session={session} /></Suspense>;
}
