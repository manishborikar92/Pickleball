import { randomUUID } from 'node:crypto';
import test from 'node:test';
import { scratchTransaction, rejectsConstraint } from '../helpers/scratch-transaction.js';

test('baseline prevents duplicate coupon redemption and invalid terminal rejection state', async (t) => {
  const client = await scratchTransaction(t);
  const { rows: [{ id: user }] } = await client.query("INSERT INTO users (name,updated_at) VALUES ('Synthetic player',now()) RETURNING id");
  const { rows: [{ id: venue }] } = await client.query("INSERT INTO venues (name,slug,address,city,timezone,rollover_time,updated_at) VALUES ('Test',$1,'Test','Nagpur','UTC','08:00',now()) RETURNING id", [randomUUID()]);
  const { rows: [{ id: coupon }] } = await client.query("INSERT INTO coupons (code,discount_type,discount_value) VALUES ($1,'flat',100) RETURNING id", [randomUUID().slice(0,12)]);
  const { rows: [{ id: booking }] } = await client.query("INSERT INTO bookings (venue_id,user_id,coupon_id,slot_date,session_start_time,session_end_time,session_duration_mins,court_count,slot_unit_count,status,base_amount,discount_amount,total_amount,updated_at) VALUES ($1,$2,$3,'2026-12-14','10:00','11:00',60,1,1,'confirmed',500,100,400,now()) RETURNING id", [venue,user,coupon]);
  const redeem = () => client.query("INSERT INTO coupon_usages (coupon_id,booking_id,user_id,phone) VALUES ($1,$2,$3,'+919876543210')", [coupon,booking,user]);
  await redeem();
  await rejectsConstraint(client, redeem, { code: '23505', constraint: 'coupon_usages_booking_id_key' });
  await rejectsConstraint(client, () => client.query("UPDATE bookings SET coupon_rejection_code='COUPON_INVALID' WHERE id=$1",[booking]), { code: '23514', constraint: 'bookings_coupon_rejection_code_check' });
});
