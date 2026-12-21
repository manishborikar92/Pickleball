"use client";

import { DataTable, StatusBadge } from "@/components/shared/Table";
import { useTable } from "@/hooks/useTable";

const getColumns = (rows, currency) => [
  {
    key: "player",
    label: "Player",
    sortable: true,
    searchable: true,
    render: (val, row) => (
      <div className="min-w-0">
        <p className="truncate font-bold text-foreground">{val}</p>
        <p className="truncate text-xs text-muted">{row.id}</p>
      </div>
    ),
  },
  {
    key: "court",
    label: "Court",
    sortable: true,
    filterable: true,
    filterOptions: [...new Set(rows.map(({ court }) => court))].sort(),
  },
  {
    key: "time",
    label: "Time",
    sortable: true,
  },
  {
    key: "status",
    label: "Status",
    filterable: true,
    filterOptions: [...new Set(rows.map(({ status }) => status))].sort(),
    render: (val) => <StatusBadge value={val} />,
  },
  {
    key: "amount",
    label: "Booking total",
    sortable: true,
    className: "text-right md:pr-4",
    render: (val) => val === null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(val),
  },
];

export function AdminTable({ title, rows = [], currency, className }) {
  const activity = rows.map((row) => ({
    id: row.id, player: row.player_name || (row.booking_type === "admin_block" ? "Court block" : "Player"),
    court: row.courts.map(({ name }) => name).join(", "),
    time: `${row.session_start_time}–${row.session_end_time}`, status: row.status,
    amount: row.booking_type === "admin_block" ? null : row.total_amount,
  }));
  const columns = getColumns(activity, currency);
  const table = useTable(activity, {
    columns,
    defaultSortBy: "time",
    defaultSortOrder: "asc",
    defaultPageSize: 5,
  });

  return (
    <DataTable
      {...table}
      columns={columns}
      emptyTitle={`No records in ${title}`}
      emptyDescription="Bookings and court blocks for today will appear here."
      searchPlaceholder="Search by player name..."
      mobileCardRenderer={(row) => <MobileCardRow row={row} currency={currency} />}
      className={className}
    />
  );
}

function MobileCardRow({ row, currency }) {
  return (
    <div className="flex items-start justify-between gap-4 p-5 hover:bg-surface-high/10 transition-colors">
      <div className="min-w-0 flex-1">
        <p className="truncate font-bold text-foreground">{row.player}</p>
        <p className="mt-0.5 truncate text-xs text-muted">{row.id}</p>
        <p className="mt-2 text-sm font-medium text-muted">
          {row.court} <span className="mx-1 opacity-50">•</span> {row.time}
        </p>
      </div>
      <div className="flex shrink-0 flex-col items-end gap-2">
        <span>{row.amount === null ? "—" : new Intl.NumberFormat("en-IN", { style: "currency", currency }).format(row.amount)}</span>
        <StatusBadge value={row.status} />
      </div>
    </div>
  );
}
