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

test('booking counts and rows use one repeatable snapshot even if the live collection changes', async () => {
  for (const [total, page, rowCount] of [[17, 4, 2], [20, 4, 5], [0, 1, 0], [21, Number.MAX_SAFE_INTEGER, 0]]) {
    const expectedWhere = { userId: 'user-1', status: 'completed', bookingType: { not: 'admin_block' } };
    const calls = [];
    let live = bookingRows(total);
    const repository = createUsersRepository({ prisma: {
      async $transaction(read, options) {
        assert.equal(options.isolationLevel, 'RepeatableRead');
        const snapshot = live;
        return read({ booking: {
          async count({ where }) {
            calls.push('count');
            assert.deepEqual(where, expectedWhere);
            live = [];
            return snapshot.length;
          },
          async findMany({ where, skip, take }) {
            calls.push('rows');
            assert.deepEqual(where, expectedWhere);
            assert.equal(skip, (page - 1) * 5);
            assert.equal(take, 5);
            return snapshot.slice(skip, skip + take);
          },
        } });
      },
    } });
    const result = await repository.getMyBookings({ userId: 'user-1', status: 'completed', page, limit: 5 });
    assert.deepEqual(result.pagination, { page, limit: 5, total });
    assert.equal(result.data.length, rowCount);
    assert.deepEqual(calls, rowCount ? ['count', 'rows'] : ['count']);
  }
});
