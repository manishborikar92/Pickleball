import { requireUser } from "@/lib/dal/session";
import { getOperationsVenue } from "@/lib/dal/adminOperations";
import { operationsLinks } from "@/config/dashboard-navigation";
import { ApiError } from "@/lib/dal/httpClient";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";

export default async function AdminPage() {
  await connection();
  const session = await requireUser("/admin");
  const venue = await getOperationsVenue().catch(error => {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  });
  const launch = session.venueRoles.find(role => role.venueId === venue?.id);
  const first = operationsLinks(session.venueRoles, launch)[0];
  if (!first) notFound();
  redirect("/admin/" + first[1]);
}
