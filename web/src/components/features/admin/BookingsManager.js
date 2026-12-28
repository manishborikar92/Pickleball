"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Button, Card, FormAlert } from "@/components/shared";
import { DataTable, StatusBadge } from "@/components/shared/Table";
import { bookingFilterOptions } from "@/lib/schemas/admin-operations";
import { cancelAdminBooking, releaseAdminBlock } from "@/lib/actions/adminOperations";
import { AdminConfirmDialog } from "./AdminConfirmDialog";
import { AdminReservationForm } from "./AdminReservationForm";
import { AdminTabs } from "./AdminTabs";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField, OperationsPagination } from "./OperationsFields";
import { useInlineEditor } from "./useInlineEditor";

const columns = [
  { key: "player_name", label: "Booking", render: (name, row) => (
    <div><p className="font-bold text-foreground [overflow-wrap:anywhere]">{name || (row.booking_type === "admin_block" ? "Court block" : "Player")}</p>
      <span className="text-xs font-mono text-muted" title={row.id}>#{row.id.slice(0, 8)}</span>
      {row.booking_type !== "admin_block" && <p className="text-xs text-muted">{row.booking_type === "walk_in" ? "Walk-in" : "Online"}</p>}
      {row.notes && <p className="max-w-52 [overflow-wrap:anywhere]">{row.notes}</p>}</div>
  ) },
  { key: "courts", label: "Courts", render: (courts) => courts.map(({ name }) => name).join(", ") },
  { key: "slot_date", label: "Date and time", render: (date, row) => `${date} · ${row.session_start_time}–${row.session_end_time}` },
  { key: "status", label: "Status", render: (value, row) => <StatusBadge value={row.booking_type === "admin_block"
    ? value === "cancelled" ? "Released" : row.can_release ? "Active" : "Past"
    : value === "pending_payment" ? "Payment hold" : value} /> },
  { key: "total_amount", label: "Booking total", render: (amount, row) => row.booking_type === "admin_block" ? "—"
    : new Intl.NumberFormat("en-IN", { style: "currency", currency: row.currency }).format(amount) },
];

const renderBooking = (row, actionColumns) => (
  <dl className="grid gap-2 p-5 text-sm">
    {actionColumns.map(({ key, label, render }) => {
      const value = render(row[key], row);
      return value === null ? null : (
        <div key={key} className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-2">
          <dt className="text-muted">{label}</dt><dd>{value}</dd>
        </div>
      );
    })}
  </dl>
);

export function BookingsManager({ tabs, activeTab, venue, ...props }) {
  return (
    <ManagerSurface title="Bookings" description={venue.name + " · " + venue.timezone}>
      <AdminTabs {...{ tabs, activeTab }} label="Booking operations">
        <BookingPanel key={activeTab} {...{ tabs, activeTab, venue, ...props }} />
      </AdminTabs>
    </ManagerSurface>
  );
}

function BookingPanel({ tabs, activeTab, venue, today, rows, pagination, query, canCancel, canSchedule, filterError }) {
  const blocks = activeTab === "blocks";
  const walkIn = activeTab === "walk-in";
  const [reservationPending, runReservation] = useTransition();
  const { editor, setEditor, editorId, closeEditor, toggleEditor, disclosure, canLeaveEditor } = useInlineEditor(reservationPending);
  const [formVersion, setFormVersion] = useState(0);
  const [availabilityRevision, setAvailabilityRevision] = useState(0);
  const [created, setCreated] = useState(null);
  const content = useRef(null);
  const [success, setSuccess] = useState("");
  const [operation, setOperation] = useState(null);
  const router = useRouter();
  const closeOperation = useCallback(() => setOperation(null), []);
  const actionColumns = [...columns, {
    key: "action", label: "Actions", render: (_, row) => {
      if (!blocks && row.booking_type === "admin_block") return <Button variant="secondary" href={"/admin/bookings?tab=blocks&group=all&from=" + row.slot_date + "&to=" + row.slot_date}>Court blocks</Button>;
      if (row.can_release) return <Button variant="secondary" disabled={reservationPending} onClick={() => setOperation({ row, kind: "release" })}>Release block</Button>;
      if (canCancel && row.cancellation_credit !== null && row.cancellation_credit !== undefined) {
        return <Button variant="secondary" onClick={() => setOperation({ row, kind: "cancel" })}>Cancel booking</Button>;
      }
      return null;
    },
  }];

  function closeForm() {
    if (walkIn) {
      setFormVersion(value => value + 1);
      if (tabs.some(tab => tab.id === "list")) router.push("/admin/bookings");
    } else closeEditor();
  }

  function onSuccess(message, row) {
    setSuccess(message);
    if (blocks) {
      setCreated(row);
      closeForm();
      router.replace("/admin/bookings?tab=blocks");
      router.refresh();
    } else {
      setFormVersion(value => value + 1);
      content.current?.focus();
    }
  }

  function onOperationSuccess(result) {
    const message = operation.kind === "release" ? "Court block released." :
      result.credit_issued === 0 ? "Booking cancelled. No wallet credit was due. Contact the customer through support." :
        `Booking cancelled. Wallet credit issued: ${new Intl.NumberFormat("en-IN", { style: "currency", currency: result.currency }).format(result.credit_issued)}. Contact the customer through support.`;
    if (editor) setAvailabilityRevision(value => value + 1);
    setOperation(null);
    setCreated(null);
    setSuccess(message);
    content.current?.scrollTo({ top: 0 });
    requestAnimationFrame(() => content.current?.focus());
    router.refresh();
  }

  const groups = blocks
    ? { active_blocks: "Active and upcoming", released_blocks: "Released", past_blocks: "Past", all: "All blocks" }
    : { customer: "Customer bookings", booked_sessions: "Booked sessions", live_holds: "Live holds", all: "All records" };
  const visible = blocks ? actionColumns.filter(column => column.key !== "total_amount") : actionColumns;
  const guardNavigation = (event) => {
    if (!canLeaveEditor()) event.preventDefault();
    else if (editor) setEditor(null);
  };
  const reservation = (walkIn || editor) && <AdminReservationForm key={formVersion} venueId={venue.id} timezone={venue.timezone}
    today={today} kind={walkIn ? "walk_in" : "admin_block"} onSuccess={onSuccess} onClose={closeForm}
    pending={reservationPending} run={runReservation} availabilityRevision={availabilityRevision} />;
  return (
    <>
        <div ref={content} tabIndex={-1} className="min-w-0 space-y-4">
          <FormAlert type="success" message={success} />
          {blocks && <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm text-muted">Reserve available slots for an event or maintenance. {canSchedule &&
                <Link className="text-accent underline" href="/admin/schedule?tab=exceptions" onNavigate={guardNavigation}>Change operating hours or close a date</Link>}</p>
              <Button type="button" disabled={reservationPending} {...disclosure("block")} onClick={(event) => {
                if (toggleEditor(event, { key: "block" })) setSuccess("");
              }}>Block court slots</Button>
            </div>
            {editor && <div id={editorId}>{reservation}</div>}
          </div>}
          {walkIn ? reservation : <>
            {created && !rows.some(row => row.id === created.id) && <Card className="p-3">{renderBooking(created, visible)}</Card>}
            <Card className="p-4">
              <form key={new URLSearchParams(query).toString()} method="get" className="flex flex-wrap items-end gap-3" onSubmit={guardNavigation}
                onChange={() => setCreated(null)}>
                <input type="hidden" name="tab" value={activeTab} />
                <BookingFilters {...{ blocks, groups, query }}>
                  <OperationsField label="From" name="from" type="date" defaultValue={query.from || ""} />
                  <OperationsField label="Through" name="to" type="date" defaultValue={query.to || ""} />
                  <OperationsField label="Court" as="select" name="court_id" defaultValue={query.court_id || ""}>
                    <option value="">All courts</option>
                    {venue.courts.map(court => <option key={court.id} value={court.id}>{court.name}</option>)}
                  </OperationsField>
                </BookingFilters>
                <Button type="submit" variant="secondary">{blocks ? "Filter blocks" : "Filter bookings"}</Button>
                <Button href={"/admin/bookings?tab=" + activeTab} variant="ghost" onNavigate={guardNavigation}>Clear filters</Button>
              </form>
              <FormAlert className="mt-3" message={filterError} />
            </Card>
            {!filterError && <DataTable data={rows} columns={visible} mobileCardRenderer={row => renderBooking(row, visible)}
              enablePagination={false} enableSearch={false} enableSorting={false} enableFiltering={false}
              emptyTitle={blocks ? "No matching court blocks" : "No matching bookings"}
              emptyDescription="Try a different date, court or filter." />}
            <OperationsPagination path="/admin/bookings" query={{ ...query, tab: activeTab, group: query.group || "all" }} pagination={pagination} onNavigate={guardNavigation} />
          </>}
        </div>
      {operation && <BookingOperationDialog venue={venue} operation={operation} onClose={closeOperation}
        onSuccess={onOperationSuccess} onConflict={() => {
          if (editor) setAvailabilityRevision(value => value + 1);
          router.refresh();
        }} />}
    </>
  );
}

function BookingFilters({ blocks, groups, query, children }) {
  const [group, setGroup] = useState(query.group || "all");
  const [type, setType] = useState(query.booking_type || "");
  const [status, setStatus] = useState(query.status || "");
  const { types, statuses } = bookingFilterOptions(group, type);

  function changeGroup(event) {
    const next = event.target.value;
    setGroup(next);
    const nextType = bookingFilterOptions(next, type).types.includes(type) ? type : "";
    setType(nextType);
    if (!bookingFilterOptions(next, nextType).statuses.includes(status)) setStatus("");
  }

  return <>
    <OperationsField label="Show" as="select" name="group" value={group} onChange={changeGroup}>
      {Object.entries(groups).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
    </OperationsField>
    {children}
    {!blocks && <>
      <OperationsField label="Type" as="select" name="booking_type" value={type} onChange={event => {
        setType(event.target.value);
        if (!bookingFilterOptions(group, event.target.value).statuses.includes(status)) setStatus("");
      }}>
        <option value="">All types</option>
        {types.map(value => <option key={value} value={value}>{value === "admin_block" ? "Court block" : value === "walk_in" ? "Walk-in" : "Online"}</option>)}
      </OperationsField>
      <OperationsField label="Status" as="select" name="status" value={status} disabled={group === "live_holds"} onChange={event => setStatus(event.target.value)}>
        <option value="">{group === "live_holds" ? "Payment hold" : "All statuses"}</option>
        {statuses.map(value => <option key={value} value={value}>
          {value === "pending_payment" ? "Payment hold" : value === "walk_in" ? "Walk-in" : value === "admin_block" ? "Court block" : value}
        </option>)}
      </OperationsField>
    </>}
  </>;
}

function BookingOperationDialog({ venue, operation, onClose, onSuccess, onConflict }) {
  const { row, kind } = operation;
  const cancelling = kind === "cancel";
  const busy = useRef(false);
  const submission = useRef(null);
  const [pending, run] = useTransition();
  const [error, setError] = useState(null);
  const dismiss = useCallback(() => { if (!busy.current) onClose(); }, [onClose]);

  function submit(event) {
    event.preventDefault();
    if (busy.current) return;
    const reason = new FormData(event.currentTarget).get("reason")?.trim();
    if (cancelling && submission.current?.reason !== reason) {
      submission.current = { reason, key: crypto.randomUUID() };
    }
    busy.current = true;
    setError(null);
    run(async () => {
      try {
        const result = cancelling
          ? await cancelAdminBooking(venue.id, row.id, submission.current.key, { reason })
          : await releaseAdminBlock(venue.id, row.id);
        if (result.ok) onSuccess(result.data);
        else {
          setError(result.error);
          if (result.error.status === 409) onConflict();
        }
      } catch {
        setError({ message: "The request could not be completed. Please retry." });
      } finally {
        busy.current = false;
      }
    });
  }

  return (
    <AdminConfirmDialog title={cancelling ? "Cancel booking" : "Release court block"} onClose={dismiss}>
        <div className="my-4 space-y-1 text-sm">
          {row.player_name && <p className="font-bold">{row.player_name}</p>}
          <p>{row.courts.map(({ name }) => name).join(", ")}</p>
          <p>{row.slot_date} · {row.session_start_time}–{row.session_end_time} · {venue.timezone}</p>
          <StatusBadge value={row.status} />
          {cancelling ? (
            <p className="pt-2">Wallet credit: <strong>{new Intl.NumberFormat("en-IN", { style: "currency", currency: row.currency }).format(row.cancellation_credit)}</strong>. The customer will need to be informed through support.</p>
          ) : <p className="pt-2">{row.notes || "Court block"}<br />Eligible future slots will become available again.</p>}
        </div>
        <form onSubmit={submit} className="space-y-4">
          <FormAlert message={error?.message} />
          {cancelling && <OperationsField label="Cancellation reason" name="reason" as="textarea" maxLength={500}
            required disabled={pending} error={error?.fieldErrors?.reason?.[0]} />}
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={dismiss} disabled={pending}>Keep {cancelling ? "booking" : "block"}</Button>
            <Button type="submit" disabled={pending}>{pending ? "Processing…" : cancelling ? "Confirm cancellation" : "Confirm release"}</Button>
          </div>
        </form>
    </AdminConfirmDialog>
  );
}
