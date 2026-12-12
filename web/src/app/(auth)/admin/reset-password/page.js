import { Suspense } from "react";
import { Loader } from "@/components/shared";
import { AdminTokenPasswordForm } from "@/components/features/auth/AdminLifecycleForm";

export const metadata = { title: "Reset admin password" };

export default function ResetAdminPasswordPage() {
  return (
    <Suspense fallback={<Loader variant="spinner" className="py-20" />}>
      <AdminTokenPasswordForm mode="reset" />
    </Suspense>
  );
}
