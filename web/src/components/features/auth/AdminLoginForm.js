"use client";

import { useActionState, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import { Button, Card, FormField, Input, FormAlert } from "@/components/shared";
import { signInAdminAction } from "@/lib/actions/auth";
import { adminDestination } from "@/lib/admin-navigation";
import { Eye, EyeOff, Lock, Mail, Shield } from "lucide-react";

/**
 * AdminLoginForm — Admin (back-office) authentication only.
 *
 * Responsibilities:
 *  - Email/password credential submission to signInAdminAction
 *
 * Does NOT handle:
 *  - Customer authentication
 *  - Customer onboarding / name collection
 *  - Customer OTP validation
 */
export function AdminLoginForm() {
  const searchParams = useSearchParams();
  const next = adminDestination(searchParams.get("next"));
  const [state, formAction] = useActionState(signInAdminAction, { success: false, error: "" });
  const [passwordVisible, setPasswordVisible] = useState(false);

  return (
    <Card className="p-8">
      <div className="text-center mb-6">
        <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-accent/15 text-accent">
          <Shield className="h-7 w-7" />
        </div>
        <h1 className="text-3xl font-black">Admin Sign In</h1>
        <p className="mt-2 text-sm text-muted">
          Access the Baseline Arena administrative portal.
        </p>
      </div>

      <form action={formAction} className="grid gap-5">
        <input type="hidden" name="next" value={next} />

        <FormField label="Email" required>
          {(id) => <Input
            id={id}
            name="email"
            type="email"
            autoComplete="email"
            icon={Mail}
            placeholder="manager@baselinearena.in"
            required
          />}
        </FormField>

        <FormField label="Password" required>
          {(id) => <Input
            id={id}
            name="password"
            type={passwordVisible ? "text" : "password"}
            autoComplete="current-password"
            icon={Lock}
            placeholder="Enter password"
            suffix={<button type="button" aria-label={passwordVisible ? "Hide password" : "Show password"} aria-pressed={passwordVisible} onClick={() => setPasswordVisible((visible) => !visible)} className="px-3 text-muted hover:text-foreground focus-visible:outline-accent">
              {passwordVisible ? <EyeOff aria-hidden="true" className="h-5 w-5" /> : <Eye aria-hidden="true" className="h-5 w-5" />}
            </button>}
            required
          />}
        </FormField>

        <FormAlert type="error" message={state?.error} />

        <SubmitButton />
      </form>
      <Link href="/admin/forgot-password" className="mt-5 inline-block text-sm font-semibold text-accent underline">
        Forgot your password?
      </Link>
    </Card>
  );
}

function SubmitButton() {
  const { pending } = useFormStatus();
  return (
    <Button type="submit" disabled={pending} className="w-full justify-center py-4 text-base">
      {pending ? "Signing in…" : "Sign In as Admin →"}
    </Button>
  );
}
