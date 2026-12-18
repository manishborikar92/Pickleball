import { UsersManager } from "@/components/features/admin";
import { requireRouteAccess } from "@/lib/dal/session";

export default async function UsersPage() {
  const session = await requireRouteAccess("/admin/users");
  const venues = session.venueRoles.filter(({ permissions }) => permissions.some((permission) => ["manage_bookings", "manage_courts", "issue_credits"].includes(permission)));
  return <UsersManager venues={venues} actorId={session.user.id} />;
}
