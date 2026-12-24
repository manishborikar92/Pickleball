import assert from 'node:assert/strict';
import test from 'node:test';
import { createUsersRepository } from '../../src/modules/users/users.repository.js';

function bookingRows(length) {
  return Array.from({ length }, (_, index) => ({
    id: `booking-${index}`,
    slotDate: new Date('2026-06-25T00:00:00Z'),
    sessionStartTime: new Date('1970-01-01T09:00:00Z'),
    sessionEndTime: new Date('1970-01-01T10:00:00Z'),
    status: 'completed',
    totalAmount: 500,
  }));
}

test('booking pagination reconciles count and rows after a concurrent collection change', async () => {
  for (const { counts, rowCount, page, total } of [
    { counts: [21], rowCount: 2, page: 4, total: 17 },
    { counts: [21, 13], rowCount: 0, page: 4, total: 13 },
    { counts: [2], rowCount: 0, page: 1, total: 0 },
    { counts: [21, 29], rowCount: 5, page: 5, total: 29 },
    { counts: [21, 19], rowCount: 5, page: 5, total: 25 },
    { counts: [21], rowCount: 0, page: 9007199254740991, total: 21 },
  ]) {
    const expectedQueries = [...counts];
    const expectedWhere = { userId: 'user-1', status: 'completed', bookingType: { not: 'admin_block' } };
    let readCount = 0;
    const repository = createUsersRepository({ prisma: { booking: {
      async count({ where }) {
        assert.deepEqual(where, expectedWhere);
        assert.ok(expectedQueries.length);
        return expectedQueries.shift();
      },
      async findMany({ where, skip, take }) {
        assert.deepEqual(where, expectedWhere);
        assert.equal(skip, (page - 1) * 5);
        assert.equal(take, 5);
        readCount += 1;
        return bookingRows(rowCount);
      },
    } } });
    const result = await repository.getMyBookings({ userId: 'user-1', status: 'completed', page, limit: 5 });
    assert.deepEqual(result.pagination, { page, limit: 5, total });
    assert.equal(result.data.length, rowCount);
    assert.equal(readCount, page > Math.ceil(counts[0] / 5) ? 0 : 1);
    assert.equal(expectedQueries.length, 0);
  }
});
