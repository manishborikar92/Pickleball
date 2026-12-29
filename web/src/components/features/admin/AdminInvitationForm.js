"use client";

import { startTransition, useActionState, useEffect, useRef, useState } from "react";
import { Button, Card, FormAlert, FormField, Input, Select } from "@/components/shared";
import { inviteAdminAction } from "@/lib/actions/admin-auth";

const deliveryMessage = {
  pending: "The existing invitation email is still queued.",
  accepted: "The email provider accepted the existing invitation. You can request a replacement link if needed.",
  failed: "Email delivery could not be confirmed. Use Resend link to issue a new link.",
  cancelled: "The previous email was cancelled. Use Resend link to issue a new link.",
};

export function InvitationFeedback({ data }) {
  return <FormAlert
    type={["failed", "cancelled"].includes(data.delivery) ? "error" : "success"}
    message={data.queued
      ? "Invitation email is queued. The link is valid for 72 hours from issuance."
      : deliveryMessage[data.delivery] || data.message}
  />;
}

export function AdminInvitationForm({ venues, onInvited }) {
  const [state, action, pending] = useActionState(inviteAdminAction, null);
  const form = useRef(null);
  const [fields, setFields] = useState({ name: "", email: "", venue_id: venues[0]?.venueId || "", role: "staff" });
  const field = (name) => ({
    name,
    value: fields[name],
    onChange: (event) => {
      const value = event.target.value;
      setFields((current) => ({ ...current, [name]: value }));
    },
  });
  useEffect(() => {
    if (!state?.ok) return;
    delete form.current?.dataset.adminDirty;
    onInvited?.();
  }, [state, onInvited]);

  function submit(event) {
    event.preventDefault();
    if (pending) return;
    const form = new FormData(event.currentTarget, event.nativeEvent.submitter);
    startTransition(() => action(form));
  }
  return (
    <Card className="p-5 sm:p-6">
      <details open={state !== null || undefined}>
        <summary className="cursor-pointer text-lg font-bold focus-visible:outline-accent">Invite an administrator</summary>
        <form ref={form} onChange={event => { event.currentTarget.dataset.adminDirty = "true"; }} action={action} onSubmit={submit} className="mt-4 grid gap-4">
          <fieldset disabled={pending} className="grid gap-4 sm:grid-cols-2">
            <FormField label="Full name" required>
              {(id) => <Input id={id} {...field("name")} autoComplete="off" minLength={2} maxLength={255} required />}
            </FormField>
            <FormField label="Admin email" required>
              {(id) => <Input id={id} {...field("email")} type="email" autoComplete="off" maxLength={255} required />}
            </FormField>
            <input type="hidden" name="venue_id" value={fields.venue_id} />
            <FormField label="Role" required>
              {(id) => <Select id={id} {...field("role")} required>
                <option value="staff">Staff</option><option value="manager">Manager</option><option value="super_admin">Super admin</option>
              </Select>}
            </FormField>
          </fieldset>
          <p className="text-sm text-muted">Use the account directory to resend a link after five minutes. The replacement invalidates the earlier link.</p>
          <FormAlert message={state?.error?.message} />
          {state?.ok && <InvitationFeedback data={state.data} />}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={pending}>{pending ? "Submitting…" : "Send invitation"}</Button>
          </div>
        </form>
      </details>
    </Card>
  );
}
