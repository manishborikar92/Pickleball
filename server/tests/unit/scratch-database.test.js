import assert from 'node:assert/strict';
import test from 'node:test';
import pg from 'pg';
import { ScratchClient, scratchDatabaseOptions } from '../../src/lib/scratch-database.js';

test('scratch guard requires the exact database, restricted login, and named isolated schema', () => {
  const originalUrl = process.env.TEST_DATABASE_URL;
  const originalSchema = process.env.TEST_DATABASE_SCHEMA;
  try {
    delete process.env.TEST_DATABASE_URL;
    assert.throws(scratchDatabaseOptions, /TEST_DATABASE_URL/);
    process.env.TEST_DATABASE_SCHEMA = 'cleanup_verify_test';
    process.env.TEST_DATABASE_URL = 'postgresql://postgres@localhost:5432/pickleball_razorpay_dev';
    assert.throws(scratchDatabaseOptions, /restricted development scratch/);
    process.env.TEST_DATABASE_URL = 'postgresql://pickleball_user@localhost:5432/pickleball_razorpay_dev';
    process.env.TEST_DATABASE_SCHEMA = 'public';
    assert.throws(scratchDatabaseOptions, /restricted development scratch/);
    process.env.TEST_DATABASE_SCHEMA = 'cleanup_verify_test';
    assert.equal(scratchDatabaseOptions().options, '-c search_path=cleanup_verify_test');
    process.env.TEST_DATABASE_URL += '?options=-c%20search_path%3Dpublic';
    assert.throws(scratchDatabaseOptions, /restricted development scratch/);
  } finally {
    if (originalUrl === undefined) delete process.env.TEST_DATABASE_URL;
    else process.env.TEST_DATABASE_URL = originalUrl;
    if (originalSchema === undefined) delete process.env.TEST_DATABASE_SCHEMA;
    else process.env.TEST_DATABASE_SCHEMA = originalSchema;
  }
});

test('scratch connection checks column grants and rejects public access before use', async (t) => {
  const originalUrl = process.env.TEST_DATABASE_URL;
  const originalSchema = process.env.TEST_DATABASE_SCHEMA;
  process.env.TEST_DATABASE_URL = 'postgresql://pickleball_user@localhost:5432/pickleball_razorpay_dev';
  process.env.TEST_DATABASE_SCHEMA = 'cleanup_verify_test';
  t.after(() => {
    if (originalUrl === undefined) delete process.env.TEST_DATABASE_URL;
    else process.env.TEST_DATABASE_URL = originalUrl;
    if (originalSchema === undefined) delete process.env.TEST_DATABASE_SCHEMA;
    else process.env.TEST_DATABASE_SCHEMA = originalSchema;
  });

  t.mock.method(pg.Client.prototype, 'connect', async () => {});
  const client = new ScratchClient();
  t.mock.method(client, 'query', async (sql) => {
    assert.match(sql, /has_any_column_privilege\(member\.oid, c\.oid, 'SELECT,INSERT,UPDATE,REFERENCES'\)/);
    return { rows: [{ no_public_access: false }] };
  });
  const end = t.mock.method(client, 'end', async () => {});

  await assert.rejects(client.connect(), /Scratch database isolation could not be verified/);
  assert.equal(end.mock.callCount(), 1);
});
