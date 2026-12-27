"use client";

import { FilterNav, filterItem } from "@/components/shared/CollectionNav";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button, SectionHeader } from "@/components/shared";
import { DataTable, StatusBadge, Currency, DateTime } from "@/components/shared/Table";
import { formatCurrency } from "@/lib/bookingEngine";
import { BOOKING_FILTER_STATUSES, BOOKING_PAGE_SIZES, myBookingsHref } from "@/lib/schemas/my-bookings";


/* ── Column Definitions ─────────────────────────── */

const BOOKING_COLUMNS = [
  {
    key: "courtNames",
    label: "Court / Venue",
    sortable: true,
    render: (val, row) => (
      <div>
        <strong className="text-sm font-bold text-foreground sm:text-base">
          {Array.isArray(val) ? val.join(", ") : val || "Court"}
        </strong>
        <span className="mx-1 text-muted/50 font-normal">&mdash;</span>
        <span className="text-xs sm:text-sm text-muted">{row.venueName}</span>
        {row.pendingRewardId && (
          <div className="mt-1.5">
            <RewardBadgeLink />
          </div>
        )}
      </div>
    ),
  },
  {
    key: "slotDate",
    label: "Reservation Date",
    sortable: true,
    render: (val, row) => <DateTime date={val} time={row.time} />,
  },
  {
    key: "status",
    label: "Status",
    filterable: true,
    filterOptions: BOOKING_FILTER_STATUSES,
    render: (val) => <StatusBadge value={val} />,
  },
  {
    key: "totalAmount",
    label: "Booking amount",
    sortable: true,
    render: (val) => <Currency value={val} />,
  },
  {
    key: "actions",
    label: "",
    className: "text-left md:w-[150px]",
    sortable: false,
    render: (_, row) => <BookingAction row={row} />,
  },
];

export function BookingsView({ bookings = [], query, pagination, error = "" }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const navigate = (changes) => {
    if (pending) return;
    startTransition(() => router.push(myBookingsHref({ ...query, ...changes }), { scroll: false }));
  };
  const pageSize = pagination?.limit ?? query.limit;
  const pageSizeOptions = [...new Set([...BOOKING_PAGE_SIZES, pageSize])].sort((a, b) => a - b);
  const resetFilters = () => navigate({ status: "", group: "", page: 1 });

  return (
    <div className="space-y-8 sm:space-y-10 flex flex-col">
      <div className="shrink-0">
        <SectionHeader align="left" title="My Bookings">
          View your booking history and filter reservations by status.
        </SectionHeader>
      </div>

      <FilterNav label="Booking groups" activeKey={query.group || ""}>
        {["", "upcoming", "past", "cancelled"].map(group => (
          <button className={filterItem} key={group} aria-current={(query.group || "") === group ? "page" : undefined}
            disabled={pending} onClick={() => navigate({ group, page: 1, status: "" })}>
            {group ? group[0].toUpperCase() + group.slice(1) : "All"}
          </button>
        ))}
      </FilterNav>
      <DataTable
        data={bookings}
        rawCount={pagination?.total ?? 0}
        page={pagination?.page ?? query.page}
        pageSize={pageSize}
        pageSizeOptions={pageSizeOptions}
        filters={query.status ? { status: query.status } : {}}
        setPage={(page) => navigate({ page })}
        setPageSize={(limit) => navigate({ limit, page: 1 })}
        setFilter={(_key, status) => navigate({ status, page: 1 })}
        resetFilters={resetFilters}
        showEmptyPagination={Boolean(pagination)}
        loading={pending}
        error={error}
        onRetry={() => startTransition(() => router.refresh())}
        columns={BOOKING_COLUMNS}
        enableSearch={false}
        enableSorting={false}
        emptyTitle={query.status || query.group ? "No matching bookings" : "No bookings yet"}
        emptyDescription={query.status || query.group ? "Clear the filters to view your other reservations." : "Once you book a court, your reservations will show up here."}
        emptyAction={query.status || query.group ? resetFilters : null}
        mobileCardRenderer={MobileBookingCard}
        className="md:flex-1 md:min-h-0"
      />
    </div>
  );
}

/* ── Reward Badge ───────────────────────────────── */

/**
 * Accent badge on booking rows with an unrevealed reward instance (UX spec
 * §3.1) — links to My Rewards, where the scratch card is embedded inline.
 */
function RewardBadgeLink() {
  return (
    <Link
      href="/dashboard/rewards"
      onClick={(e) => e.stopPropagation()}
      aria-label="Scratch card waiting — reveal your reward in My Rewards"
      className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent px-2.5 py-0.5 text-xs font-bold leading-5 text-black transition-opacity hover:opacity-85 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <span aria-hidden="true">🎁</span>
      <span>Scratch Card waiting!</span>
    </Link>
  );
}

/* ── Custom Mobile Layout Renderers ─────────────── */

function MobileBookingCard(row) {
  return (
    <div className="flex flex-col gap-3 p-5 hover:bg-surface-high/10 transition-colors">
      <div className="flex flex-col">
        <p className="font-bold text-foreground">
          {row.courtNames?.join(", ") || "Court"} <span className="text-muted/65 font-normal mx-1">&mdash;</span> {row.venueName}
        </p>
        <div className="mt-1">
          <DateTime date={row.slotDate} time={row.time} />
        </div>
        {row.pendingRewardId && (
          <div className="mt-2">
            <RewardBadgeLink />
          </div>
        )}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line/40 pt-2.5">
        <div className="flex items-center gap-2">
          <StatusBadge value={row.status} />
          <Currency value={row.totalAmount} />
        </div>

        <BookingAction row={row} />
      </div>
    </div>
  );
}

function BookingAction({ row }) {
  const rate = !row.hasReview && row.status === "completed";
  return (
    <Button href={`/${rate ? "review" : "booking"}/${row.id}`}
      variant={rate ? "primary" : "secondary"} className="w-28 px-3 py-1 text-xs sm:min-h-9">
      {rate ? "Rate Session" : "View"}
    </Button>
  );
}
