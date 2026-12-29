import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import createApp from '../../src/app.js';
import { createAdminBookingsRouter } from '../../src/modules/bookings/admin-bookings.routes.js';
import { createRequireVenuePermission } from '../../src/middleware/authorize.middleware.js';
import { UnauthorizedError } from '../../src/utils/api-error.js';

test('admin overview and booking transitions use their explicit venue permissions and strict input', async () => {
  const venueId = randomUUID();
  const id = randomUUID();
  const subject = randomUUID();
  const staffId = randomUUID();
  const key = randomUUID();
  const calls = [];
  const app = createApp({ configureRoutes(router) {
    router.use('/admin/venues/:venueId', createAdminBookingsRouter({
      authMiddleware(req, _res, next) {
        const role = req.get('X-Test-Role');
        if (!role) return next(new UnauthorizedError());
        req.auth = { subject: role === 'staff' ? staffId : subject, authMethod: role === 'customer' ? 'customer_otp' : 'admin_password', role };
        next();
      },
      requireVenuePermission: createRequireVenuePermission({
        authorizationService: { async hasPermission({ userId, venueId: target, permission }) {
          return target === venueId && (['manage_bookings', 'walk_in_entry'].includes(permission) || (userId === subject && permission === 'issue_credits'));
        } },
      }),
      bookingsService: {
        async getWalkInAvailability(params) { calls.push(params); return { courts: [] }; },
        async getAdminOverview(params) { calls.push(params); return { stats: { pending_holds: 0 } }; },
        async cancelAdminBooking(params) { calls.push(params); return { status: 'cancelled', credit_issued: 500 }; },
      },
    }));
  } });
  const http = request(app);
  const path = `/api/v1/admin/venues/${venueId}`;
  const authorized = (req) => req.set('X-Test-Role', 'manager');
  await http.get(`${path}/overview`).expect(401);
  await http.get(`${path}/overview`).set('X-Test-Role', 'customer').expect(403);
  await authorized(http.get(`/api/v1/admin/venues/${randomUUID()}/overview`)).expect(403);
  await authorized(http.get(`${path}/overview`)).expect(200);
  await http.post(`${path}/bookings/${id}/cancel`).set('X-Test-Role', 'staff').set('Idempotency-Key', key).send({ reason: 'Closed' }).expect(403);
  const cancel = () => authorized(http.post(`${path}/bookings/${id}/cancel`)).set('Idempotency-Key', key);
  await cancel().send({ reason: 'Closed', credit_amount: 999 }).expect(400);
  await cancel().send({ reason: '  ' }).expect(400);
  await authorized(http.post(`${path}/bookings/${id}/cancel`)).send({ reason: 'Closed' }).expect(400);
  await cancel().send({ reason: ' Closed ' }).expect(200);
  assert.equal(calls[1].reason, 'Closed');
  assert.equal(calls[1].requestKey, key);
  assert.equal(calls[1].principal.subject, subject);
  assert.equal(calls[1].id, id);
  const availability = (kind) => http.get(path + '/bookings/availability').query({ date: '2026-12-29', kind });
  await availability('walk_in').set('X-Test-Role', 'staff').expect(200);
  assert.deepEqual(calls[2], { venueId, date: '2026-12-29' });
  await availability('admin_block').set('X-Test-Role', 'staff').expect(400);
  for (const query of [{ booking_type: 'admin_block' }, { status: 'admin_block' },
    ...['active_blocks', 'past_blocks', 'released_blocks'].map(group => ({ group }))]) {
    await authorized(http.get(path + '/bookings')).query(query).expect(400);
  }
  for (const role of [null, 'customer', 'staff', 'manager', 'super_admin']) {
    for (const route of ['/bookings/block', '/bookings/' + id + '/release']) {
      const call = http.post(path + route);
      if (role) call.set('X-Test-Role', role);
      await call.expect(404);
    }
  }
  assert.equal(calls.length, 3);
});
