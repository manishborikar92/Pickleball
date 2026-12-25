"use client";

import { useCallback, useId, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, FormAlert, Portal } from "@/components/shared";
import { DataTable, StatusBadge } from "@/components/shared/Table";
import { bookingStatuses } from "@/lib/schemas/admin-operations";
import { cn } from "@/lib/utils";
import { cancelAdminBooking, releaseAdminBlock } from "@/lib/actions/adminOperations";
import { useOverlay } from "@/hooks/useOverlay";
import { AdminReservationForm } from "./AdminReservationForm";
import { BookingTabs } from "./BookingTabs";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField, OperationsPagination } from "./OperationsFields";

const columns = [
  { key: "player_name", label: "Booking", render: (name, row) => (
    <div><p className="font-bold text-foreground [overflow-wrap:anywhere]">{name || (row.booking_type === "admin_block" ? "Court block" : "Player")}</p>
      <span className="text-xs font-mono text-muted" title={row.id}>#{row.id.slice(0, 8)}</span>
      {row.notes && <p className="max-w-52 [overflow-wrap:anywhere]">{row.notes}</p>}</div>
  ) },
  { key: "courts", label: "Courts", render: (courts) => courts.map(({ name }) => name).join(", ") },
  { key: "slot_date", label: "Date and time", render: (date, row) => `${date} · ${row.session_start_time}–${row.session_end_time}` },
  { key: "status", label: "Status", render: (value) => <StatusBadge value={value} /> },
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

export function BookingsManager({ showActions, venue, today, rows, pagination, query, canWalkIn, canManage, canCancel, filterError }) {
  const tabs = [
    { id: "actions", label: "Booking actions" },
    ...(canManage ? [{ id: "list", label: "Booking list" }] : []),
  ];
  const defaultTab = canManage ? "list" : "actions";
  const [activeTab, setActiveTab] = useState(showActions ? "actions" : defaultTab);
  const [formVersions, setFormVersions] = useState({ walk_in: 0, admin_block: 0 });
  const [success, setSuccess] = useState("");
  const [operation, setOperation] = useState(null);
  const router = useRouter();
  const closeOperation = useCallback(() => setOperation(null), []);
  const id = useId();
  const tabButtons = useRef({});
  const currentTab = useRef(showActions ? "actions" : defaultTab);
  const content = useRef(null);
  const actionColumns = [...columns, {
    key: "action", label: "Actions", render: (_, row) => {
      if (row.can_release) return <Button variant="secondary" onClick={() => setOperation({ row, kind: "release" })}>Release block</Button>;
      if (canCancel && row.cancellation_credit !== null && row.cancellation_credit !== undefined) {
        return <Button variant="secondary" onClick={() => setOperation({ row, kind: "cancel" })}>Cancel booking</Button>;
      }
      return null;
    },
  }];

  function selectTab(tab, focus = false) {
    currentTab.current = tab;
    setActiveTab(tab);
    setSuccess("");
    content.current?.scrollTo({ top: 0 });
    if (focus) tabButtons.current[tab]?.focus();
  }

  function closeForm(kind) {
    setFormVersions((previous) => ({ ...previous, [kind]: previous[kind] + 1 }));
    if (currentTab.current === "actions") selectTab(defaultTab, true);
  }

  function onSuccess(kind, message) {
    closeForm(kind);
    setSuccess(message);
  }

  function onOperationSuccess(result) {
    const message = operation.kind === "release" ? "Court block released." :
      result.credit_issued === 0 ? "Booking cancelled. No wallet credit was due. Contact the customer through support." :
        `Booking cancelled. Wallet credit issued: ${new Intl.NumberFormat("en-IN", { style: "currency", currency: result.currency }).format(result.credit_issued)}. Contact the customer through support.`;
    setOperation(null);
    setFormVersions((previous) => ({ walk_in: previous.walk_in + 1, admin_block: previous.admin_block + 1 }));
    setSuccess(message);
    content.current?.scrollTo({ top: 0 });
    requestAnimationFrame(() => tabButtons.current.list?.focus());
    router.refresh();
  }

  function panelProps(tab) {
    return {
      id: `${id}-panel-${tab}`,
      role: "tabpanel",
      "aria-labelledby": `${id}-tab-${tab}`,
      hidden: activeTab !== tab,
      tabIndex: 0,
    };
  }

  return (
    <ManagerSurface title="Bookings" description={`Session times are shown in ${venue.timezone}.`}>
      <div className="mb-4 shrink-0">
        <BookingTabs {...{ tabs, activeTab, id, tabButtons, selectTab }} />
      </div>
      <div ref={content} className="min-w-0 space-y-4 md:min-h-0 md:flex-1 md:overflow-y-auto md:pr-2">
        <FormAlert type="success" message={success} />
        {canManage && (
          <section {...panelProps("list")} className="space-y-4">
            <Card className="p-4">
              <form key={new URLSearchParams(query).toString()} method="get" className="flex flex-wrap items-end gap-3">
                <OperationsField label="From" name="from" type="date" defaultValue={query.from || ""} />
                <OperationsField label="Through" name="to" type="date" defaultValue={query.to || ""} />
                <OperationsField label="Court" as="select" name="court_id" defaultValue={query.court_id || ""}>
                  <option value="">All courts</option>
                  {venue.courts.map((court) => <option key={court.id} value={court.id}>{court.name}</option>)}
                </OperationsField>
                <OperationsField label="Status" as="select" name="status" defaultValue={query.status || ""}>
                  <option value="">All statuses</option>
                  {bookingStatuses.map((status) => <option key={status} value={status}>{status.replaceAll("_", " ")}</option>)}
                </OperationsField>
                <Button type="submit" variant="secondary">Filter bookings</Button>
                {Object.keys(query).some((key) => key !== "page") && <Button href="/admin/bookings" variant="ghost">Clear filters</Button>}
              </form>
              <FormAlert className="mt-3" message={filterError} />
            </Card>
            {!filterError && <DataTable data={rows} columns={actionColumns} mobileCardRenderer={(row) => renderBooking(row, actionColumns)} enablePagination={false}
              enableSearch={false} enableSorting={false} enableFiltering={false}
              emptyTitle="No matching bookings" emptyDescription="Adjust the filters or record a new booking." />}
            <OperationsPagination path="/admin/bookings" {...{ query, pagination }} />
          </section>
        )}
        <section {...panelProps("actions")}>
          <div className={cn("grid items-start gap-4", canWalkIn && canManage && "xl:grid-cols-2")}>
            {canWalkIn && (
              <AdminReservationForm
                key={`walk-in-${formVersions.walk_in}`}
                venueId={venue.id}
                timezone={venue.timezone}
                today={today}
                kind="walk_in"
                onSuccess={(message) => onSuccess("walk_in", message)}
                onClose={() => closeForm("walk_in")}
              />
            )}
            {canManage && (
              <AdminReservationForm
                key={`court-block-${formVersions.admin_block}`}
                venueId={venue.id}
                timezone={venue.timezone}
                today={today}
                kind="admin_block"
                onSuccess={(message) => onSuccess("admin_block", message)}
                onClose={() => closeForm("admin_block")}
              />
            )}
          </div>
        </section>
      </div>
      {operation && <Portal><BookingOperationDialog
        venue={venue} operation={operation} onClose={closeOperation} onSuccess={onOperationSuccess}
        onConflict={() => router.refresh()} /></Portal>}
    </ManagerSurface>
  );
}

function BookingOperationDialog({ venue, operation, onClose, onSuccess, onConflict }) {
  const { row, kind } = operation;
  const cancelling = kind === "cancel";
  const title = useId();
  const busy = useRef(false);
  const submission = useRef(null);
  const [pending, run] = useTransition();
  const [error, setError] = useState(null);
  const dismiss = useCallback(() => { if (!busy.current) onClose(); }, [onClose]);
  const { containerRef, contentRef, handleBackdropClick } = useOverlay({ onClose: dismiss });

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
    <div ref={containerRef} onClick={handleBackdropClick} className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-3 sm:items-center">
      <div ref={contentRef} role="dialog" aria-modal="true" aria-labelledby={title} tabIndex={-1}
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-xl bg-surface-panel p-5 shadow-xl sm:p-6">
        <h2 id={title} className="text-xl font-bold">{cancelling ? "Cancel booking" : "Release court block"}</h2>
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
      </div>
    </div>
  );
}
