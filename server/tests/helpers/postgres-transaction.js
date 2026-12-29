import assert from 'node:assert/strict';
import pg from 'pg';
import config from '../../src/config/env.js';

export async function testTransaction(t) {
  const connectionString = config.database.url;
  if (!connectionString) throw new Error('DATABASE_URL is required for database tests');
  const client = new pg.Client({ connectionString });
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
