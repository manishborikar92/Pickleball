import { playerLinks } from "@/config/dashboard-navigation";
import { connection } from "next/server";
import { DashboardShell } from "@/components/layout";
import { requireRouteAccess } from "@/lib/dal/session";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function CustomerLayout({ children }) {
  await connection();
  // Every dashboard route shares one permission (view_own_bookings), so the
  // route check is safe to run here; the DAL reads re-verify per request.
  const session = await requireRouteAccess("/dashboard");

  return (
    <DashboardShell name={session.user.name || "Player"} role="Player" links={playerLinks}>
      {children}
    </DashboardShell>
  );
}
