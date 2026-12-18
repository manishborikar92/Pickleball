import { Suspense } from "react";
import { PricingManager } from "@/components/features/admin";
import { AdminSkeleton } from "@/components/features/admin/AdminSkeleton";
import { requireRouteAccess } from "@/lib/dal/session";
import { getAdminPricingList, getOperationsVenue, venuePermission } from "@/lib/dal/adminOperations";
import { FormAlert } from "@/components/shared";

const pageNumber = (value) => /^[1-9]\d{0,5}$/.test(value || "") ? Number(value) : 1;

async function PricingContent({ session, searchParams }) {
  const [venue, query] = await Promise.all([getOperationsVenue(), searchParams]);
  if (!venuePermission(session, venue.id, "edit_pricing")) return <FormAlert message="You cannot manage pricing at this venue." />;
  const pages = { coupons: pageNumber(query?.coupons), rules: pageNumber(query?.rules) };
  const [coupons, rules] = await Promise.all([
    getAdminPricingList(venue.id, "/coupons", pages.coupons),
    getAdminPricingList(venue.id, "/pricing-rules", pages.rules),
  ]);
  return <PricingManager venue={venue} coupons={coupons} rules={rules} pages={pages} />;
}

export default async function PricingPage({ searchParams }) {
  const session = await requireRouteAccess("/admin/pricing");
  return <Suspense fallback={<AdminSkeleton metrics={0} />}><PricingContent session={session} searchParams={searchParams} /></Suspense>;
}
