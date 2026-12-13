import { PricingManager } from "@/components/features/admin";
import { requireRouteAccess } from "@/lib/dal/session";
import { getOperationsVenue, venuePermission } from "@/lib/dal/adminOperations";
import { FormAlert } from "@/components/shared";

export default async function PricingPage() {
  const session = await requireRouteAccess("/admin/pricing");
  const venue = await getOperationsVenue();
  if (!venuePermission(session, venue.id, "edit_pricing")) return <FormAlert message="You cannot manage pricing at this venue." />;
  return <PricingManager />;
}
