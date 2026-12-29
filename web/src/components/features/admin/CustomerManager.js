"use client";

import { AdminTabs } from "./AdminTabs";
import { useAdminConfirmation } from "./AdminConfirmDialog";
import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Card, FormAlert, FormField, Input, Textarea, useClearToast, useToast } from "@/components/shared";
import { Currency, StatusBadge } from "@/components/shared/Table";
import { TablePagination } from "@/components/shared/Table/TablePagination";
import { getCustomerHistory, issueCustomerCredit, searchCustomers, updateCustomerPhone } from "@/lib/actions/admin-users";
import { fail } from "@/lib/actions/result";
import { formatDateTime, formatTime12Hour } from "@/lib/formatters";

export function CustomerManager({ venue }) {
  const clearConfirmations = useClearToast();
  const [phone, setPhone] = useState("");
  const [result, setResult] = useState(null);
  const [pending, start] = useTransition();
  const [customer, setCustomer] = useState(null);
  function search(event) {
    event.preventDefault();
    clearConfirmations();
    setCustomer(null);
    setResult(null);
    start(async () => {
      const response = await searchCustomers(venue.venueId, phone).catch(() => fail(null));
      setResult(response);
      if (response.ok) setCustomer(response.data.data[0] || null);
    });
  }
  return <>
    <Card className="p-5 space-y-3">
      <h2 className="text-lg font-bold">Find a customer</h2>
      <form onSubmit={search} className="flex flex-wrap items-end gap-3">
        <FormField label="Customer phone" required>{(id) => <Input id={id} type="tel" value={phone} onChange={(event) => setPhone(event.target.value)} placeholder="9876543210" required autoComplete="off" disabled={pending} />}</FormField>
        <Button type="submit" disabled={pending}>{pending ? "Searching…" : "Search"}</Button>
      </form>
      <FormAlert message={result && !result.ok ? result.error.message : null} />
      {result?.ok && !customer && <p role="status" className="text-sm text-muted">No customer found at this venue.</p>}
    </Card>
    {customer && <CustomerDetails key={customer.id} {...{ customer, venue }} onChange={updated => setCustomer(current => current?.id === updated.id ? updated : current)} />}
  </>;
}

function CustomerDetails({ customer, venue, onChange }) {
  const clearConfirmations = useClearToast();
  const [kind, setKind] = useState("bookings");
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [result, setResult] = useState(null);
  const [bookingId, setBookingId] = useState("");
  const key = `${kind}:${page}:${revision}`;
  const canCredits = venue.permissions.includes("issue_credits");
  useEffect(() => {
    let live = true;
    getCustomerHistory(venue.venueId, customer.id, kind, page).catch(() => fail(null)).then((response) => { if (live) setResult({ key, response }); });
    return () => { live = false; };
  }, [venue.venueId, customer.id, kind, page, key]);
  const response = result?.key === key ? result.response : null;
  const pagination = response?.data?.meta?.pagination;
  return <Card className="p-5 space-y-4">
    <div className="flex flex-wrap justify-between gap-3"><div><h2 className="text-xl font-bold">{customer.name || "Unnamed customer"}</h2><p className="text-sm text-muted">{customer.phone} · {customer.phone_verified ? "Verified" : "Unverified"}</p></div></div>
    {venue.permissions.includes("manage_courts") && <PhoneChangeForm customer={customer} venue={venue} onChange={onChange} />}
    <AdminTabs label="Customer history" activeTab={kind}
      tabs={["bookings", ...(canCredits ? ["wallet"] : []), "rewards"].map(id => ({ id, label: id[0].toUpperCase() + id.slice(1) }))}
      onSelect={tab => { clearConfirmations(); setKind(tab); setPage(1); setBookingId(""); }}>
    {!response && <p role="status" className="text-muted">Loading {kind}…</p>}
    {response && !response.ok && <><FormAlert message={response.error.message} /><Button variant="secondary" onClick={() => setRevision((value) => value + 1)}>Retry</Button></>}
    {response?.ok && <>
      {kind === "wallet" && <><p className="text-lg">Global wallet balance <Currency value={response.data.meta.balance} /></p><CreditForm customer={customer} venue={venue} bookingId={bookingId} refresh={() => { setBookingId(""); setPage(1); setRevision((value) => value + 1); }} /></>}
      <HistoryTable kind={kind} rows={response.data.data} onCredit={canCredits ? id => { clearConfirmations(); setBookingId(id); setKind("wallet"); setPage(1); } : null} />
      {pagination?.total > 0 && <TablePagination page={pagination.page} pageSize={pagination.limit} totalCount={pagination.total} onPageChange={setPage} />}
    </>}
    </AdminTabs>
  </Card>;
}

function HistoryTable({ kind, rows, onCredit }) {
  if (!rows.length) return <p className="text-sm text-muted">No {kind === "wallet" ? "wallet transactions" : kind} found.</p>;
  const headers = kind === "bookings" ? ["Date / time", "Courts", "Status", "Amount"] : kind === "wallet" ? ["Date", "Type / reason", "Amount", "Balance after"] : ["Reward", "Status", "Outcome", "Voucher"];
  return <div className="overflow-x-auto"><table className="w-full min-w-[520px] text-sm text-left"><thead><tr className="border-b border-line text-muted">{headers.map((header) => <th key={header} scope="col" className="p-2 font-semibold">{header}</th>)}</tr></thead><tbody>{rows.map((row) => <tr key={row.id} className="border-b border-line/60">
    {kind === "bookings" ? <><td className="p-2">{row.slot_date}<br />{formatTime12Hour(row.session_start_time)} – {formatTime12Hour(row.session_end_time)}<br /><span className="text-xs font-mono">#{row.id.slice(0, 8)}</span> <CopyBooking id={row.id} />{onCredit && <Button variant="ghost" onClick={() => onCredit(row.id)}>Issue credit</Button>}</td><td className="p-2">{row.court_names.join(", ")}</td><td className="p-2"><StatusBadge value={row.status} /></td><td className="p-2"><Currency value={row.total_amount} /></td></> : kind === "wallet" ? <><td className="p-2">{formatDateTime(row.created_at)}</td><td className="p-2">{row.type === "credit_issued" ? "Credit" : "Debit"}<br /><span className="text-muted">{row.reason}</span></td><td className="p-2"><Currency value={row.amount} /></td><td className="p-2"><Currency value={row.balance_after} /></td></> : <><td className="p-2">{row.mechanism_name}<br /><span className="text-muted">Expires {formatDateTime(row.expires_at)}</span></td><td className="p-2"><StatusBadge value={row.status} /></td><td className="p-2">{row.outcome?.label || "—"}</td><td className="p-2">{row.voucher?.code || "—"}{row.voucher && <><br />{row.voucher.redeemed ? "Redeemed" : `Valid until ${formatDateTime(row.voucher.valid_until)}`}</>}</td></>}
  </tr>)}</tbody></table></div>;
}

function CopyBooking({ id }) {
  const beginConfirmation = useToast();
  const [message, setMessage] = useState("");
  return <><Button variant="ghost" onClick={async () => {
    const showSuccess = beginConfirmation();
    setMessage("");
    try { await navigator.clipboard.writeText(id); showSuccess("Booking ID copied."); }
    catch { setMessage(id); }
  }}>Copy ID</Button><span role="status">{message}</span></>;
}

function CreditForm({ customer, venue, refresh, bookingId }) {
  const { confirm, dialog } = useAdminConfirmation();
  const [pending, start] = useTransition();
  const beginConfirmation = useToast();
  const [feedback, setFeedback] = useState(null);
  const retry = useRef(null);
  function submit(event) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const fields = Object.fromEntries(new FormData(form));
    const input = { ...fields, ...(fields.booking_id ? {} : { booking_id: undefined }) };
    confirm("Issue wallet credit", "Credit ₹" + fields.amount + " to " + (customer.name || customer.phone)
      + " for " + fields.reason + (fields.booking_id ? " · Booking " + fields.booking_id : ""), () => issue(input, form));
  }
  function issue(input, form) {
    const showSuccess = beginConfirmation();
    setFeedback(null);
    const fingerprint = JSON.stringify(input);
    if (retry.current?.fingerprint !== fingerprint) retry.current = { fingerprint, key: crypto.randomUUID() };
    start(async () => {
      const result = await issueCustomerCredit(venue.venueId, customer.id, retry.current.key, input).catch(() => fail(null, { message: "The credit result is unavailable. Retry with the same amount and reason to recover it safely." }));
      if (!result.ok) return setFeedback(result);
      retry.current = null;
      delete form.dataset.adminDirty;
      form.reset();
      showSuccess("Wallet credit issued.");
      refresh();
    });
  }
  return <details open={Boolean(bookingId) || undefined} className="rounded-xl border border-line p-4"><summary className="font-semibold cursor-pointer">Issue manual credit</summary>
    <form onChange={event => { event.currentTarget.dataset.adminDirty = "true"; }} onSubmit={submit} className="grid gap-3 pt-3"><fieldset disabled={pending} className="grid gap-3 sm:grid-cols-2">
      <FormField label="Credit amount (INR)" required>{(id) => <Input id={id} name="amount" type="number" step="0.01" min="0.01" max="99999999.99" required />}</FormField>
      <FormField label="Related booking ID (optional)">{(id) => <Input id={id} name="booking_id" defaultValue={bookingId} />}</FormField>
      <FormField label="Reason (visible to customer)" required>{(id) => <Textarea id={id} name="reason" required maxLength={500} />}</FormField>
    </fieldset><Button type="submit" disabled={pending} className="justify-self-start">{pending ? "Issuing…" : "Issue credit"}</Button>
      <FormAlert message={feedback?.error?.message} />
    </form>{dialog}</details>;
}

function PhoneChangeForm({ customer, venue, onChange }) {
  const { confirm, dialog } = useAdminConfirmation();
  const [newPhone, setNewPhone] = useState("");
  const [challenge, setChallenge] = useState(null);
  const beginConfirmation = useToast();
  const [feedback, setFeedback] = useState(null);
  const [pending, start] = useTransition();
  function submit(event) {
    event.preventDefault();
    if (pending) return;
    const form = event.currentTarget;
    const code = new FormData(form).get("otp");
    if (challenge) return confirm("Change customer phone", "Replace " + customer.phone + " with " + newPhone + " and sign the customer out of existing OTP sessions?", () => update(code, form));
    update(code, form);
  }
  function update(code, form) {
    const showSuccess = beginConfirmation();
    setFeedback(null);
    start(async () => {
      const result = await updateCustomerPhone(venue.venueId, customer.id, { phone: newPhone, ...(challenge ? { challenge_id: challenge.challenge_id, otp: code } : {}) }, Boolean(challenge)).catch(() => fail(null));
      if (!result.ok) return setFeedback(result);
      if (challenge) {
        delete form.dataset.adminDirty;
        onChange(result.data.data);
        setChallenge(null);
        setNewPhone("");
        showSuccess("Customer phone updated.");
      } else {
        setChallenge(result.data.data);
        setFeedback(result);
      }
    });
  }
  return <details className="rounded-xl border border-line p-4"><summary className="font-semibold cursor-pointer">Change customer phone</summary><form onChange={event => { event.currentTarget.dataset.adminDirty = "true"; }} onSubmit={submit} className="grid gap-3 pt-3"><fieldset disabled={pending} className="grid gap-3 sm:grid-cols-2">
    <FormField label="New phone number" required>{(id) => <Input id={id} type="tel" value={newPhone} onChange={(event) => setNewPhone(event.target.value)} readOnly={Boolean(challenge)} required />}</FormField>
    {challenge && <FormField label="Code sent to the new number" required>{(id) => <Input id={id} name="otp" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} required />}</FormField>}
    </fieldset><div className="flex gap-2 flex-wrap"><Button type="submit" disabled={pending}>{pending ? "Submitting…" : challenge ? "Verify and update phone" : "Send verification code"}</Button>{challenge && <Button type="button" variant="secondary" disabled={pending} onClick={() => { setChallenge(null); setFeedback(null); }}>Start again / resend</Button>}</div>
    <FormAlert type={feedback?.ok ? "success" : "error"} message={feedback?.ok ? "Verification code sent to the new phone." : feedback?.error?.message} />
  </form>{dialog}</details>;
}
