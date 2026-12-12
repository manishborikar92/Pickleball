import { Suspense } from "react";
import { redirect } from "next/navigation";
import { getPageMetadata } from "@/config/metadata.config";
import { AdminLoginForm } from "@/components/features/auth";
import { Loader } from "@/components/shared";
import { verifySession } from "@/lib/dal/session";
import { adminDestination, ADMIN_CHANGE_PASSWORD_PATH } from "@/lib/admin-navigation";
import { CUSTOMER_ROLE } from "@/config/auth.config";

export const metadata = getPageMetadata({
  title: "Admin Sign In",
  description: "Sign in to Baseline Arena administrative portal.",
  path: "/admin/login",
  isPrivate: true,
});

async function LoginContent({ searchParams }) {
  const session = await verifySession();
  if (session && session.role !== CUSTOMER_ROLE) {
    if (session.forcePasswordChange) redirect(ADMIN_CHANGE_PASSWORD_PATH);
    redirect(adminDestination((await searchParams).next));
  }
  return <AdminLoginForm />;
}

export default function AdminLoginPage({ searchParams }) {
  return (
    <Suspense fallback={<Loader variant="spinner" className="py-20" />}>
      <LoginContent searchParams={searchParams} />
    </Suspense>
  );
}
