"use client";

import { useSyncExternalStore } from "react";
import { Button } from "@/components/shared";
import { DataTable, StatusBadge } from "@/components/shared/Table";
import { useTable } from "@/hooks/useTable";

const DEFAULT_PAGE_SIZE = 20;
const tableMediaQuery = "(min-width: 48rem)";

function subscribeToTableLayout(onChange) {
  const query = window.matchMedia(tableMediaQuery);
  query.addEventListener("change", onChange);
  return () => query.removeEventListener("change", onChange);
}

const isDesktopTable = () => window.matchMedia(tableMediaQuery).matches;

const COLUMNS = [
  {
    key: "name",
    label: "Court",
    sortable: true,
    render: (val, row) => (
      <div className="min-w-0 flex flex-col">
        <strong className="text-base font-bold text-foreground [overflow-wrap:anywhere]">{val}</strong>
        <span className="md:hidden mt-0.5 text-xs font-medium text-muted [overflow-wrap:anywhere]">{row.scope}</span>
      </div>
    ),
  },
  {
    key: "scope",
    label: "Surface type",
    sortable: true,
    className: "hidden md:table-cell text-muted [overflow-wrap:anywhere]",
  },
  {
    key: "value",
    label: "Environment",
    sortable: true,
  },
  {
    key: "status",
    label: "Status",
    sortable: true,
    render: (val) => <StatusBadge value={val} />,
  },
  {
    key: "action",
    label: "Actions",
    sortable: false,
    className: "text-right md:w-[120px]",
    render: (_, row) => {
      if (!row.action) return null;
      return (
        <Button
          type="button"
          variant="secondary"
          onClick={row.action}
          disabled={row.disabled}
          aria-label={`${row.actionLabel || "Toggle"} ${row.name}`}
          {...row.disclosure}
          data-court-id={row.id}
          className="py-1.5 px-3 text-xs min-h-[2rem] w-full md:w-auto"
        >
          {row.actionLabel || "Toggle"}
        </Button>
      );
    },
  },
];

export function SimpleRows({ rows = [], className, renderDetails, onViewChange }) {
  const desktop = useSyncExternalStore(subscribeToTableLayout, isDesktopTable, () => false);
  const columns = rows.some(({ action }) => action) ? COLUMNS : COLUMNS.filter(({ key }) => key !== "action");
  const table = useTable(rows, {
    columns,
    defaultPageSize: DEFAULT_PAGE_SIZE,
  });

  const withViewChange = (action) => (value) => {
    if (!onViewChange || onViewChange()) action(value);
  };

  return (
    <DataTable
      {...table}
      toggleSort={withViewChange(table.toggleSort)}
      setPage={withViewChange(table.setPage)}
      setPageSize={withViewChange(table.setPageSize)}
      columns={columns}
      enableSearch={false}
      enableFiltering={false}
      resetFilters={undefined}
      enablePagination={rows.length > DEFAULT_PAGE_SIZE || table.pageSize !== DEFAULT_PAGE_SIZE}
      emptyTitle="No courts configured"
      emptyDescription="Courts will appear here when they are configured for the venue."
      renderRowDetails={desktop ? renderDetails : undefined}
      mobileCardRenderer={(row) => <MobileCardRow row={row} details={!desktop && renderDetails?.(row)} />}
      className={className}
    />
  );
}

function MobileCardRow({ row, details }) {
  return (
    <div className="flex flex-col gap-3 p-5 hover:bg-surface-high/10 transition-colors">
      <div className="min-w-0 flex flex-col">
        <strong className="text-base font-bold text-foreground [overflow-wrap:anywhere]">{row.name}</strong>
        <span className="mt-0.5 text-xs font-medium text-muted [overflow-wrap:anywhere]">{row.scope}</span>
      </div>
      
      <div className="flex items-center justify-between">
        <span className="text-sm font-medium text-foreground">{row.value}</span>
        <StatusBadge value={row.status} />
      </div>

      {row.action && (
        <Button
          type="button"
          variant="secondary"
          onClick={row.action}
          disabled={row.disabled}
          aria-label={`${row.actionLabel || "Toggle"} ${row.name}`}
          {...row.disclosure}
          data-court-id={row.id}
          className="mt-2 w-full py-2.5 text-sm"
        >
          {row.actionLabel || "Toggle"}
        </Button>
      )}
      {details}
    </div>
  );
}
