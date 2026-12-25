"use client";

import { Metric } from "@/components/shared/Metric";
import { SectionHeader } from "@/components/shared";
import { DataTable, Currency, TransactionType, TransactionDate } from "@/components/shared/Table";
import { formatCurrency } from "@/lib/bookingEngine";
import { CollectionNav } from "@/components/shared/CollectionNav";

const TRANSACTION_COLUMNS = [
  {
    key: "reason",
    label: "Description",
    sortable: true,
    searchable: true,
    render: (val, row) => (
      <div>
        <p className="font-bold text-foreground">{val}</p>
        <div className="mt-1 text-xs text-muted md:hidden flex items-center gap-1.5">
          <TransactionType value={row.type} />
          <span className="text-muted/40">&bull;</span>
          <TransactionDate value={row.createdAt} />
        </div>
      </div>
    ),
  },
  {
    key: "type",
    label: "Type",
    className: "hidden md:table-cell text-muted",
    render: (val) => <TransactionType value={val} />,
  },
  {
    key: "createdAt",
    label: "Date",
    className: "hidden md:table-cell text-muted",
    render: (val) => <TransactionDate value={val} />,
  },
  {
    key: "amount",
    label: "Amount",
    sortable: true,
    render: (val, row) => (
      <span className="font-black text-accent">{row.type === "credit_issued" ? "+" : "−"}{formatCurrency(Math.abs(val))}</span>
    ),
  },
  {
    key: "balanceAfter",
    label: "Balance After",
    className: "text-right md:pr-4",
    render: (val) => <Currency value={val} />,
  },
];

export function WalletView({ wallet, type }) {
  return (
    <div className="space-y-8 sm:space-y-10 flex flex-col">
      <div className="shrink-0">
        <SectionHeader align="left" title="Wallet & Credits">
          Track credits added to your account and used for bookings.
        </SectionHeader>
      </div>

      <div className="shrink-0">
        <Metric label="Available Balance" value={formatCurrency(wallet.balance)} />
      </div>

      <CollectionNav path="/dashboard/wallet" pagination={wallet.pagination} filter="type" value={type}
        options={{ credit_issued: "Credits", credit_redeemed: "Debits" }} />
      <DataTable
        data={wallet.transactions}
        enableSearch={false} enableSorting={false} enableFiltering={false} enablePagination={false}
        columns={TRANSACTION_COLUMNS}
        emptyTitle="No transactions found"
        emptyDescription={type ? "Choose All to see other transactions." : "Your wallet activity will appear here."}
        mobileCardRenderer={MobileTransactionCard}
        className="md:flex-1 md:min-h-0"
      />
    </div>
  );
}

function MobileTransactionCard(row) {
  return (
    <div className="flex flex-col gap-3 p-5 hover:bg-surface-high/10 transition-colors">
      <div>
        <p className="font-bold text-foreground">{row.reason}</p>
        <div className="mt-0.5 text-xs text-muted flex items-center gap-1.5">
          <TransactionType value={row.type} />
          <span className="text-muted/40">&bull;</span>
          <TransactionDate value={row.createdAt} />
        </div>
      </div>
      <div className="flex items-center justify-between border-t border-line/40 pt-2.5">
        <span className="text-xs text-muted">
          Balance {formatCurrency(row.balanceAfter)}
        </span>
        <strong className="text-sm font-black text-accent">
          {row.type === "credit_issued" ? "+" : "−"}{formatCurrency(Math.abs(row.amount))}
        </strong>
      </div>
    </div>
  );
}
