"use client";

import { useRouter } from "next/navigation";
import { useAdminConfirmation } from "./AdminConfirmDialog";
import { useCallback, useEffect, useState, useTransition } from "react";
import { Button, Card, FormAlert, FormField, Input, Select, useToast } from "@/components/shared";
import { StatusBadge } from "@/components/shared/Table";
import { TablePagination } from "@/components/shared/Table/TablePagination";
import { listAdminAccounts, manageAdminAccount } from "@/lib/actions/admin-users";
import { inviteAdminAction } from "@/lib/actions/admin-auth";
import { fail } from "@/lib/actions/result";
import { AdminInvitationForm, InvitationFeedback } from "./AdminInvitationForm";

const confirmations = {
  update: "Account updated.",
  suspend: "Account suspended.",
  activate: "Account reactivated.",
  unlock: "Account unlocked.",
  "force-password-reset": "Password reset required.",
  "revoke-invitation": "Invitation link revoked.",
  "withdraw-invitation": "Invitation withdrawn.",
};

const roles = ["staff", "manager", "super_admin"];
const statuses = ["invited", "invitation_expired", "invitation_revoked", "withdrawn", "active", "locked", "suspended"];
const label = (value) => value.replaceAll("_", " ");
const date = (value) => value ? new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date(value)) : "—";

export function AdminAccountsManager({ venue, actorId, params }) {
  const router = useRouter();
  const filters = {
    page: /^[1-9]\d{0,4}$/.test(params.page) ? Number(params.page) : 1,
    ...(roles.includes(params.role) && { role: params.role }),
    ...(statuses.includes(params.status) && { status: params.status }),
  };
  const [result, setResult] = useState(null);
  const [revision, setRevision] = useState(0);
  const [delivery, setDelivery] = useState(null);
  const refresh = useCallback((invitation = null) => {
    setRevision((value) => value + 1);
    setDelivery(invitation);
  }, [setDelivery]);
  const filterKey = JSON.stringify(filters);
  const queryKey = filterKey + revision;
  useEffect(() => {
    let live = true;
    listAdminAccounts(venue.venueId, JSON.parse(filterKey)).catch(() => fail(null)).then((response) => { if (live) setResult({ key: queryKey, response }); });
    return () => { live = false; };
  }, [venue.venueId, filterKey, queryKey]);
  const response = result?.key === queryKey ? result.response : null;
  const rows = response?.data?.data || [];
  const pagination = response?.data?.meta?.pagination;
  function filter(name, value) {
    const updated = { ...filters, tab: "accounts", venue: venue.venueId, page: 1, [name]: value };
    if (!value) delete updated[name];
    router.push("/admin/users?" + new URLSearchParams(updated), { scroll: false });
  }
  return <>
    {venue.role === "super_admin" && <AdminInvitationForm venues={[venue]} onInvited={refresh} />}
    <Card className="p-5 space-y-4">
      <h2 className="text-lg font-bold">Administrator directory</h2>
      {delivery && <InvitationFeedback data={delivery} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label="Account status">{(id) => <Select id={id} value={filters.status || ""} onChange={(event) => filter("status", event.target.value)}><option value="">All statuses</option>{statuses.map((status) => <option key={status} value={status}>{label(status)}</option>)}</Select>}</FormField>
        <FormField label="Venue role">{(id) => <Select id={id} value={filters.role || ""} onChange={(event) => filter("role", event.target.value)}><option value="">All roles</option>{roles.map((role) => <option key={role} value={role}>{label(role)}</option>)}</Select>}</FormField>
      </div>
      {!response && <p aria-live="polite" className="text-muted">Loading administrator accounts…</p>}
      {response && !response.ok && <><FormAlert message={response.error.message} /><Button variant="secondary" onClick={() => refresh()}>Retry</Button></>}
      {response?.ok && !rows.length && <p className="text-muted">No administrator accounts match these filters.</p>}
      {rows.map((account) => <AccountRow key={`${account.id}:${account.status}:${account.email}:${account.role}:${account.name}`} {...{ account, venue, actorId, refresh, setDelivery }} />)}
      {pagination?.total > 0 && <TablePagination page={pagination.page} pageSize={pagination.limit} totalCount={pagination.total} onPageChange={page => filter("page", page)} />}
    </Card>
  </>;
}

function AccountRow({ account, venue, actorId, refresh, setDelivery }) {
  const beginConfirmation = useToast();
  const [pending, start] = useTransition();
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const { confirm, dialog } = useAdminConfirmation();
  const self = account.id === actorId;
  const mayManage = !self && (account.role !== "super_admin" || venue.role === "super_admin");
  const invited = ["invited", "invitation_expired", "invitation_revoked"].includes(account.status);
  const run = (operation, input, confirmation) => {
    if (pending) return;
    if (confirmation) return confirm(account.name, confirmation, () => run(operation, input));
    const showSuccess = beginConfirmation();
    setError("");
    setDelivery(null);
    start(async () => {
      let result;
      if (operation === "resend") {
        const form = new FormData();
        for (const [key, value] of Object.entries({ name: account.name, email: account.email, role: account.role, venue_id: venue.venueId, intent: "resend" })) form.set(key, value);
        result = await inviteAdminAction(null, form).catch(() => fail(null));
      } else result = await manageAdminAccount(venue.venueId, account.id, operation, input).catch(() => fail(null));
      if (!result.ok) return setError(result.error.message);
      if (operation === "resend") refresh(result.data);
      else {
        showSuccess(confirmations[operation]);
        refresh();
      }
    });
  };
  function save(event) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const values = Object.fromEntries(form);
    const changed = Object.fromEntries(Object.entries(values).filter(([key, value]) => value !== account[key]));
    if (!Object.keys(changed).length) return;
    run("update", changed, changed.email || changed.role ? "Apply these changes to the account? Email changes revoke existing admin sessions. Role changes affect this venue." : null);
  }
  return <article className="rounded-xl border border-line p-4 space-y-3">
    <div className="flex flex-wrap items-start justify-between gap-2">
      <div className="min-w-0"><h3 className="font-bold break-words">{account.name}{self ? " (you)" : ""}</h3><p className="text-sm text-muted break-all">{account.email}</p><p className="text-sm capitalize">{label(account.role)}</p></div>
      <StatusBadge value={account.status} />
    </div>
    <dl className="grid grid-cols-2 gap-2 text-xs text-muted sm:grid-cols-3">
      <div><dt>Last sign-in</dt><dd>{date(account.last_login_at)}</dd></div>
      {account.status === "locked" && <div><dt>Locked until (IST)</dt><dd>{date(account.locked_until)}</dd></div>}
      {invited && <><div><dt>Invitation expiry (IST)</dt><dd>{date(account.invitation?.expires_at)}</dd></div><div><dt>Email delivery</dt><dd>{account.invitation?.delivery || "—"}</dd></div></>}
      {account.force_password_change && <div><dt>Password</dt><dd>Reset required</dd></div>}
    </dl>
    {(self || mayManage) && account.status !== "withdrawn" && <details><summary className="cursor-pointer font-semibold text-accent">Edit account</summary>
      <form onChange={event => { event.currentTarget.dataset.adminDirty = "true"; }} className="grid gap-3 pt-3" onSubmit={save}><fieldset disabled={pending} className="grid gap-3 sm:grid-cols-2">
        <FormField label="Account name">{(id) => <Input id={id} name="name" defaultValue={account.name} required minLength={2} maxLength={255} />}</FormField>
        {!self && <><FormField label="Account email">{(id) => <Input id={id} name="email" type="email" defaultValue={account.email} required />}</FormField><FormField label="Account role">{(id) => <Select id={id} name="role" defaultValue={account.role}>{roles.filter((role) => role !== "super_admin" || venue.role === "super_admin").map((role) => <option key={role} value={role}>{label(role)}</option>)}</Select>}</FormField></>}
      </fieldset><Button type="submit" disabled={pending} className="justify-self-start">Save account</Button></form>
    </details>}
    {mayManage && <div className="flex flex-wrap gap-2 items-end">
      {["active", "locked"].includes(account.status) && <><details><summary className="cursor-pointer text-danger font-bold">Suspend account</summary><FormField label="Suspension reason">{(id) => <Input id={id} value={reason} onChange={(event) => setReason(event.target.value)} maxLength={500} disabled={pending} />}</FormField><Button disabled={pending || !reason.trim()} variant="danger" onClick={() => run("suspend", { reason }, "Suspend this account and revoke its admin sessions?")}>Suspend</Button></details><Button disabled={pending} variant="secondary" onClick={() => run("force-password-reset", {}, "Require a new password and send a reset email?")}>Force password reset</Button></>}
      {account.status === "locked" && <Button disabled={pending} variant="secondary" onClick={() => run("unlock", {}, "Unlock this administrator?")}>Unlock</Button>}
      {account.status === "suspended" && <Button disabled={pending} variant="secondary" onClick={() => run("activate", {}, "Reactivate this administrator?")}>Reactivate</Button>}
      {invited && account.status !== "invitation_revoked" && <Button disabled={pending} variant="secondary" onClick={() => run("revoke-invitation", {}, "Revoke the invitation link?")}>Revoke link</Button>}
      {invited && <Button disabled={pending} variant="danger" onClick={() => run("withdraw-invitation", {}, "Withdraw this pending invitation?")}>Withdraw invitation</Button>}
      {(invited || account.status === "withdrawn") && venue.role === "super_admin" && <Button disabled={pending} variant="secondary" onClick={() => run("resend", {}, account.status === "withdrawn" ? "Reinvite this administrator?" : null)}>{account.status === "withdrawn" ? "Reinvite" : "Resend link"}</Button>}
    </div>}
    {dialog}
    {pending && <p role="status" className="text-sm text-muted">Updating account…</p>}
    <FormAlert message={error} />
  </article>;
}
