import { Suspense } from "react";
import { redirect } from "next/navigation";
import { Loader } from "@/components/shared";
import { AdminLifecycleForm } from "@/components/features/auth/AdminLifecycleForm";
import { ADMIN_CHANGE_PASSWORD_PATH } from "@/lib/admin-navigation";
import { requireUser } from "@/lib/dal/session";

export const metadata = { title: "Change admin password" };

async function ChangePasswordContent() {
  const session = await requireUser(ADMIN_CHANGE_PASSWORD_PATH);
  if (!session.forcePasswordChange) redirect("/admin");
  return <AdminLifecycleForm mode="change" />;
}

export default function ChangeAdminPasswordPage() {
  return (
    <Suspense fallback={<Loader variant="spinner" className="py-20" />}>
      <ChangePasswordContent />
    </Suspense>
  );
}
