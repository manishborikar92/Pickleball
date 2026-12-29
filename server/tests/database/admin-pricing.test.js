import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import test from 'node:test';
import request from 'supertest';
import { createAdminPricingRepository } from '../../src/modules/venues/admin-pricing.repository.js';
import { createAdminPricingService } from '../../src/modules/venues/admin-pricing.service.js';
import { createAdminOperationsFixture, dateOffset } from '../helpers/admin-operations-fixture.js';

const exec = promisify(execFile);
const api = '/api/v1';
const auth = (call, actor) => call.auth(actor.token, { type: 'bearer' });
const code = () => `PROMO-${randomUUID()}`;

test('rule deletion protects venue ownership and revisions, and commits its audit snapshot atomically', async (t) => {
  const fixture = await createAdminOperationsFixture();
  const other = await createAdminOperationsFixture({ app: fixture.app });
  t.after(async () => { await other.cleanUp(); await fixture.cleanUp(); });
  const { prisma, venue, app } = fixture;
  const manager = await fixture.person('manager');
  const staff = await fixture.person('staff');
  const otp = await fixture.person('manager', 'customer_otp');
  const foreign = await other.person('manager');
  const court = await fixture.court('Rule court');
  const http = request(app);
  const rules = (id) => `${api}/admin/venues/${id}/pricing-rules`;
  const base = rules(venue.id);
  const create = async (is_active) => (await auth(http.post(base), manager).send({
    name: 'Morning discount', is_active, priority: 5, court_id: court.id,
    rule: { type: 'court_modifier', environment: 'outdoor', adjustment_type: 'flat', value: -50,
      start_time: '09:00', end_time: '11:00', days: ['Tuesday'] },
  }).expect(201)).body.data;
  const remove = (row, path = base) => http.delete(path + '/' + row.id).query({ expected_updated_at: row.updated_at });
  const active = await create(true);
  const inactive = await create(false);
  await remove(active).expect(401);
  for (const actor of [staff, otp, foreign]) await auth(remove(active), actor).expect(403);
  await auth(remove(active, rules(other.venue.id)), foreign).expect(404);
  await auth(http.delete(base + '/' + active.id), manager).expect(400);
  await auth(remove({ ...active, updated_at: 'invalid' }), manager).expect(400);
  await auth(remove(active).query({ extra: 'invalid' }), manager).expect(400);
  const updated = (await auth(http.patch(base + '/' + active.id), manager)
    .send({ expected_updated_at: active.updated_at, priority: 15 }).expect(200)).body.data;
  await auth(remove(active), manager).expect(409).expect(({ body }) => assert.equal(body.data.code, 'STALE_ADMIN_EDIT'));

  const repository = createAdminPricingRepository({ prisma });
  const service = createAdminPricingService({ repository: {
    ...repository, withVenue: (id, work) => repository.withVenue(id, tx => work({
      pricingRule: tx.pricingRule, authSession: tx.authSession, venueUserRole: tx.venueUserRole,
      adminAuditEvent: { create: async () => { throw new Error('Audit failed'); } },
    })),
  } });
  await assert.rejects(service.deleteRule({
    venueId: venue.id, id: active.id, expected: updated.updated_at,
    principal: { subject: manager.user.id, sessionId: manager.sessionId, authMethod: 'admin_password' },
  }), /Audit failed/);
  assert.equal(await prisma.pricingRule.count({ where: { venueId: venue.id } }), 2);
  assert.equal(await prisma.adminAuditEvent.count({ where: { venueId: venue.id, action: 'pricing_rule:delete' } }), 0);

  for (const row of [updated, inactive]) {
    const response = await auth(remove(row), manager).expect(204).expect('Cache-Control', 'no-store');
    assert.equal(response.text, '');
    await auth(remove(row), manager).expect(404);
    const event = await prisma.adminAuditEvent.findFirstOrThrow({
      where: { venueId: venue.id, resourceId: row.id, action: 'pricing_rule:delete' },
    });
    assert.equal(event.actorId, manager.user.id);
    assert.equal(event.subjectUserId, manager.user.id);
    assert.ok(event.requestId);
    assert.deepEqual(event.metadata.previous, row);
  }
  assert.equal(await prisma.adminAuditEvent.count({ where: { venueId: venue.id, action: 'pricing_rule:delete' } }), 2);
  const contested = await create(true);
  const outcomes = await Promise.all([
    auth(remove(contested), manager),
    auth(http.patch(base + '/' + contested.id), manager).send({ expected_updated_at: contested.updated_at, priority: 20 }),
  ]);
  assert.deepEqual(outcomes.map(r => r.status), outcomes[0].status === 204 ? [204, 404] : [409, 200]);
});

test('pricing administration authenticates every operation and isolates venues and courts', async (t) => {
  const venue = await createAdminOperationsFixture();
  const other = await createAdminOperationsFixture({ app: venue.app });
  t.after(async () => { await other.cleanUp(); await venue.cleanUp(); });
  const manager = await venue.person('manager');
  const coworker = await other.person('manager');
  const staff = await venue.person('staff');
  const customer = await venue.person(null, 'customer_otp');
  const court = await venue.court('Pricing court');
  const foreignCourt = await other.court('Other court');
  const http = request(venue.app);
  const base = `${api}/admin/venues/${venue.venue.id}`;
  const otherBase = `${api}/admin/venues/${other.venue.id}`;
  const coupon = { code: code().toLowerCase(), discount_type: 'percentage', discount_value: 15, max_uses_total: 2 };
  const timeRule = { name: 'Peak time', priority: 10, court_id: court.id, rule: {
    type: 'time_modifier', start_time: '10:00', end_time: '15:00', adjustment_type: 'percentage', value: 10,
  } };
  for (const [path, input] of [['coupons', coupon], ['pricing-rules', timeRule]]) {
    for (const [method, suffix] of [['get', ''], ['post', ''], ['patch', `/${randomUUID()}`]]) {
      await http[method](`${base}/${path}${suffix}`).send(input).expect(401);
      for (const actor of [staff, customer, coworker]) await auth(http[method](`${base}/${path}${suffix}`), actor).send(input).expect(403);
    }
  }
  await auth(http.get(`${base}/coupons`), manager).expect(200).expect(({ body }) => { assert.deepEqual(body.data, []); });
  const created = (await auth(http.post(`${base}/coupons`), manager).send(coupon).expect(201)).body.data;
  assert.equal(created.code, coupon.code.toUpperCase());
  assert.equal(created.max_uses_per_phone, 1);
  let revision = created.updated_at;
  const item = `${base}/coupons/${created.id}`;
  await auth(http.patch(`${otherBase}/coupons/${created.id}`), coworker).send({ expected_updated_at: revision, is_active: false }).expect(404);
  await auth(http.patch(item), manager).send({ expected_updated_at: revision, discount_value: 101 }).expect(400);
  await auth(http.patch(item), manager).send({ expected_updated_at: revision, venue_id: other.venue.id }).expect(400);
  revision = (await auth(http.patch(item), manager).send({ expected_updated_at: revision, is_active: false, valid_from: '2027-01-01T00:00:00Z' }).expect(200)).body.data.updated_at;
  await auth(http.patch(item), manager).send({ expected_updated_at: revision, valid_until: '2026-01-01T00:00:00Z' }).expect(400);
  await auth(http.patch(item), manager).send({ expected_updated_at: revision, is_active: true, valid_from: null, max_uses_total: null, discount_type: 'flat', discount_value: 150 }).expect(200);
  const duplicates = await Promise.all([auth(http.post(`${base}/coupons`), manager).send(coupon), auth(http.post(`${otherBase}/coupons`), coworker).send(coupon)]);
  assert.ok(duplicates.every(({ status, body }) => status === 409 && body.data.code === 'DUPLICATE_COUPON'));
  for (const invalid of [{ discount_value: 0 }, { discount_value: 2.111 }, { max_uses_per_phone: 0 }, { max_uses_total: 1.5 }, { valid_from: 'bad date' }]) {
    await auth(http.post(`${base}/coupons`), manager).send({ ...coupon, ...invalid }).expect(400);
  }
  const cliCode = code();
  const script = 'scripts/create-promo-code.mjs';
  const { stdout } = await exec(process.execPath, [script, `--code=${cliCode.toLowerCase()}`, '--type=percentage', '--value=9', `--venue=${venue.venue.id}`, '--json'], {
    env: { ...process.env, LOG_LEVEL: 'error' },
  });
  const provisioned = JSON.parse(stdout);
  assert.equal(provisioned.code, cliCode.toUpperCase());
  assert.equal(provisioned.max_uses_per_phone, 1);
  await assert.rejects(exec(process.execPath, [script, `--code=${code()}`, '--type=percentage', '--value=2.111']), { code: 1 });
  const listed = (await auth(http.get(`${base}/coupons?limit=1`), manager).expect(200)).body;
  assert.equal(listed.meta.pagination.total, 2);
  assert.equal(listed.data.length, 1);
  await auth(http.get(`${base}/coupons?page=1000000`), manager).expect(400);

  for (const invalid of [
    { court_id: foreignCourt.id }, { priority: 32768 }, { rule: { ...timeRule.rule, type: 'unknown' } },
    { rule: { ...timeRule.rule, end_time: '09:00' } }, { rule: { ...timeRule.rule, days: ['Lunes'] } },
    { rule: { ...timeRule.rule, priority: 900 } }, { rule: { ...timeRule.rule, value: '10' } },
    { rule: { ...timeRule.rule, type: 'flash_sale' } }, { rule: { ...timeRule.rule, environment: 'outdoor' } },
    { rule: { type: 'flash_sale', startTime: '11:00', endTime: '12:00', adjustmentType: 'percentage', value: -50 } },
    { rule: { ...timeRule.rule, startTime: '11:00' } },
  ]) await auth(http.post(`${base}/pricing-rules`), manager).send({ ...timeRule, ...invalid }).expect(400);
  const first = (await auth(http.post(`${base}/pricing-rules`), manager).send(timeRule).expect(201)).body.data;
  const flat = { type: 'court_modifier', environment: 'outdoor', adjustment_type: 'flat', value: 100 };
  const second = (await auth(http.post(`${base}/pricing-rules`), manager).send({ name: 'Outdoor', rule: flat }).expect(201)).body.data;
  const flash = (await auth(http.post(`${base}/pricing-rules`), manager).send({
    name: 'Timed discount', rule: { type: 'flash_sale', start_time: '11:00', end_time: '12:00', adjustment_type: 'percentage', value: -50 },
  }).expect(201)).body.data;
  assert.equal(flash.rule.start_time, '11:00');
  await auth(http.patch(`${otherBase}/pricing-rules/${first.id}`), coworker).send({ expected_updated_at: first.updated_at, priority: 50 }).expect(404);
  const quote = async () => (await http.post(`${api}/bookings/price-preview`).send({ venue_id: venue.venue.id,
    court_ids: [court.id], slot_date: dateOffset(venue.today, 1), slot_start_times: ['11:00'],
  }).expect(200)).body.data.price_breakdown.total;
  assert.equal(await quote(), 325); // 500 +10%, +100, −50%
  await auth(http.patch(`${base}/pricing-rules/${second.id}`), manager).send({ expected_updated_at: second.updated_at, name: 'Court surcharge', priority: 11 }).expect(200);
  assert.equal(await quote(), 330); // 500 +100, +10%, −50%
  await auth(http.patch(`${base}/pricing-rules/${flash.id}`), manager).send({ expected_updated_at: flash.updated_at, is_active: false }).expect(200);
  assert.equal(await quote(), 660);
  const rules = (await auth(http.get(`${base}/pricing-rules`), manager).expect(200)).body.data;
  assert.deepEqual(rules.map(({ id }) => id), [second.id, first.id, flash.id]);
  assert.equal(rules.at(-1).is_active, false);
  await auth(http.patch(`${base}/pricing-rules/${flash.id}`), manager).send({ expected_updated_at: rules.at(-1).updated_at, is_active: true }).expect(200);
  assert.equal(await quote(), 330);
});
