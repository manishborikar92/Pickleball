import { operationsLinks } from "@/config/dashboard-navigation";
import { getOperationsVenue } from "@/lib/dal/adminOperations";
import { ApiError } from "@/lib/dal/httpClient";
import { connection } from "next/server";
import { DashboardShell } from "@/components/layout";
import { requireUser } from "@/lib/dal/session";

export const metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default async function AdminLayout({ children }) {
  await connection();
  // The layout establishes authentication + the session for the shell. Fine-
  // grained per-route permission checks live in each page (requireRouteAccess),
  // because layouts do not re-render on client-side sibling navigation (CR-1).
  const session = await requireUser("/admin");
  const venue = await getOperationsVenue().catch(error => {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  });
  const launch = session.venueRoles.find(entry => entry.venueId === venue?.id);
  const context = launch ?? session.venueRoles.find(entry => entry.permissions.includes("manage_bookings"));
  return (
    <DashboardShell admin name={session.user.name || "Administrator"} role={context?.role || session.role}
      venue={context?.venueName || "Administration"} links={operationsLinks(session.venueRoles, launch)}>
      {children}
    </DashboardShell>
  );
}
