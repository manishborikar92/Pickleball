import { Suspense } from "react";
import { Loader } from "@/components/shared";
import { AdminTokenPasswordForm } from "@/components/features/auth/AdminLifecycleForm";

export const metadata = { title: "Activate admin account" };

export default function ActivateAdminPage() {
  return (
    <Suspense fallback={<Loader variant="spinner" className="py-20" />}>
      <AdminTokenPasswordForm mode="activate" />
    </Suspense>
  );
}
