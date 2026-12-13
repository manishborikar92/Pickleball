import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { readFile, readdir } from 'node:fs/promises';
import test from 'node:test';
import pg from 'pg';

const migrations = new URL('../../prisma/migrations/', import.meta.url);
const calendarMigration = '20261213120000_admin_booking_calendar';

test('calendar migration rejects legacy overlaps and preserves adjacent and inactive slots', async (t) => {
  const url = new URL(process.env.DATABASE_URL);
  assert.ok(['127.0.0.1', 'localhost'].includes(url.hostname) && /[_-]test$/.test(url.pathname));
  const client = new pg.Client({ connectionString: url.href });
  const scope = `calendar_migration_${randomUUID().replaceAll('-', '')}`;
  await client.connect();
  t.after(async () => {
    await client.query('ROLLBACK');
    await client.query(`DROP SCHEMA IF EXISTS "${scope}" CASCADE`);
    await client.end();
  });
  await client.query(`CREATE SCHEMA "${scope}"`);
  await client.query(`SET search_path TO "${scope}"`);
  for (const folder of (await readdir(migrations, { withFileTypes: true })).filter((item) => item.isDirectory())
    .map(({ name }) => name).sort()) {
    if (folder === calendarMigration) break;
    await client.query(await readFile(new URL(`${folder}/migration.sql`, migrations), 'utf8'));
  }
  const sql = await readFile(new URL(`${calendarMigration}/migration.sql`, migrations), 'utf8');
  const { rows: [user] } = await client.query("INSERT INTO users (name, updated_at) VALUES ('legacy user', now()) RETURNING id");
  const { rows: [venue] } = await client.query(
    "INSERT INTO venues (name, slug, address, city, timezone, rollover_time, updated_at) VALUES ('Test','test','Test','Nagpur','UTC','08:00',now()) RETURNING id",
  );
  const { rows: [court] } = await client.query(
    "INSERT INTO courts (venue_id,name,environment,updated_at) VALUES ($1,'Test','outdoor',now()) RETURNING id", [venue.id],
  );

  const reserve = async (start, end, status) => {
    const { rows: [booking] } = await client.query(
      `INSERT INTO bookings
         (venue_id,user_id,slot_date,session_start_time,session_end_time,session_duration_mins,court_count,slot_unit_count,status,base_amount,total_amount,updated_at)
       VALUES ($1,$2,'2026-12-14',$3,$4,60,1,1,$5,500,500,now()) RETURNING id`,
      [venue.id, user.id, start, end, status],
    );
    await client.query(
      `INSERT INTO booking_slots (booking_id,court_id,slot_date,slot_start_time,slot_end_time,status,unit_price)
       VALUES ($1,$2,'2026-12-14',$3,$4,$5,500)`, [booking.id, court.id, start, end, status],
    );
    return booking.id;
  };
  const original = await reserve('09:00', '10:00', 'confirmed');
  const overlapping = await reserve('09:30', '10:30', 'pending_payment');
  await assert.rejects(client.query(sql), /Overlapping active booking slots/);
  await client.query('ROLLBACK');
  await client.query("UPDATE booking_slots SET status = 'expired' WHERE booking_id = $1", [overlapping]);
  await client.query("UPDATE bookings SET status = 'expired' WHERE id = $1", [overlapping]);
  await client.query(sql);
  const { rows: [preserved] } = await client.query('SELECT created_by, request_key, total_amount, status FROM bookings WHERE id = $1', [original]);
  assert.deepEqual(preserved, { created_by: null, request_key: null, total_amount: '500.00', status: 'confirmed' });
  await reserve('10:00', '11:00', 'admin_block');
  await assert.rejects(reserve('09:45', '10:15', 'walk_in'), { code: '23P01', constraint: 'booking_slots_no_overlap' });
  await client.query("INSERT INTO payments (booking_id,gateway,amount,status,updated_at) VALUES ($1,'cash',500,'success',now())", [original]);
});
