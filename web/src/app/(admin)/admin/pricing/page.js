import { Suspense } from "react";
import { PricingManager } from "@/components/features/admin";
import { AdminSkeleton } from "@/components/features/admin/AdminSkeleton";
import { getAdminPricingList, getAdminPage, getBaseRates } from "@/lib/dal/adminOperations";
import { FormAlert } from "@/components/shared";

const pageNumber = (value) => /^[1-9]\d{0,5}$/.test(value || "") ? Number(value) : 1;

async function PricingContent({ searchParams }) {
  const { venue, params, tabs, activeTab } = await getAdminPage("pricing", searchParams);
  if (!activeTab) return <FormAlert message="You cannot manage pricing at this venue." />;
  const requestedPage = pageNumber(params.page);
  const data = activeTab === "rates"
    ? await getBaseRates(venue.id)
    : await getAdminPricingList(venue.id, activeTab === "rules" ? "/pricing-rules" : "/coupons", requestedPage);
  const page = data.pagination?.page ?? requestedPage;
  return <PricingManager {...{ venue, tabs, activeTab, data, page }} />;
}

export default async function PricingPage({ searchParams }) {
  return <Suspense fallback={<AdminSkeleton metrics={0} />}><PricingContent searchParams={searchParams} /></Suspense>;
}
