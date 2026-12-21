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
          return target === venueId && (permission === 'manage_bookings' || (userId === subject && permission === 'issue_credits'));
        } },
      }),
      bookingsService: {
        async getAdminOverview(params) { calls.push(params); return { stats: { pending_holds: 0 } }; },
        async cancelAdminBooking(params) { calls.push(params); return { status: 'cancelled', credit_issued: 500 }; },
        async releaseAdminBlock(params) { calls.push(params); return { status: 'cancelled' }; },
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
  await authorized(http.post(`${path}/bookings/${id}/release`)).send({ reason: 'Unexpected' }).expect(400);
  await authorized(http.post(`${path}/bookings/${id}/release`)).expect(200);
  assert.equal(calls[2].id, id);
});
