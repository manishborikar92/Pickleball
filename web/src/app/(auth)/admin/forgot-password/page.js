import { AdminLifecycleForm } from "@/components/features/auth/AdminLifecycleForm";

export const metadata = { title: "Recover admin account" };

export default function ForgotAdminPasswordPage() {
  return <AdminLifecycleForm mode="forgot" />;
}
