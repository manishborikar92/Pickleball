"use client";

import { useActionState, useEffect, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Button, Card, FormAlert, FormField, Input } from "@/components/shared";
import { signOutAdminAction } from "@/lib/actions/auth";
import { adminTokenSchema } from "@/lib/schemas/admin-auth";
import {
  activateAdminAction, changeAdminPasswordAction, requestAdminResetAction, resetAdminPasswordAction,
} from "@/lib/actions/admin-auth";

const modes = {
  activate: { title: "Set your admin password", submit: "Activate account", action: activateAdminAction },
  reset: { title: "Reset your admin password", submit: "Reset password", action: resetAdminPasswordAction },
  change: { title: "Change your password to continue", submit: "Change password", action: changeAdminPasswordAction },
  forgot: { title: "Recover your admin account", submit: "Send reset link", action: requestAdminResetAction },
};

const linkClass = "inline-block text-sm font-semibold text-accent underline";

function Submit({ children }) {
  const { pending } = useFormStatus();
  return <Button type="submit" className="w-full justify-center" disabled={pending}>{pending ? "Please wait…" : children}</Button>;
}

function PasswordField({ name, label, current = false }) {
  return (
    <FormField label={label} required>
      {(id) => <Input id={id} name={name} type="password" autoComplete={current ? "current-password" : "new-password"} minLength={8} required />}
    </FormField>
  );
}

export function AdminTokenPasswordForm({ mode }) {
  const params = useSearchParams();
  const [token] = useState(() => adminTokenSchema.safeParse(params.get("token")));
  useEffect(() => {
    if (window.location.search) window.history.replaceState(null, "", window.location.pathname);
  }, []);
  return <AdminLifecycleForm mode={mode} token={token.success ? token.data : null} />;
}

export function AdminLifecycleForm({ mode, token = null }) {
  const { action, title, submit } = modes[mode];
  const [state, formAction] = useActionState(action, null);
  const needsToken = mode === "activate" || mode === "reset";
  const missing = needsToken && !token;
  const requestLink = mode === "reset" && (missing || state?.error?.code === "INVALID_RESET_TOKEN");
  const missingMessage = mode === "activate" ? "This invitation is invalid. Ask a super admin to resend it."
    : "This link is invalid. Request a new password reset link.";
  return (
    <Card className="grid gap-5 p-6 sm:p-8">
      <h1 className="text-2xl font-bold sm:text-3xl">{title}</h1>
      {state?.ok ? <FormAlert type="success" message={state.data.message} /> : (
        <>
          {missing ? <FormAlert message={missingMessage} /> : (
            <form action={formAction} className="grid gap-4">
              {needsToken && <input type="hidden" name="token" value={token} />}
              {mode === "forgot" ? (
                <FormField label="Admin email" required>
                  {(id) => <Input id={id} name="email" type="email" autoComplete="email" maxLength={255} required />}
                </FormField>
              ) : (
                <>
                  {mode === "change" && <PasswordField name="current_password" label="Current password" current />}
                  <p className="text-sm text-muted">Use at least 8 characters and up to 72 bytes.</p>
                  <PasswordField name="password" label="New password" />
                  <PasswordField name="password_confirm" label="Confirm new password" />
                </>
              )}
              <FormAlert message={state?.error?.message} />
              <Submit>{submit}</Submit>
            </form>
          )}
        </>
      )}
      {requestLink && <Link href="/admin/forgot-password" className={linkClass}>Request a new reset link</Link>}
      {mode === "change" ? (
        <form action={signOutAdminAction}><button type="submit" className={linkClass}>Sign out</button></form>
      ) : <Link href="/admin/login" className={linkClass}>Back to admin sign-in</Link>}
    </Card>
  );
}
