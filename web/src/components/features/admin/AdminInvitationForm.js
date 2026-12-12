"use client";

import { useActionState } from "react";
import { useFormStatus } from "react-dom";
import { Button, Card, FormAlert, FormField, Input, Select } from "@/components/shared";
import { inviteAdminAction } from "@/lib/actions/admin-auth";

const deliveryMessage = {
  pending: "Invitation email is queued. The link is valid for 72 hours from issuance.",
  accepted: "The email provider accepted the existing invitation. You can request a replacement link if needed.",
  failed: "Email delivery could not be confirmed. Use Resend invitation to issue a new link.",
  cancelled: "The previous email was cancelled. Use Resend invitation to issue a new link.",
};

function InviteButtons() {
  const { pending } = useFormStatus();
  return (
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={pending}>{pending ? "Submitting…" : "Send invitation"}</Button>
      <Button type="submit" name="intent" value="resend" variant="secondary" disabled={pending}>Resend invitation</Button>
    </div>
  );
}

export function AdminInvitationForm({ venues }) {
  const [state, action] = useActionState(inviteAdminAction, null);
  return (
    <Card className="p-5 sm:p-6">
      <details open={state !== null || undefined}>
        <summary className="cursor-pointer text-lg font-bold focus-visible:outline-accent">Invite an administrator</summary>
        <form action={action} className="mt-4 grid gap-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <FormField label="Full name" required>
              {(id) => <Input id={id} name="name" autoComplete="off" minLength={2} maxLength={255} required />}
            </FormField>
            <FormField label="Admin email" required>
              {(id) => <Input id={id} name="email" type="email" autoComplete="off" maxLength={255} required />}
            </FormField>
            <FormField label="Venue" required>
              {(id) => <Select id={id} name="venue_id" required>
                {venues.map(({ venueId, venueName }) => <option key={venueId} value={venueId}>{venueName}</option>)}
              </Select>}
            </FormField>
            <FormField label="Role" required>
              {(id) => <Select id={id} name="role" defaultValue="staff" required>
                <option value="staff">Staff</option><option value="manager">Manager</option><option value="super_admin">Super admin</option>
              </Select>}
            </FormField>
          </div>
          <p className="text-sm text-muted">To resend, use the original email, venue, and role. A replacement link cancels the previous one.</p>
          <FormAlert message={state?.error?.message} />
          {state?.ok && <FormAlert
            type={["failed", "cancelled"].includes(state.data.delivery) ? "error" : "success"}
            message={deliveryMessage[state.data.delivery] || state.data.message}
          />}
          <InviteButtons />
        </form>
      </details>
    </Card>
  );
}
