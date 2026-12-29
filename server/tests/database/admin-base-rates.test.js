import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { createAdminOperationsFixture, dateOffset } from '../helpers/admin-operations-fixture.js';
import { rejectsConstraint, scratchTransaction } from '../helpers/scratch-transaction.js';
import { createAdminPricingRepository } from '../../src/modules/venues/admin-pricing.repository.js';
import { createAdminPricingService } from '../../src/modules/venues/admin-pricing.service.js';

const auth = (call, actor) => call.auth(actor.token, { type: 'bearer' });
const api = '/api/v1';

test('rate reads, writes and previews require venue pricing permission and strict inputs', async (t) => {
  const fixture = await createAdminOperationsFixture();
  const other = await createAdminOperationsFixture({ app: fixture.app });
  t.after(async () => { await other.cleanUp(); await fixture.cleanUp(); });
  const { prisma, venue } = fixture;
  const manager = await fixture.person('manager');
  const staff = await fixture.person('staff');
  const customer = await fixture.person(null, 'customer_otp');
  const coworker = await other.person('manager');
  const linkedOtp = await fixture.person('manager', 'customer_otp');
  const court = await fixture.court('Pricing court');
  const foreign = await other.court('Other court');
  const retired = await fixture.court('Retired');
  await prisma.court.update({ where: { id: retired.id }, data: { deletedAt: new Date() } });
  const http = request(fixture.app);
  const base = `${api}/admin/venues/${venue.id}`;
  const list = () => http.get(base + '/base-rates');
  const put = (id) => http.put(base + '/base-rates/' + id);
  const preview = () => http.get(base + '/pricing-preview');
  const query = { court_id: court.id, slot_date: '2024-02-29', slot_start_time: '23:59' };
  const data = { amount: 630.25, expected_updated_at: null };
  for (const call of [list, () => put(court.id).send(data), () => preview().query(query)]) {
    await call().expect(401);
    for (const actor of [staff, customer, coworker, linkedOtp]) await auth(call(), actor).expect(403);
  }
  const rates = (await auth(list(), manager).expect('Cache-Control', 'no-store').expect(200)).body.data;
  assert.equal(rates.length, 1);
  assert.equal(rates[0].amount, 500);
  assert.equal(rates[0].rate_status, 'valid');
  for (const id of [foreign.id, retired.id, randomUUID()]) {
    await auth(put(id), manager).send(data).expect(404);
    await auth(preview(), manager).query({ ...query, court_id: id }).expect(404);
  }
  for (const amount of [undefined, null, 0, -1, '500', '', true, {}, 1.234, 100000000]) {
    await auth(put(court.id), manager).send({ amount, expected_updated_at: rates[0].updated_at }).expect(400);
  }
  for (const invalid of [{ amount: 500 }, { ...data, expected_updated_at: '2026-01-01' }, { ...data, venue_id: venue.id }]) {
    await auth(put(court.id), manager).send(invalid).expect(400);
  }
  for (const invalid of [{ slot_date: '2025-02-29' }, { slot_start_time: '24:00' }, { court_id: 'bad' }, { coupon_code: 'FREE' }]) {
    await auth(preview(), manager).query({ ...query, ...invalid }).expect(400);
  }
  await auth(put(court.id), manager).send(data).expect(409);
  const result = (await auth(preview(), manager).query(query).expect('Cache-Control', 'no-store').expect(200)).body.data;
  assert.deepEqual(result, { ...query, timezone: venue.timezone, base_rate: 500, adjustments: [], unit_price: 500, tax: 0, total: 500 });
  assert.equal(await prisma.adminAuditEvent.count({ where: { venueId: venue.id } }), 0);
});

test('concurrent rate writes and repairs have one winner, with a single atomic audit entry each', async (t) => {
  const fixture = await createAdminOperationsFixture();
  t.after(() => fixture.cleanUp());
  const { prisma, venue } = fixture;
  const manager = await fixture.person('manager');
  const court = await fixture.court('Concurrent rate');
  const base = `${api}/admin/venues/${venue.id}/base-rates`;
  const http = request(fixture.app);
  const read = async () => (await auth(http.get(base), manager).expect(200)).body.data[0];
  const write = (amount, revision) => auth(http.put(base + '/' + court.id), manager).send({ amount, expected_updated_at: revision });
  const initial = await read();
  const edits = await Promise.all([write(0.01, initial.updated_at), write(99999999.99, initial.updated_at)]);
  assert.deepEqual(edits.map(({ status }) => status).sort(), [200, 409]);
  assert.equal(edits.find(({ status }) => status === 409).body.data.code, 'STALE_ADMIN_EDIT');
  const changed = await read();
  assert.ok(Date.parse(changed.updated_at) > Date.parse(initial.updated_at));
  assert.equal(changed.amount, edits.find(({ status }) => status === 200).body.data.amount);
  const rate = await prisma.basePrice.findUniqueOrThrow({ where: { courtId: court.id } });
  const audit = await prisma.adminAuditEvent.findFirstOrThrow({ where: { venueId: venue.id, action: 'base_price:update' } });
  assert.equal(audit.actorId, manager.user.id);
  assert.equal(audit.subjectUserId, manager.user.id);
  assert.equal(audit.resourceId, rate.id);
  assert.ok(audit.requestId);
  assert.deepEqual(audit.metadata, { court_id: court.id, previous_amount: 500, amount: changed.amount });

  const repo = createAdminPricingRepository({ prisma });
  const service = createAdminPricingService({ repository: {
    ...repo, withVenue: (id, work) => repo.withVenue(id, (tx) => work({
      court: tx.court, basePrice: tx.basePrice, authSession: tx.authSession, venueUserRole: tx.venueUserRole,
      adminAuditEvent: { create: async () => { throw new Error('Audit failed'); } },
    })),
  } });
  await assert.rejects(service.saveRate({
    venueId: venue.id, courtId: court.id, input: { amount: 777, expected_updated_at: changed.updated_at },
    principal: { subject: manager.user.id, authMethod: 'admin_password', sessionId: manager.sessionId },
  }), /Audit failed/);
  assert.deepEqual(await read(), changed);

  await prisma.basePrice.delete({ where: { courtId: court.id } });
  assert.deepEqual(await read(), { ...changed, rate_status: 'missing', amount: null, updated_at: null });
  await write(400, changed.updated_at).expect(409);
  const repairs = await Promise.all([write(600, null), write(650, null)]);
  assert.deepEqual(repairs.map(({ status }) => status).sort(), [201, 409]);
  assert.equal(await prisma.basePrice.count({ where: { courtId: court.id } }), 1);
  assert.equal(await prisma.adminAuditEvent.count({ where: { venueId: venue.id } }), 2);
  const created = await prisma.adminAuditEvent.findFirstOrThrow({ where: { venueId: venue.id, action: 'base_price:create' } });
  assert.equal(created.metadata.previous_amount, null);
  assert.equal(created.metadata.amount, (await read()).amount);
});

test('a missing rate blocks venue availability, reservations and court activation until repaired', async (t) => {
  const fixture = await createAdminOperationsFixture();
  t.after(() => fixture.cleanUp());
  const { prisma, venue, today } = fixture;
  const manager = await fixture.person('manager');
  const admin = await fixture.person('super_admin');
  const staff = await fixture.person('staff');
  const customer = await fixture.person(null, 'customer_otp');
  const valid = await fixture.court('Valid');
  const missing = await fixture.court('Missing');
  await prisma.basePrice.delete({ where: { courtId: missing.id } });
  const http = request(fixture.app);
  const base = `${api}/admin/venues/${venue.id}`;
  const date = dateOffset(today, 1);
  const selection = { court_ids: [valid.id], slot_date: date, slot_start_times: ['15:00'] };
  const online = { ...selection, venue_id: venue.id };
  const availability = () => http.get(`${api}/venues/${venue.id}/availability`).query({ date });
  const invalid = (call) => call.expect(409).expect(({ body }) => assert.equal(body.data.code, 'INVALID_PRICE_CONFIGURATION'));
  await invalid(availability());
  await invalid(http.post(api + '/bookings/price-preview').send(online));
  await invalid(auth(http.post(api + '/bookings/hold'), customer).set('Idempotency-Key', randomUUID()).send(online));
  await invalid(auth(http.post(base + '/bookings/walk-in/price-preview'), staff).send({ ...selection, slot_date: today }));
  await invalid(auth(http.get(base + '/pricing-preview'), manager).query({ court_id: missing.id, slot_date: date, slot_start_time: '15:00' }));
  const patch = (status, expected_updated_at) => auth(http.patch(base + '/courts/' + missing.id), admin).send({ status, expected_updated_at });
  const offline = (await patch('offline', missing.updatedAt.toISOString()).expect(200)).body.data;
  await availability().expect(200);
  await invalid(patch('active', offline.updated_at));
  await auth(http.put(base + '/base-rates/' + missing.id), manager).send({ amount: 550, expected_updated_at: null }).expect(201);
  await patch('active', offline.updated_at).expect(200);
  await availability().expect(200);
});

test('new quotes and walk-ins use the edited rate while a hold retains its original amounts', async (t) => {
  const fixture = await createAdminOperationsFixture();
  t.after(() => fixture.cleanUp());
  const { prisma, venue, today } = fixture;
  const manager = await fixture.person('manager');
  const staff = await fixture.person('staff');
  const customer = await fixture.person(null, 'customer_otp');
  const court = await fixture.court('Quote comparison');
  const http = request(fixture.app);
  const base = `${api}/admin/venues/${venue.id}`;
  const selection = { court_ids: [court.id], slot_date: today, slot_start_times: ['15:00'] };
  const online = { ...selection, venue_id: venue.id };
  const hold = (await auth(http.post(api + '/bookings/hold'), customer).set('Idempotency-Key', randomUUID())
    .send({ ...online, slot_start_times: ['14:00'] }).expect(201)).body.data;
  const rate = (await auth(http.get(base + '/base-rates'), manager).expect(200)).body.data[0];
  await auth(http.put(base + '/base-rates/' + court.id), manager).send({ amount: 600, expected_updated_at: rate.updated_at }).expect(200);
  const rules = [];
  for (const [name, priority, adjustment_type, value] of [['Flat', 10, 'flat', 50], ['Timed discount', 5, 'percentage', -10]]) {
    const response = await auth(http.post(base + '/pricing-rules'), manager).send({
      name, priority, rule: { type: value < 0 ? 'flash_sale' : 'court_modifier', start_time: '15:00', end_time: '17:00', adjustment_type, value },
    }).expect(201);
    rules.push(response.body.data);
  }
  const preview = (await auth(http.get(base + '/pricing-preview'), manager).query({
    court_id: court.id, slot_date: today, slot_start_time: '15:00',
  }).expect(200)).body.data;
  assert.equal(preview.unit_price, 585);
  assert.deepEqual(preview.adjustments.map(({ name }) => name), ['Flat', 'Timed discount']);
  assert.equal(preview.adjustments[1].start_time, '15:00');
  assert.equal(preview.adjustments[1].end_time, '17:00');
  const customerQuote = (await http.post(api + '/bookings/price-preview').send(online).expect(200)).body.data.price_breakdown;
  const cashQuote = (await auth(http.post(base + '/bookings/walk-in/price-preview'), staff).send(selection).expect(200)).body.data.price_breakdown;
  assert.deepEqual(cashQuote, customerQuote);
  assert.equal(preview.total, cashQuote.total);
  const cash = (await auth(http.post(base + '/bookings/walk-in'), staff).set('Idempotency-Key', randomUUID()).send({
    ...selection, amount_paid: preview.total, player_name: 'Cash Player', player_phone: fixture.newPhone().slice(3), payment_method: 'cash',
  }).expect(201)).body.data;
  const later = { ...online, slot_date: dateOffset(today, 1) };
  const quote = async () => (await http.post(api + '/bookings/price-preview')
    .send({ ...later, slot_start_times: ['16:00'] }).expect(200)).body.data.price_breakdown;
  assert.equal((await quote()).total, 585);
  const discountedHold = (await auth(http.post(api + '/bookings/hold'), customer).set('Idempotency-Key', randomUUID())
    .send(later).expect(201)).body.data;
  await auth(http.delete(base + '/pricing-rules/' + rules[1].id), manager)
    .query({ expected_updated_at: rules[1].updated_at }).expect(204);
  assert.equal((await quote()).total, 650);
  const available = (await http.get(api + '/venues/' + venue.id + '/availability').query({ date: later.slot_date }).expect(200)).body.data;
  assert.equal(available.courts[0].slots.find(slot => slot.start_time === '16:00').unit_price, 650);
  const grid = (await http.get(api + '/venues/' + venue.id + '/availability').query({ date: today }).expect(200)).body.data;
  assert.equal(grid.courts[0].slots.find(slot => slot.start_time === '15:00').status, 'booked');
  const retained = await prisma.booking.findUniqueOrThrow({ where: { id: discountedHold.booking_id }, include: { slots: true } });
  assert.deepEqual([retained.baseAmount, retained.totalAmount, retained.slots[0].unitPrice].map(Number), [585, 585, 585]);
  const saved = await prisma.booking.findUniqueOrThrow({ where: { id: cash.id } });
  assert.equal(Number(saved.baseAmount), 585);
  const held = await prisma.booking.findUniqueOrThrow({ where: { id: hold.booking_id }, include: { slots: true } });
  assert.deepEqual([held.baseAmount, held.totalAmount, held.slots[0].unitPrice].map(Number), [500, 500, 500]);
});

test('database enforces one positive base price per court', async (t) => {
  const db = await scratchTransaction(t);
  const { rows: [court] } = await db.query('SELECT court_id FROM base_prices LIMIT 1');
  const insert = (amount) => db.query('INSERT INTO base_prices (court_id,amount,updated_at) VALUES ($1,$2,now())', [court.court_id, amount]);
  await rejectsConstraint(db, () => insert(500), { code: '23505', constraint: 'base_prices_court_id_key' });
  for (const amount of [0, -1, 'NaN']) {
    await rejectsConstraint(db, () => insert(amount), { code: '23514', constraint: 'base_prices_amount_positive' });
  }
});
