import { PrismaPg } from '@prisma/adapter-pg';

// Prisma can fan out relation reads inside a single findMany. A transaction
// owns one pg client, so sequence its public adapter calls in submission order.
export function serialTransaction(tx) {
  let tail = Promise.resolve();
  let closing = false;

  function schedule(method, final = false) {
    return (...args) => {
      if (closing) return Promise.reject(new Error('Transaction is closing'));
      closing = final;
      const result = tail.then(() => tx[method](...args));
      // Return the original rejection to Prisma, but allow rollback and
      // savepoint recovery to run after an unsuccessful statement.
      tail = result.then(() => undefined, () => undefined);
      return result;
    };
  }

  return {
    provider: tx.provider,
    adapterName: tx.adapterName,
    options: tx.options,
    queryRaw: schedule('queryRaw'),
    executeRaw: schedule('executeRaw'),
    createSavepoint: schedule('createSavepoint'),
    rollbackToSavepoint: schedule('rollbackToSavepoint'),
    releaseSavepoint: schedule('releaseSavepoint'),
    commit: schedule('commit', true),
    rollback: schedule('rollback', true),
  };
}

export class TransactionPg extends PrismaPg {
  async connect() {
    const adapter = await super.connect();
    const start = adapter.startTransaction.bind(adapter);
    adapter.startTransaction = async (isolationLevel) => serialTransaction(await start(isolationLevel));
    return adapter;
  }
}
