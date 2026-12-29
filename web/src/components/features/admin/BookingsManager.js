"use client";

import { useCallback, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, FormAlert } from "@/components/shared";
import { DataTable, StatusBadge } from "@/components/shared/Table";
import { bookingFilterOptions } from "@/lib/schemas/admin-operations";
import { cancelAdminBooking } from "@/lib/actions/adminOperations";
import { AdminConfirmDialog } from "./AdminConfirmDialog";
import { AdminReservationForm } from "./AdminReservationForm";
import { AdminTabs } from "./AdminTabs";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField, OperationsPagination } from "./OperationsFields";

const columns = [
  { key: "player_name", label: "Booking", render: (name, row) => (
    <div><p className="font-bold text-foreground [overflow-wrap:anywhere]">{name || "Player"}</p>
      <span className="text-xs font-mono text-muted" title={row.id}>#{row.id.slice(0, 8)}</span>
      <p className="text-xs text-muted">{row.booking_type === "walk_in" ? "Walk-in" : "Online"}</p>
      {row.notes && <p className="max-w-52 [overflow-wrap:anywhere]">{row.notes}</p>}</div>
  ) },
  { key: "courts", label: "Courts", render: (courts) => courts.map(({ name }) => name).join(", ") },
  { key: "slot_date", label: "Date and time", render: (date, row) => `${date} · ${row.session_start_time}–${row.session_end_time}` },
  { key: "status", label: "Status", render: (value) => <StatusBadge value={value === "pending_payment" ? "Payment hold" : value} /> },
  { key: "total_amount", label: "Booking total", render: (amount, row) =>
    new Intl.NumberFormat("en-IN", { style: "currency", currency: row.currency }).format(amount) },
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

const groups = { all: "All bookings", booked_sessions: "Booked sessions", live_holds: "Live holds" };

function BookingPanel({ tabs, activeTab, venue, today, rows, pagination, query, canCancel, filterError }) {
  const [reservationPending, runReservation] = useTransition();
  const [formVersion, setFormVersion] = useState(0);
  const content = useRef(null);
  const [success, setSuccess] = useState("");
  const [cancellation, setCancellation] = useState(null);
  const router = useRouter();
  const closeCancellation = useCallback(() => setCancellation(null), []);
  const actionColumns = [...columns, {
    key: "action", label: "Actions", render: (_, row) => {
      if (canCancel && row.cancellation_credit != null) {
        return <Button variant="secondary" onClick={() => { setSuccess(""); setCancellation(row); }}>Cancel booking</Button>;
      }
      return null;
    },
  }];

  function closeWalkIn() {
    setFormVersion(value => value + 1);
    if (tabs.some(tab => tab.id === "list")) router.push("/admin/bookings");
  }

  function onWalkInSuccess(message) {
    setSuccess(message);
    setFormVersion(value => value + 1);
    content.current?.focus();
  }

  function onCancellationSuccess(result) {
    const message = result.credit_issued === 0 ? "Booking cancelled. No wallet credit was due. Contact the customer through support." :
      `Booking cancelled. Wallet credit issued: ${new Intl.NumberFormat("en-IN", { style: "currency", currency: result.currency }).format(result.credit_issued)}. Contact the customer through support.`;
    setCancellation(null);
    setSuccess(message);
    content.current?.scrollTo({ top: 0 });
    requestAnimationFrame(() => content.current?.focus());
    router.refresh();
  }

  return (
    <>
      <div ref={content} tabIndex={-1} className="min-w-0 space-y-4">
        <FormAlert type="success" message={success} />
        {activeTab === "walk-in" ? (
          <AdminReservationForm key={formVersion} venueId={venue.id} timezone={venue.timezone}
            today={today} onSuccess={onWalkInSuccess} onClose={closeWalkIn} onAttempt={() => setSuccess("")}
            pending={reservationPending} run={runReservation} />
        ) : (
          <>
            <Card className="p-4">
              <form key={new URLSearchParams(query).toString()} method="get" className="flex flex-wrap items-end gap-3">
                <input type="hidden" name="tab" value={activeTab} />
                <BookingFilters query={query}>
                  <OperationsField label="From" name="from" type="date" defaultValue={query.from || ""} />
                  <OperationsField label="Through" name="to" type="date" defaultValue={query.to || ""} />
                  <OperationsField label="Court" as="select" name="court_id" defaultValue={query.court_id || ""}>
                    <option value="">All courts</option>
                    {venue.courts.map(court => <option key={court.id} value={court.id}>{court.name}</option>)}
                  </OperationsField>
                </BookingFilters>
                <Button type="submit" variant="secondary">Filter bookings</Button>
                <Button href="/admin/bookings?tab=list" variant="ghost">Clear filters</Button>
              </form>
              <FormAlert className="mt-3" message={filterError} />
            </Card>
            {!filterError && <DataTable data={rows} columns={actionColumns} mobileCardRenderer={row => renderBooking(row, actionColumns)}
              enablePagination={false} enableSearch={false} enableSorting={false} enableFiltering={false}
              emptyTitle="No matching bookings" emptyDescription="Try a different date, court or filter." />}
            <OperationsPagination path="/admin/bookings" query={{ ...query, tab: activeTab }} pagination={pagination} />
          </>
        )}
      </div>
      {cancellation && <BookingCancellationDialog venue={venue} row={cancellation} onClose={closeCancellation}
        onSuccess={onCancellationSuccess} onConflict={() => router.refresh()} />}
    </>
  );
}

function BookingFilters({ query, children }) {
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
    <OperationsField label="Type" as="select" name="booking_type" value={type} onChange={event => {
      setType(event.target.value);
      if (!bookingFilterOptions(group, event.target.value).statuses.includes(status)) setStatus("");
    }}>
      <option value="">All types</option>
      {types.map(value => <option key={value} value={value}>{value === "walk_in" ? "Walk-in" : "Online"}</option>)}
    </OperationsField>
    <OperationsField label="Status" as="select" name="status" value={status} disabled={group === "live_holds"} onChange={event => setStatus(event.target.value)}>
      <option value="">{group === "live_holds" ? "Payment hold" : "All statuses"}</option>
      {statuses.map(value => <option key={value} value={value}>
        {value === "pending_payment" ? "Payment hold" : value === "walk_in" ? "Walk-in" : value}
      </option>)}
    </OperationsField>
  </>;
}

function BookingCancellationDialog({ venue, row, onClose, onSuccess, onConflict }) {
  const busy = useRef(false);
  const submission = useRef(null);
  const [pending, run] = useTransition();
  const [error, setError] = useState(null);
  const dismiss = useCallback(() => { if (!busy.current) onClose(); }, [onClose]);

  function submit(event) {
    event.preventDefault();
    if (busy.current) return;
    const reason = new FormData(event.currentTarget).get("reason")?.trim();
    if (submission.current?.reason !== reason) {
      submission.current = { reason, key: crypto.randomUUID() };
    }
    busy.current = true;
    setError(null);
    run(async () => {
      try {
        const result = await cancelAdminBooking(venue.id, row.id, submission.current.key, { reason });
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
    <AdminConfirmDialog title="Cancel booking" onClose={dismiss}>
        <div className="my-4 space-y-1 text-sm">
          {row.player_name && <p className="font-bold">{row.player_name}</p>}
          <p>{row.courts.map(({ name }) => name).join(", ")}</p>
          <p>{row.slot_date} · {row.session_start_time}–{row.session_end_time} · {venue.timezone}</p>
          <StatusBadge value={row.status} />
          <p className="pt-2">Wallet credit: <strong>{new Intl.NumberFormat("en-IN", { style: "currency", currency: row.currency }).format(row.cancellation_credit)}</strong>. The customer will need to be informed through support.</p>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <FormAlert message={error?.message} />
          <OperationsField label="Cancellation reason" name="reason" as="textarea" maxLength={500}
            required disabled={pending} error={error?.fieldErrors?.reason?.[0]} />
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="secondary" onClick={dismiss} disabled={pending}>Keep booking</Button>
            <Button type="submit" disabled={pending}>{pending ? "Processing…" : "Confirm cancellation"}</Button>
          </div>
        </form>
    </AdminConfirmDialog>
  );
}
