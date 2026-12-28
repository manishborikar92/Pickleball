import { requireUser } from "@/lib/dal/session";
import { getLaunchAssignment } from "@/lib/dal/adminOperations";
import { operationsLinks } from "@/config/dashboard-navigation";
import { connection } from "next/server";
import { notFound, redirect } from "next/navigation";

export default async function AdminPage() {
  await connection();
  const session = await requireUser("/admin");
  const launch = await getLaunchAssignment(session);
  const first = operationsLinks(session.venueRoles, launch)[0];
  if (!first) notFound();
  redirect("/admin/" + first[1]);
}
