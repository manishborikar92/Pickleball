import "server-only";
import { readAccount } from "./account";

export async function getWallet() {
  const { data } = await readAccount("wallet");
  if (!Number.isFinite(data?.balance)) throw new Error("Invalid wallet balance");
  return data;
}

export async function getTransactions(query) {
  const { data, meta } = await readAccount(`wallet/transactions?${new URLSearchParams(query)}`);
  return {
    transactions: data.map(row => ({
      id: row.id, type: row.type, reason: row.reason, amount: row.amount,
      balanceAfter: row.balance_after, createdAt: row.created_at,
    })),
    pagination: meta.pagination,
  };
}
