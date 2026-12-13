import { Card } from "@/components/shared";
import { ManagerSurface } from "./ManagerSurface";

export function UsersManager({ invitation }) {
  return (
    <ManagerSurface title="Users" description="Administrator invitations for your venue.">
      <div className="min-w-0 space-y-4 md:min-h-0 md:overflow-y-auto md:pr-2">
        {invitation || (
          <Card className="p-5 sm:p-6">
            <p className="text-sm text-muted">Inviting administrators requires Super Admin access at the venue.</p>
          </Card>
        )}
      </div>
    </ManagerSurface>
  );
}
