"use client";

import { useEffect, useMemo, useState, useTransition } from "react";
import { Check, Copy } from "lucide-react";

import { Button } from "@/components/shared";
import { DataTable, StatusBadge } from "@/components/shared/Table";
import { readIssuedRewards } from "@/lib/actions/rewardsAdmin";

import { expireRewardInstanceAction, redeemVoucherAction } from "@/lib/actions/rewardsAdmin";
import { formatRewardDateShort } from "@/lib/rewardDates";


/* ── 3. Instances panel (manage_bookings) ───────── */

const INSTANCE_COLUMNS = [
  {
    key: "userName",
    label: "Player",
    sortable: true,
    searchable: true,
    render: (val, row) => (
      <div className="min-w-0">
        <p className="truncate font-bold text-foreground">{val || "Customer"}</p>
        <p className="truncate text-xs text-muted">{row.userPhone}</p>
      </div>
    ),
  },
  {
    key: "prizeLabel", sortable: false,
    label: "Prize",
    searchable: true,
    render: (val, row) => (
      <div className="min-w-0">
        <p className="truncate text-sm font-medium text-foreground">{val}</p>
        {row.voucherCode && (
          <p className="truncate font-mono text-xs text-accent">{row.voucherCode}</p>
        )}
      </div>
    ),
  },
  {
    key: "state", sortable: false,
    label: "Status",
    filterable: true,
    filterOptions: ["pending", "revealed", "redeemed", "expired"],
    render: (val) => <StatusBadge value={val} />,
  },
  {
    key: "expiresAt",
    label: "Expires",
    sortable: true,
    render: (val) => <span className="text-xs text-muted">{formatRewardDateShort(val)}</span>,
  },
  {
    key: "actions", sortable: false,
    label: "",
    className: "text-right md:pr-4",
    render: (_, row) => <InstanceActions row={row} />,
  },
];

export function InstancesPanel({ instances: initial, pagination: initialPage, status }) {
  const [query, setQuery] = useState({
    page: initialPage.page, limit: initialPage.limit, state: status || "",
    search: "", sort: "expiresAt", direction: "desc",
  });
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const isInitial = query.page === initialPage.page && query.limit === initialPage.limit &&
    query.state === (status || "") && !query.search && query.sort === "expiresAt" && query.direction === "desc";
  const change = patch => {
    setError("");
    setQuery(current => ({ ...current, page: 1, ...patch }));
  };
  useEffect(() => {
    if (isInitial) return;
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const data = await readIssuedRewards(query);
        if (current) setResult({ ...data, query, initial });
      } catch {
        if (current) setError("Could not load issued rewards. Please retry.");
      }
    }, query.search ? 250 : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [query, initial, isInitial]);
  const fresh = result?.query === query && result.initial === initial;
  const instances = isInitial ? initial : fresh ? result.instances : null;
  const pagination = isInitial ? initialPage : fresh ? result.pagination : null;
  const rows = useMemo(
    () => (instances || []).map((instance) => ({
      id: instance.id,
      userName: instance.user?.name || "",
      userPhone: instance.user?.phone || "",
      prizeLabel: instance.outcome?.label || "—",
      voucherCode: instance.voucher?.code || "",
      // Redemption folds into the status column: it is the state staff care about.
      state: instance.voucher?.redeemed ? "redeemed" : instance.status,
      status: instance.status,
      redeemed: Boolean(instance.voucher?.redeemed),
      validUntil: instance.voucher?.validUntil || "",
      expiresAt: instance.expiresAt,
    })),
    [instances],
  );

  return (
    <div className="flex flex-col">
      <h3 id="issued" className="mb-3 text-lg font-black tracking-tight sm:text-xl">Issued Rewards</h3>
      <DataTable
        data={rows} rawCount={pagination?.total ?? 0} page={query.page} pageSize={query.limit}
        searchPlaceholder="Search by player or prize…" searchQuery={query.search}
        setSearchQuery={search => change({ search })} filters={query.state ? { state: query.state } : {}}
        setFilter={(_, state) => change({ state })} resetFilters={() => change({ state: "", search: "" })}
        sortBy={query.sort} sortOrder={query.direction}
        toggleSort={sort => change({ sort, direction: query.sort === sort && query.direction === "desc" ? "asc" : "desc" })}
        setPage={page => change({ page })} setPageSize={limit => change({ limit })}
        error={error} onRetry={() => change({ page: query.page })}
        emptyTitle={!pagination ? "Loading issued rewards…" : "No matching rewards"}
        columns={INSTANCE_COLUMNS}
        emptyDescription="Instances appear here as soon as bookings are confirmed with an active mechanism."
        mobileCardRenderer={MobileInstanceCard}
      />
    </div>
  );
}

function InstanceActions({ row }) {
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  function run(action) {
    setError("");
    startTransition(async () => {
      const result = await action();
      if (!result.ok) {
        setError(result.error.message);
      }
    });
  }

  const canRedeem = row.status === "revealed" && row.voucherCode && !row.redeemed
    && !(row.validUntil && new Date(row.validUntil) <= new Date());
  const canExpire = row.status === "pending";

  return (
    <div className="flex flex-col items-end gap-1">
      <div className="flex items-center justify-end gap-2">
        {canRedeem && (
          <Button
            type="button"
            variant="secondary"
            disabled={isPending}
            onClick={() => run(() => redeemVoucherAction(row.id))}
            className="min-h-0 px-3 py-1.5 text-xs"
          >
            {isPending ? "…" : "Redeem"}
          </Button>
        )}
        {canExpire && (
          <Button
            type="button"
            variant="ghost"
            disabled={isPending}
            onClick={() => run(() => expireRewardInstanceAction(row.id))}
            className="min-h-0 px-3 py-1.5 text-xs"
          >
            {isPending ? "…" : "Expire"}
          </Button>
        )}
      </div>
      {error && <p className="text-right text-[10px] font-semibold text-danger" role="alert">{error}</p>}
    </div>
  );
}

function MobileInstanceCard(row) {
  return (
    <div className="flex flex-col gap-2 p-5 hover:bg-surface-high/10 transition-colors">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="truncate font-bold text-foreground">{row.userName || "Customer"}</p>
          <p className="truncate text-xs text-muted">{row.userPhone}</p>
        </div>
        <StatusBadge value={row.state} />
      </div>
      <p className="text-sm font-medium text-foreground">{row.prizeLabel}</p>
      <div className="flex items-center justify-between text-xs text-muted">
        {row.voucherCode ? <VoucherCodeChip code={row.voucherCode} /> : <span />}
        <span>Expires {formatRewardDateShort(row.expiresAt)}</span>
      </div>
      <InstanceActions row={row} />
    </div>
  );
}

function VoucherCodeChip({ code }) {
  const [copied, setCopied] = useState(false);
  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard unavailable — code stays visible for manual copy.
    }
  }
  return (
    <button
      type="button"
      onClick={copy}
      aria-label={`Copy voucher code ${code}`}
      className="inline-flex items-center gap-1 font-mono text-xs font-bold text-accent"
    >
      {code}
      {copied ? <Check className="h-3 w-3" aria-hidden="true" /> : <Copy className="h-3 w-3" aria-hidden="true" />}
    </button>
  );
}
