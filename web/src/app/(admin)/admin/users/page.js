import { Suspense } from "react";
import { AdminSkeleton, UsersManager } from "@/components/features/admin";
import { requireRouteAccess } from "@/lib/dal/session";

async function PeopleContent({ searchParams }) {
  const session = await requireRouteAccess("/admin/users");
  const venues = session.venueRoles.filter(({ permissions }) => permissions.some((permission) => ["manage_bookings", "manage_courts"].includes(permission)));
  const params = await searchParams;
  return <UsersManager venues={venues} actorId={session.user.id} params={params} />;
}

export default function UsersPage({ searchParams }) {
  return <Suspense fallback={<AdminSkeleton metrics={0} />}><PeopleContent searchParams={searchParams} /></Suspense>;
}
