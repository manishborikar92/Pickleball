import assert from 'node:assert/strict';
import test from 'node:test';
import { getPrisma, disconnectPrisma } from '../../src/lib/prisma.js';

test('concurrent statements share one snapshot, roll back together and release the client', async t => {
  const db = getPrisma();
  t.after(disconnectPrisma);
  const failure = new Error('rollback probe');
  let backend;
  await assert.rejects(db.$transaction(async tx => {
    await tx.$executeRaw`CREATE TEMP TABLE dashboard_probe (id int)`;
    await tx.$executeRaw`INSERT INTO dashboard_probe VALUES (1)`;
    const rows = await Promise.all(Array.from({ length: 5 }, () =>
      tx.$queryRaw`SELECT pg_backend_pid() AS pid, current_setting('transaction_isolation') AS isolation,
        id FROM dashboard_probe`));
    backend = rows[0][0].pid;
    assert.ok(rows.every(([row]) => row.pid === backend));
    assert.ok(rows.every(([row]) => row.id === 1 && row.isolation === 'repeatable read'));
    throw failure;
  }, { isolationLevel: 'RepeatableRead' }), error => error === failure);
  const [result] = await db.$queryRaw`SELECT pg_backend_pid() AS pid, to_regclass('pg_temp.dashboard_probe') IS NULL AS clean`;
  assert.equal(result.pid, backend);
  assert.ok(result.clean);
});
