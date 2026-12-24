import assert from 'node:assert/strict';
import test from 'node:test';
import request from 'supertest';
import { createBookingHistoryFixture } from '../helpers/booking-history-fixture.js';

test('customer booking history retrieves all pages, filters and owner-scoped counts', async (t) => {
  const fixture = await createBookingHistoryFixture();
  t.after(() => fixture.cleanUp());
  const { app, customer, other, empty, sorted, otherBooking, block } = fixture;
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
  assert.ok(!visited.includes(otherBooking.id) && !visited.includes(block.id));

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
