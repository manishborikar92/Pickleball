import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';

const migrations = new URL('../../prisma/migrations/', import.meta.url);
const managementMigration = '20261218120000_admin_user_management';

test('management migration preserves existing credentials and wallet history and enforces credit request uniqueness', async (t) => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(url.isLoopback || ['127.0.0.1', 'localhost'].includes(url.hostname));
  assert.match(url.pathname, /[_-]test$/);
  const client = new pg.Client({ connectionString: url.href });
  const schema = `management_migration_${randomUUID().replaceAll('-', '')}`;
  await client.connect();
  t.after(async () => { await client.query('ROLLBACK'); await client.query(`DROP SCHEMA IF EXISTS "${schema}" CASCADE`); await client.end(); });
  await client.query(`CREATE SCHEMA "${schema}"`);
  await client.query(`SET search_path TO "${schema}"`);
  const read = (directory) => readFile(new URL(`${directory}/migration.sql`, migrations), 'utf8');
  for (const item of (await readdir(migrations, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map(({ name }) => name).sort()) {
    if (item === managementMigration) break;
    await client.query(await read(item));
  }
  const { rows: [user] } = await client.query("INSERT INTO users (name,phone,wallet_credits,updated_at) VALUES ('Legacy customer','+919123456789',20,now()) RETURNING id");
  const { rows: [admin] } = await client.query("INSERT INTO users(name,updated_at) VALUES ('Legacy administrator',now()) RETURNING id");
  await client.query("INSERT INTO admin_credentials(user_id,email,status,password_hash,updated_at) VALUES ($1,'legacy@example.com','active','existing-hash',now())", [admin.id]);
  const { rows: [wallet] } = await client.query("INSERT INTO wallet_transactions(user_id,type,amount,balance_after,reason) VALUES ($1,'credit_issued',20,20,'Legacy credit') RETURNING id", [user.id]);
  await client.query(await read(managementMigration));
  const { rows: [preserved] } = await client.query('SELECT amount,balance_after,issuance_venue_id,issued_by,request_key FROM wallet_transactions WHERE id=$1', [wallet.id]);
  assert.deepEqual(preserved, { amount: '20.00', balance_after: '20.00', issuance_venue_id: null, issued_by: null, request_key: null });
  const { rows: [credential] } = await client.query('SELECT status,password_hash FROM admin_credentials WHERE user_id=$1', [admin.id]);
  assert.deepEqual(credential, { status: 'active', password_hash: 'existing-hash' });
  const { rows: [venue] } = await client.query("INSERT INTO venues(name,slug,address,city,timezone,rollover_time,updated_at) VALUES ('Test','test','Test','Nagpur','UTC','08:00',now()) RETURNING id");
  const key = randomUUID();
  const sql = "INSERT INTO wallet_transactions(user_id,type,amount,balance_after,issuance_venue_id,issued_by,request_key) VALUES ($1,'credit_issued',1,21,$2,$3,$4)";
  const params = [user.id, venue.id, admin.id, key];
  await client.query(sql, params);
  await assert.rejects(client.query(sql, params), { code: '23505' });
  await assert.rejects(client.query("INSERT INTO wallet_transactions(user_id,type,amount,balance_after,request_key) VALUES ($1,'credit_issued',1,21,$2)", [user.id, randomUUID()]), { code: '23514' });
});
