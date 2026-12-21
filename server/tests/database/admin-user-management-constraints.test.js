import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { scratchTransaction, rejectsConstraint } from '../helpers/scratch-transaction.js';

test('baseline enforces manual credit replay uniqueness and notification source consistency', async (t) => {
  const client = await scratchTransaction(t);
  const { rows: [user] } = await client.query("INSERT INTO users (name,updated_at) VALUES ('Synthetic customer',now()) RETURNING id");
  const { rows: [admin] } = await client.query("INSERT INTO users(name,updated_at) VALUES ('Synthetic administrator',now()) RETURNING id");
  const { rows: [venue] } = await client.query("INSERT INTO venues(name,slug,address,city,timezone,rollover_time,updated_at) VALUES ('Test',$1,'Test','Nagpur','UTC','08:00',now()) RETURNING id", [randomUUID()]);
  const key = randomUUID();
  const sql = "INSERT INTO wallet_transactions(user_id,type,amount,balance_after,issuance_venue_id,issued_by,request_key) VALUES ($1,'credit_issued',1,21,$2,$3,$4) RETURNING id";
  const params = [user.id,venue.id,admin.id,key];
  const {rows:[wallet]} = await client.query(sql,params);
  await rejectsConstraint(client, () => client.query(sql,params), { code: '23505', constraint: 'wallet_manual_request_key' });
  await rejectsConstraint(client, () => client.query("INSERT INTO wallet_transactions(user_id,type,amount,balance_after,request_key) VALUES ($1,'credit_issued',1,21,$2)", [user.id,randomUUID()]), { code: '23514', constraint: 'wallet_manual_metadata' });
  const notification = (walletId) => client.query("INSERT INTO notifications(venue_id,user_id,wallet_transaction_id,type,scheduled_for,updated_at) VALUES($1,$2,$3,'wallet_credit_issued',now(),now())",[venue.id,user.id,walletId]);
  await notification(wallet.id);
  await rejectsConstraint(client, () => notification(wallet.id), { code: '23505', constraint: 'notifications_wallet_transaction_id_key' });
  await rejectsConstraint(client, () => notification(null), { code: '23514', constraint: 'notification_source' });
});
