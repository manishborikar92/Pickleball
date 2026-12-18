import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readdir, readFile } from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';

const migrations = new URL('../../prisma/migrations/', import.meta.url);
const couponMigration = '20261217120000_coupon_redemption';

test('coupon migration backfills finalized bookings and preflights incomplete historical identity', async (t) => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname) && /[_-]test$/.test(url.pathname));
  const client = new pg.Client({ connectionString: url.href });
  const scope = `coupon_migration_${randomUUID().replaceAll('-', '')}`;
  await client.connect();
  t.after(async () => { await client.query('ROLLBACK'); await client.query(`DROP SCHEMA IF EXISTS "${scope}" CASCADE`); await client.end(); });
  await client.query(`CREATE SCHEMA "${scope}"`);
  await client.query(`SET search_path TO "${scope}"`);
  const read = (folder) => readFile(new URL(`${folder}/migration.sql`, migrations), 'utf8');
  for (const item of (await readdir(migrations, { withFileTypes: true })).filter((entry) => entry.isDirectory()).map(({ name }) => name).sort()) {
    if (item === couponMigration) break;
    await client.query(await read(item));
  }
  const sql = await read(couponMigration);
  const { rows: [{ id: user }] } = await client.query("INSERT INTO users (name,updated_at) VALUES ('Historical player',now()) RETURNING id");
  const { rows: [{ id: venue }] } = await client.query("INSERT INTO venues (name,slug,address,city,timezone,rollover_time,updated_at) VALUES ('Test','test','Test','Nagpur','UTC','08:00',now()) RETURNING id");
  const { rows: [{ id: coupon }] } = await client.query("INSERT INTO coupons (code,discount_type,discount_value) VALUES ('LEGACY','flat',100) RETURNING id");
  const reserve = async (status, discount) => {
    const { rows: [{ id }] } = await client.query(
      `INSERT INTO bookings (venue_id,user_id,coupon_id,slot_date,session_start_time,session_end_time,session_duration_mins,court_count,slot_unit_count,status,base_amount,discount_amount,total_amount,updated_at)
       VALUES ($1,$2,$3,'2026-12-14','10:00','11:00',60,1,1,$4,500,$5,400,now()) RETURNING id`, [venue, user, coupon, status, discount],
    );
    return id;
  };
  const confirmed = await reserve('confirmed', 100);
  const cancelled = await reserve('cancelled', 100);
  await reserve('cancelled', 100);
  await reserve('pending_payment', 100);
  await reserve('expired', 100);
  await reserve('completed', 0);
  const paidAt = new Date('2026-12-10T10:00:00Z');
  await client.query("INSERT INTO payments (booking_id,gateway,amount,status,applied_at,updated_at) VALUES ($1,'wallet',0,'success',$2,now())", [cancelled, paidAt]);
  await assert.rejects(client.query(sql), /no canonical player phone/);
  await client.query('ROLLBACK');
  await client.query("UPDATE users SET phone = '+919876543210' WHERE id = $1", [user]);
  await client.query(sql);
  const { rows } = await client.query('SELECT coupon_id,booking_id,user_id,phone,used_at FROM coupon_usages');
  assert.deepEqual(rows.map(({ booking_id }) => booking_id).sort(), [confirmed, cancelled].sort());
  assert.ok(rows.every((row) => row.coupon_id === coupon && row.user_id === user && row.phone === '+919876543210'));
  assert.deepEqual(rows.find(({ booking_id }) => booking_id === cancelled).used_at, paidAt);
  await assert.rejects(client.query("INSERT INTO coupon_usages (coupon_id,booking_id,user_id,phone) VALUES ($1,$2,$3,'+919876543210')", [coupon, confirmed, user]), { code: '23505' });
});
