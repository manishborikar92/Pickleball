"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Button, Card, FormAlert } from "@/components/shared";
import { DataTable, StatusBadge } from "@/components/shared/Table";
import { bookingStatuses } from "@/lib/schemas/admin-operations";
import { AdminReservationForm } from "./AdminReservationForm";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField, OperationsPagination } from "./OperationsFields";

const columns = [
  { key: "player_name", label: "Booking", render: (name, row) => (
    <div><p className="font-bold text-foreground">{name || (row.booking_type === "admin_block" ? "Court block" : "Player")}</p>
      {row.notes && <p className="max-w-52 break-words">{row.notes}</p>}</div>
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
      <div key={key} className="grid grid-cols-[6rem_1fr] items-start gap-2">
        <dt className="text-muted">{label}</dt><dd>{render(row[key], row)}</dd>
      </div>
    ))}
  </dl>
);

export function AdminBookings({ venue, today, rows, pagination, query, canWalkIn, canManage }) {
  const router = useRouter();
  const [kind, setKind] = useState("");
  const [success, setSuccess] = useState("");
  const returnFocus = useRef(null);
  const open = (event, type) => {
    setSuccess("");
    returnFocus.current = event.currentTarget;
    setKind(type);
  };
  const close = () => {
    setKind("");
    returnFocus.current?.focus();
  };
  const onSuccess = (message) => {
    close();
    setSuccess(message);
    router.refresh();
  };

  return (
    <ManagerSurface title="Bookings" description={`Session times are shown in ${venue.timezone}.`}>
      <div className="grid gap-4 md:overflow-y-auto md:pr-2">
        <div className="flex flex-wrap gap-3">
          {canWalkIn && <Button type="button" onClick={(event) => open(event, "walk_in")}>New walk-in</Button>}
          {canManage && <Button type="button" variant="secondary" onClick={(event) => open(event, "admin_block")}>New court block</Button>}
        </div>
        <FormAlert type="success" message={success} />
        {kind && <AdminReservationForm key={kind} venueId={venue.id} timezone={venue.timezone} {...{ today, kind, onSuccess }} onClose={close} />}
        {canManage && (
          <>
            <Card className="p-4">
              <form method="get" className="flex flex-wrap items-end gap-3">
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
            </Card>
            <DataTable data={rows} columns={columns} mobileCardRenderer={renderBooking} enablePagination={false}
              enableSearch={false} enableSorting={false} enableFiltering={false}
              emptyTitle="No matching bookings" emptyDescription="Adjust the filters or record a new booking." />
            <OperationsPagination path="/admin/bookings" {...{ query, pagination }} />
          </>
        )}
      </div>
    </ManagerSurface>
  );
}
