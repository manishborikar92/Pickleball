import assert from 'node:assert/strict';
import { ScratchClient } from '../../src/lib/scratch-database.js';

export async function scratchTransaction(t) {
  const client = new ScratchClient();
  await client.connect();
  t.after(async () => { await client.query('ROLLBACK'); await client.end(); });
  await client.query('BEGIN');
  return client;
}

export async function rejectsConstraint(client, action, expected) {
  await client.query('SAVEPOINT constraint_probe');
  try {
    await assert.rejects(action(), expected);
  } finally {
    await client.query('ROLLBACK TO SAVEPOINT constraint_probe');
    await client.query('RELEASE SAVEPOINT constraint_probe');
  }
}
