import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { scratchTransaction, rejectsConstraint } from '../helpers/scratch-transaction.js';

test('baseline prevents both exact-start and overlapping active court reservations', async (t) => {
  const client = await scratchTransaction(t);
  const { rows: [user] } = await client.query("INSERT INTO users (name, updated_at) VALUES ('Synthetic user', now()) RETURNING id");
  const { rows: [venue] } = await client.query("INSERT INTO venues (name, slug, address, city, timezone, rollover_time, updated_at) VALUES ('Test',$1,'Test','Nagpur','UTC','08:00',now()) RETURNING id", [randomUUID()]);
  const { rows: [court] } = await client.query("INSERT INTO courts (venue_id,name,environment,updated_at) VALUES ($1,'Test','outdoor',now()) RETURNING id", [venue.id]);
  const reserve = async (start, end, status) => {
    const { rows: [booking] } = await client.query(
      `INSERT INTO bookings (venue_id,user_id,slot_date,session_start_time,session_end_time,session_duration_mins,court_count,slot_unit_count,status,base_amount,total_amount,updated_at)
       VALUES ($1,$2,'2026-12-14',$3,$4,60,1,1,$5,500,500,now()) RETURNING id`, [venue.id,user.id,start,end,status]);
    await client.query("INSERT INTO booking_slots (booking_id,court_id,slot_date,slot_start_time,slot_end_time,status,unit_price) VALUES ($1,$2,'2026-12-14',$3,$4,$5,500)", [booking.id,court.id,start,end,status]);
    return booking.id;
  };
  const original = await reserve('09:00','10:00','confirmed');
  await rejectsConstraint(client, () => reserve('09:00','10:30','pending_payment'), (error) => ['23505','23P01'].includes(error.code));
  await rejectsConstraint(client, () => reserve('09:30','10:30','pending_payment'), { code: '23P01', constraint: 'booking_slots_no_overlap' });
  await reserve('10:00','11:00','admin_block');
  await reserve('09:30','10:30','expired');
  await client.query("INSERT INTO payments (booking_id,gateway,amount,status,updated_at) VALUES ($1,'cash',500,'success',now())", [original]);
});
