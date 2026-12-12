import { UsersManager } from "@/components/features/admin";
import { AdminInvitationForm } from "@/components/features/admin/AdminInvitationForm";
import { requireRouteAccess } from "@/lib/dal/session";

export default async function UsersPage() {
  const session = await requireRouteAccess("/admin/users");
  const venues = session.venueRoles.filter(({ role }) => role === "super_admin");
  return <UsersManager invitation={venues.length ? <AdminInvitationForm venues={venues} /> : null} />;
}
