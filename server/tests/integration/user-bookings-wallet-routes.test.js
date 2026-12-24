import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';

import createApp from '../../src/app.js';
import { ForbiddenError } from '../../src/utils/api-error.js';
import { createUsersRouter } from '../../src/modules/users/users.routes.js';

const userId = '33333333-3333-4333-8333-333333333333';

const authMiddleware = (req, _res, next) => {
  req.auth = {
    subject: userId,
    permissions: ['view_own_bookings'],
  };
  next();
};

test('user routes expose owner-scoped bookings and wallet summaries', async () => {
  const calls = [];
  const app = createApp({
    configureRoutes(router) {
      router.use('/users', createUsersRouter({
        authMiddleware,
        onboardingMiddleware: (_req, _res, next) => next(),
        userService: {
          async getCurrentUser() {
            return { id: userId, permissions: ['view_own_bookings'] };
          },
          async getMyBookings({ userId: bookingUserId, status, page, limit }) {
            calls.push(['bookings', bookingUserId, status, page, limit]);
            return {
              data: [{
                id: '11111111-1111-4111-8111-111111111111',
                status: 'confirmed',
                total_amount: 590,
                venue: { id: '22222222-2222-4222-8222-222222222222', name: 'Besa, Nagpur', slug: 'besa-nagpur' },
                court_names: ['Court 1'],
                slot_date: '2026-06-18',
                session_start_time: '09:00',
                session_end_time: '10:00',
                has_review: false,
              }],
              pagination: { page, limit, total: 6 },
            };
          },
          async getMyWallet({ userId: walletUserId }) {
            calls.push(['wallet', walletUserId]);
            return {
              balance: 500,
              transactions: [{
                id: 'wallet-1',
                type: 'credit_issued',
                amount: 500,
                balance_after: 500,
                reason: 'Facility cancellation',
                created_at: '2026-06-17T04:00:00.000Z',
              }],
            };
          },
        },
      }));
    },
  });

  const bookings = await request(app)
    .get('/api/v1/users/me/bookings?status=confirmed&page=2&limit=5')
    .set('Authorization', 'Bearer test');

  assert.equal(bookings.status, 200);
  assert.equal(bookings.body.data[0].status, 'confirmed');
  assert.deepEqual(bookings.body.data[0].court_names, ['Court 1']);
  assert.deepEqual(bookings.body.meta.pagination, { page: 2, limit: 5, total: 6 });

  const wallet = await request(app)
    .get('/api/v1/users/me/wallet')
    .set('Authorization', 'Bearer test');

  assert.equal(wallet.status, 200);
  assert.equal(wallet.body.data.balance, 500);
  assert.deepEqual(calls, [
    ['bookings', userId, 'confirmed', 2, 5],
    ['wallet', userId],
  ]);
});

test('user routes reject un-onboarded users on bookings and wallet endpoints', async () => {
  const app = createApp({
    configureRoutes(router) {
      router.use('/users', createUsersRouter({
        authMiddleware,
        onboardingMiddleware: (_req, _res, next) => {
          next(new ForbiddenError('Onboarding incomplete', { code: 'ONBOARDING_INCOMPLETE' }));
        },
        userService: {
          async getMyBookings() { return { data: [], pagination: {} }; },
          async getMyWallet() { return { balance: 0, transactions: [] }; },
        },
      }));
    },
  });

  const bookings = await request(app)
    .get('/api/v1/users/me/bookings')
    .set('Authorization', 'Bearer test');
  assert.equal(bookings.status, 403);

  const wallet = await request(app)
    .get('/api/v1/users/me/wallet')
    .set('Authorization', 'Bearer test');
  assert.equal(wallet.status, 403);
});

test('booking history applies query defaults and rejects invalid pagination and statuses', async () => {
  const calls = [];
  const app = createApp({
    configureRoutes(router) {
      router.use('/users', createUsersRouter({
        authMiddleware,
        onboardingMiddleware: (_req, _res, next) => next(),
        userService: {
          async getMyBookings(input) {
            calls.push(input);
            return { data: [], pagination: { page: input.page, limit: input.limit, total: 0 } };
          },
        },
      }));
    },
  });
  const defaults = await request(app).get('/api/v1/users/me/bookings');
  assert.equal(defaults.status, 200);
  assert.deepEqual(defaults.body.meta.pagination, { page: 1, limit: 20, total: 0 });
  const valid = await request(app).get('/api/v1/users/me/bookings?status=walk_in&page=3&limit=100');
  assert.equal(valid.status, 200);
  assert.deepEqual(calls, [{ userId, status: undefined, page: 1, limit: 20 }, { userId, status: 'walk_in', page: 3, limit: 100 }]);
  for (const query of ['page=0', 'page=-1', 'page=1.5', 'page=9007199254740992', 'page=1&page=2', 'limit=0', 'limit=101', 'limit=2.5', 'status=admin_block', 'status=unknown']) {
    const response = await request(app).get(`/api/v1/users/me/bookings?${query}`);
    assert.equal(response.status, 400, query);
  }
  assert.equal(calls.length, 2);
  const unauthenticated = await request(createApp()).get('/api/v1/users/me/bookings?page=2');
  assert.equal(unauthenticated.status, 401);
});
