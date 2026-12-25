import { collectionQuery } from "@/lib/schemas/collection";
import { Suspense } from "react";
import { WalletView } from "@/components/features/dashboard";
import { getWallet, getTransactions } from "@/lib/dal/wallet";

export const metadata = { title: "Wallet" };

async function WalletContent({ searchParams }) {
  const query = collectionQuery(await searchParams, ["credit_issued", "credit_redeemed"], "type");
  const [wallet, ledger] = await Promise.all([getWallet(), getTransactions(query)]);
  return <WalletView wallet={{ ...wallet, ...ledger }} type={query.type} />;
}

function WalletSkeleton() {
  return (
    <div className="space-y-4 animate-pulse">
      <div className="h-24 rounded-xl bg-surface-panel" />
      <div className="h-64 rounded-xl bg-surface-panel" />
    </div>
  );
}

export default function WalletPage({ searchParams }) {
  return (
    <Suspense fallback={<WalletSkeleton />}>
      <WalletContent searchParams={searchParams} />
    </Suspense>
  );
}
