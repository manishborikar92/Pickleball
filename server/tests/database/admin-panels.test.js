import test from 'node:test';
import assert from 'node:assert/strict';
import request from 'supertest';
import { createAdminOperationsFixture } from '../helpers/admin-operations-fixture.js';

test('venue management checks scoped access, revisions and transactional audit records', async t => {
  const fixture = await createAdminOperationsFixture();
  const other = await createAdminOperationsFixture({ app: fixture.app });
  t.after(async () => { await other.cleanUp(); await fixture.cleanUp(); });
  const { prisma, venue, app } = fixture;
  const admin = await fixture.person('super_admin');
  const staff = await fixture.person('staff');
  const manager = await fixture.person('manager');
  const outsider = await other.person('manager');
  const http = request(app);
  const root = '/api/v1/admin/venues/';
  const call = (method, path, actor, id = venue.id) => http[method](root + id + path).auth(actor.token, { type: 'bearer' });
  const settings = '/notification-settings';
  const rewards = '/reward-mechanisms';
  const log = '/notifications';
  await call('get', log, staff).expect(200);
  await call('get', log, staff).query({ venue_id: other.venue.id }).expect(400);
  await call('get', settings, staff).expect(403);
  await call('patch', settings, manager).send({ reminders_enabled: true }).expect(403);
  await call('patch', settings, admin).send({ venue_id: other.venue.id, reminders_enabled: true }).expect(400);
  const toggled = await call('patch', settings, admin).send({ reminders_enabled: true }).expect(200);
  assert.equal(toggled.body.data.transport_mode, 'dry_run');
  await call('get', log, outsider).expect(403);
  await call('get', rewards, staff).expect(403);
  const data = {
    name: 'Test card', type: 'scratch_card', valid_from: '2027-01-01T00:00:00Z',
    config: { prizes: [{ id: 'p1', type: 'no_prize', label: 'Try again', probability: 1 }] },
  };
  const created = (await call('post', rewards, manager).send(data).expect(201)).body.data;
  const path = rewards + '/' + created.id;
  const patch = { expected_updated_at: created.updated_at, is_active: true };
  await call('patch', path, outsider, other.venue.id).send(patch).expect(404);
  await call('patch', path, manager).send({ ...patch, valid_until: '2026-01-01T00:00:00Z' }).expect(400);
  const changes = await Promise.all([call('patch', path, manager).send(patch), call('patch', path, manager).send(patch)]);
  assert.deepEqual(changes.map(r => r.status).sort(), [200, 409]);
  assert.equal(changes.find(r => r.status === 409).body.data.code, 'STALE_ADMIN_EDIT');
  const events = await prisma.adminAuditEvent.findMany({ where: { venueId: venue.id }, orderBy: { createdAt: 'asc' } });
  assert.deepEqual(events.map(row => row.action), ['notifications:settings', 'reward_mechanism:create', 'reward_mechanism:update']);
  await http.get('/api/v1/notifications/settings').expect(404);
  await http.get('/api/v1/rewards/mechanisms').expect(404);
});
