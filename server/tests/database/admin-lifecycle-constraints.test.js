import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { scratchTransaction, rejectsConstraint } from '../helpers/scratch-transaction.js';

test('baseline enforces normalized admin identity, token expiry and one open token per purpose', async (t) => {
  const client = await scratchTransaction(t);
  const { rows: [{ id: user }] } = await client.query("INSERT INTO users (name,updated_at) VALUES ('Synthetic',now()) RETURNING id");
  const credential = (email) => client.query("INSERT INTO admin_credentials(user_id,email,status,updated_at) VALUES($1,$2,'active',now()) RETURNING id", [user, email]);
  await rejectsConstraint(client, () => credential('Mixed@example.com'), { code: '23514', constraint: 'admin_credentials_normalized_email' });
  const { rows: [{ id }] } = await credential(`${randomUUID()}@example.com`);
  const token = (digest, expires) => client.query("INSERT INTO admin_lifecycle_tokens(credential_id,purpose,digest,expires_at) VALUES($1,'password_reset',$2,now()+$3::interval)", [id,digest,expires]);
  await rejectsConstraint(client, () => token('invalid', '30 minutes'), { code: '23514' });
  await rejectsConstraint(client, () => token('a'.repeat(64), '2 hours'), { code: '23514' });
  await token('b'.repeat(64), '30 minutes');
  await rejectsConstraint(client, () => token('c'.repeat(64), '30 minutes'), { code: '23505', constraint: 'admin_lifecycle_tokens_one_open_idx' });
  await client.query("UPDATE admin_lifecycle_tokens SET revoked_at=now() WHERE credential_id=$1", [id]);
  await token('c'.repeat(64), '30 minutes');
  const { rows: [{ id: session }] } = await client.query("INSERT INTO auth_sessions(user_id,auth_method,expires_at,updated_at) VALUES($1,'admin_password',now()+interval '1 day',now()) RETURNING id", [user]);
  const insertRefresh = (hash) => client.query("INSERT INTO refresh_tokens(session_id,user_id,token_hash,expires_at) VALUES($1,$2,$3,now()+interval '1 day')", [session,user,hash]);
  await insertRefresh(randomUUID());
  await rejectsConstraint(client, () => insertRefresh(randomUUID()), { code: '23505', constraint: 'active_refresh_tokens_session_idx' });
  await client.query('UPDATE refresh_tokens SET revoked_at=now() WHERE session_id=$1', [session]);
  await insertRefresh(randomUUID());
  const {rows:[row]} = await client.query('SELECT auth_method FROM auth_sessions WHERE id=$1',[session]);
  assert.equal(row.auth_method,'admin_password');
});
