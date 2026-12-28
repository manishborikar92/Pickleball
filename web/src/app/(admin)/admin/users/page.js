import { Suspense } from "react";
import { AdminSkeleton, UsersManager } from "@/components/features/admin";
import { requireRouteAccess } from "@/lib/dal/session";
import { peopleAssignments } from "@/lib/admin-navigation";

async function PeopleContent({ searchParams }) {
  const session = await requireRouteAccess("/admin/users");
  const venues = peopleAssignments(session.venueRoles);
  const params = await searchParams;
  return <UsersManager venues={venues} actorId={session.user.id} params={params} />;
}

export default function UsersPage({ searchParams }) {
  return <Suspense fallback={<AdminSkeleton metrics={0} />}><PeopleContent searchParams={searchParams} /></Suspense>;
}
