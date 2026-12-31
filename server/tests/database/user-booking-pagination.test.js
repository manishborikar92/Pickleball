import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createBookingHistoryFixture } from '../helpers/booking-history-fixture.js';

test('customer booking history retrieves all pages, filters and owner-scoped counts', async (t) => {
  const fixture = await createBookingHistoryFixture();
  t.after(() => fixture.cleanUp());
  const { app, customer, other, empty, sorted, otherBooking } = fixture;
  const get = async (query = '', principal = customer) => {
    const result = await request(app).get(`/api/v1/users/me/bookings${query}`).set('Authorization', `Bearer ${principal.token}`);
    assert.equal(result.status, 200);
    return result.body;
  };
  const defaultPage = await get();
  assert.deepEqual(defaultPage.meta.pagination, { page: 1, limit: 20, total: 29 });
  assert.deepEqual(defaultPage.data.map(({ id }) => id), sorted.slice(0, 20).map(({ id }) => id));

  const visited = [];
  for (let page = 1; page <= 6; page += 1) {
    const result = await get(`?page=${page}&limit=5`);
    assert.deepEqual(result.meta.pagination, { page, limit: 5, total: 29 });
    assert.equal(result.data.length, page === 6 ? 4 : 5);
    visited.push(...result.data.map(({ id }) => id));
  }
  assert.deepEqual(visited, sorted.map(({ id }) => id));
  assert.equal(new Set(visited).size, 29);
  assert.ok(!visited.includes(otherBooking.id));

  const completed = sorted.filter(({ status }) => status === 'completed');
  for (const page of [1, 2, 3]) {
    const result = await get(`?status=completed&page=${page}&limit=10`);
    assert.deepEqual(result.meta.pagination, { page, limit: 10, total: 24 });
    assert.deepEqual(result.data.map(({ id }) => id), completed.slice((page - 1) * 10, page * 10).map(({ id }) => id));
  }
  const cancelled = await get('?status=cancelled&limit=2&page=2');
  assert.equal(cancelled.meta.pagination.total, 3);
  assert.equal(cancelled.data.length, 1);
  assert.equal(cancelled.data[0].status, 'cancelled');
  for (const [page, status, total] of [[7, '', 29], [9007199254740991, '', 29], [2, 'expired', 0]]) {
    const result = await get(`?page=${page}&limit=5${status ? `&status=${status}` : ''}`);
    assert.deepEqual(result.data, []);
    assert.deepEqual(result.meta.pagination, { page, limit: 5, total });
  }
  const otherResult = await get('?limit=20', other);
  assert.equal(otherResult.meta.pagination.total, 1);
  assert.deepEqual(otherResult.data.map(({ id }) => id), [otherBooking.id]);
  const emptyResult = await get('', empty);
  assert.deepEqual(emptyResult.meta.pagination, { page: 1, limit: 20, total: 0 });
  assert.deepEqual(emptyResult.data, []);
});

test('dashboard groups use venue time, protect ownership and cover complete histories', async (t) => {
  const fixture = await createBookingHistoryFixture();
  const { app, prisma, customer, other, rewardBooking, sorted } = fixture;
  t.after(async () => {
    await prisma.walletTransaction.deleteMany({ where: { userId: customer.user.id } });
    await fixture.cleanUp();
  });
  const get = (path, owner = customer) => request(app).get('/api/v1/' + path).set('Authorization', 'Bearer ' + owner.token);
  const overview = (await get('users/me/overview').expect(200)).body.data;
  assert.equal(overview.completed_count, 24);
  assert.equal(overview.upcoming_count, 0);
  assert.equal(overview.pending_reward_count, 1);
  assert.equal(overview.recent_bookings.length, 4);
  assert.equal((await get('users/me/bookings?group=past').expect(200)).body.meta.pagination.total, 26);
  assert.equal((await get('users/me/bookings?group=cancelled').expect(200)).body.meta.pagination.total, 3);
  await get('users/me/bookings?group=invalid').expect(400);
  const future = sorted.filter(row => ['confirmed', 'walk_in'].includes(row.status));
  for (const [i, row] of future.entries()) {
    await prisma.booking.update({ where: { id: row.id }, data: {
      slotDate: new Date(Date.now() + (3 - i) * 86400000),
    } });
  }
  const updated = (await get('users/me/overview').expect(200)).body.data;
  assert.equal(updated.upcoming_count, 2);
  assert.equal(updated.upcoming_bookings[0].id, future[1].id);
  assert.equal((await get('users/me/bookings?group=upcoming&limit=1&page=2').expect(200)).body.data[0].id, future[0].id);
  const holdData = {
    userId: customer.user.id, venueId: fixture.venue.id, status: 'pending_payment', bookingType: 'online',
    slotDate: new Date(Date.now() + 86400000), sessionStartTime: new Date('1970-01-01T12:00Z'),
    sessionEndTime: new Date('1970-01-01T13:00Z'), sessionDurationMins: 60, courtCount: 1, slotUnitCount: 1,
    baseAmount: 500, totalAmount: 500, expiresAt: new Date(Date.now() + 600000),
  };
  const hold = await prisma.booking.create({ data: holdData });
  const sooner = await prisma.booking.create({ data: { ...holdData, expiresAt: new Date(Date.now() + 300000) } });
  await prisma.booking.create({ data: { ...holdData, expiresAt: new Date(Date.now() - 1000) } });
  const active = (await get('users/me/active-holds').expect(200)).body.data;
  assert.deepEqual(active.map(row => row.id), [sooner.id, hold.id]);
  assert.equal(active[0].session_start_time, '12:00');
  assert.equal(active[0].session_end_time, '13:00');
  assert.equal(active[0].venue.id, fixture.venue.id);
  assert.deepEqual((await get('users/me/overview').expect(200)).body.data.active_holds, active);
  assert.deepEqual((await get('users/me/active-holds', other).expect(200)).body.data, []);
  assert.deepEqual((await get('users/me/overview', other).expect(200)).body.data.active_holds, []);
  await request(app).get('/api/v1/users/me/active-holds').expect(401);
  await get(`bookings/${hold.id}`, other).expect(404);
  const rewards = 'rewards/instances?booking_id=' + rewardBooking.id;
  assert.equal((await get(rewards).expect(200)).body.data[0].outcome, undefined);
  assert.deepEqual((await get(rewards, other).expect(200)).body.data, []);
  await get('rewards/instances?limit=101').expect(400);
  await get('users/me/wallet/transactions?type=bad').expect(400);
  await prisma.walletTransaction.createMany({ data: Array.from({ length: 55 }, (_, i) => ({
    userId: customer.user.id, type: 'credit_issued', amount: 1, balanceAfter: i + 1, reason: 'Synthetic dashboard credit',
  })) });
  const ledger = 'users/me/wallet/transactions?limit=50';
  const first = (await get(ledger).expect(200)).body;
  const second = (await get(ledger + '&page=2').expect(200)).body;
  assert.equal(second.meta.pagination.total, 55);
  assert.equal(new Set([...first.data, ...second.data].map(row => row.id)).size, 55);
  assert.deepEqual((await get(ledger, other).expect(200)).body.data, []);
});
