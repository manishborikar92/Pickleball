"use client";

import { useId, useRef, useState } from "react";
import { Button, Card, FormAlert } from "@/components/shared";
import { DataTable, StatusBadge } from "@/components/shared/Table";
import { bookingStatuses } from "@/lib/schemas/admin-operations";
import { cn } from "@/lib/utils";
import { AdminReservationForm } from "./AdminReservationForm";
import { BookingTabs } from "./BookingTabs";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField, OperationsPagination } from "./OperationsFields";

const columns = [
  { key: "player_name", label: "Booking", render: (name, row) => (
    <div><p className="font-bold text-foreground [overflow-wrap:anywhere]">{name || (row.booking_type === "admin_block" ? "Court block" : "Player")}</p>
      {row.notes && <p className="max-w-52 [overflow-wrap:anywhere]">{row.notes}</p>}</div>
  ) },
  { key: "courts", label: "Courts", render: (courts) => courts.map(({ name }) => name).join(", ") },
  { key: "slot_date", label: "Date and time", render: (date, row) => `${date} · ${row.session_start_time}–${row.session_end_time}` },
  { key: "status", label: "Status", render: (value) => <StatusBadge value={value} /> },
  { key: "total_amount", label: "Booking total", render: (amount, row) => row.booking_type === "admin_block" ? "—"
    : new Intl.NumberFormat("en-IN", { style: "currency", currency: row.payment?.currency || "INR" }).format(amount) },
];

const renderBooking = (row) => (
  <dl className="grid gap-2 p-5 text-sm">
    {columns.map(({ key, label, render }) => (
      <div key={key} className="grid grid-cols-[6rem_minmax(0,1fr)] items-start gap-2">
        <dt className="text-muted">{label}</dt><dd>{render(row[key], row)}</dd>
      </div>
    ))}
  </dl>
);

export function BookingsManager({ venue, today, rows, pagination, query, canWalkIn, canManage, filterError }) {
  const tabs = [
    { id: "actions", label: "Booking actions" },
    ...(canManage ? [{ id: "list", label: "Booking list" }] : []),
  ];
  const defaultTab = canManage ? "list" : "actions";
  const [activeTab, setActiveTab] = useState(defaultTab);
  const [formVersions, setFormVersions] = useState({ walk_in: 0, admin_block: 0 });
  const [success, setSuccess] = useState("");
  const id = useId();
  const tabButtons = useRef({});
  const currentTab = useRef(defaultTab);
  const content = useRef(null);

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
            {!filterError && <DataTable data={rows} columns={columns} mobileCardRenderer={renderBooking} enablePagination={false}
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
    </ManagerSurface>
  );
}
