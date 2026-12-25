import { Suspense } from "react";
import { DashboardOverview } from "@/components/features/dashboard";
import { readAccount } from "@/lib/dal/account";
import { requireRouteAccess } from "@/lib/dal/session";

export const metadata = {
  title: "Dashboard",
};

async function DashboardContent() {
  const session = await requireRouteAccess("/dashboard/overview");
  const { data } = await readAccount("overview");
  return <DashboardOverview overview={data} name={session.user.name} />;
}

function DashboardSkeleton() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 4 }).map((_, i) => (
          <div key={i} className="h-24 rounded-xl bg-surface-panel" />
        ))}
      </div>
      <div className="h-64 rounded-xl bg-surface-panel" />
    </div>
  );
}

export default function DashboardOverviewPage() {
  return (
    <div className="space-y-8 md:space-y-0 md:h-full md:min-h-0 md:overflow-hidden md:flex md:flex-col">
      <Suspense fallback={<DashboardSkeleton />}>
        <DashboardContent />
      </Suspense>
    </div>
  );
}
