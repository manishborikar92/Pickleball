import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';

const migrations = new URL('../../prisma/migrations/', import.meta.url);
const lifecycleMigration = '20261212120000_admin_account_lifecycle';

test('lifecycle migration preflights legacy credentials and revokes only legacy admin-associated sessions', async (t) => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname), 'Use a loopback PostgreSQL database');
  const client = new pg.Client({ connectionString: url.href });
  await client.connect();
  const scope = `migration_${randomUUID().replaceAll('-', '')}`;
  t.after(async () => {
    await client.query('ROLLBACK');
    await client.query(`DROP SCHEMA IF EXISTS "${scope}" CASCADE`);
    await client.end();
  });
  await client.query(`CREATE SCHEMA "${scope}"`);
  await client.query(`SET search_path TO "${scope}"`);
  for (const migration of (await readdir(migrations, { withFileTypes: true })).filter((item) => item.isDirectory())
    .map(({ name }) => name).sort()) {
    if (migration === lifecycleMigration) break;
    await client.query(await readFile(new URL(`${migration}/migration.sql`, migrations), 'utf8'));
  }
  const sql = await readFile(new URL(`${lifecycleMigration}/migration.sql`, migrations), 'utf8');
  const { rows: users } = await client.query("INSERT INTO users (name, updated_at) VALUES ('legacy admin', now()), ('role-only admin', now()), ('customer', now()) RETURNING id");
  const [admin, roleOnly, customer] = users.map(({ id }) => id);
  await client.query("INSERT INTO admin_credentials (user_id,email,password_hash,status,updated_at) VALUES ($1,'Mixed@example.com','legacy-hash','active',now()),($2,'mixed@example.com',NULL,'pending_activation',now())", [admin, roleOnly]);
  await assert.rejects(client.query(sql), /normalized admin email collisions/);
  await client.query('ROLLBACK');
  await client.query('DELETE FROM admin_credentials WHERE user_id = $1', [roleOnly]);
  await client.query("UPDATE admin_credentials SET password_reset_token_hash = 'legacy-token' WHERE user_id = $1", [admin]);
  await assert.rejects(client.query(sql), /legacy admin lifecycle tokens/);
  await client.query('ROLLBACK');
  await client.query('UPDATE admin_credentials SET password_reset_token_hash = NULL WHERE user_id = $1', [admin]);
  const { rows: [venue] } = await client.query("INSERT INTO venues (name, slug, address, city, timezone, rollover_time, updated_at) VALUES ('Venue','legacy','Address','City','UTC','08:00',now()) RETURNING id");
  const { rows: [role] } = await client.query("INSERT INTO roles (name) VALUES ('manager') RETURNING id");
  await client.query('INSERT INTO venue_user_roles (user_id, venue_id, role_id) VALUES ($1,$2,$3)', [roleOnly, venue.id, role.id]);
  for (const userId of [admin, roleOnly, customer]) {
    const { rows: [session] } = await client.query("INSERT INTO auth_sessions (user_id,expires_at,updated_at) VALUES ($1,now()+interval '1 day',now()) RETURNING id", [userId]);
    await client.query("INSERT INTO refresh_tokens (session_id,user_id,token_hash,expires_at) VALUES ($1,$2,$3,now()+interval '1 day')", [session.id, userId, randomUUID()]);
  }
  await client.query(sql);
  const { rows: [credential] } = await client.query('SELECT email, password_hash FROM admin_credentials');
  assert.deepEqual(credential, { email: 'mixed@example.com', password_hash: 'legacy-hash' });
  const { rows: sessions } = await client.query('SELECT s.user_id, s.status, s.auth_method, t.revoked_at FROM auth_sessions s JOIN refresh_tokens t ON s.id=t.session_id');
  assert.equal(sessions.length, 3);
  for (const item of sessions) {
    assert.equal(item.auth_method, 'customer_otp');
    assert.equal(item.status, item.user_id === customer ? 'active' : 'revoked');
    assert.equal(Boolean(item.revoked_at), item.user_id !== customer);
  }
});
