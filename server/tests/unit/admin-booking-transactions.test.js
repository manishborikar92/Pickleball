import assert from 'node:assert/strict';
import test from 'node:test';
import { Prisma } from '@prisma/client';
import { createBookingsRepository } from '../../src/modules/bookings/bookings.repository.js';

const now = new Date('2026-12-21T04:00:00Z');
const venueId = '10000000-0000-4000-8000-000000000001';
const id = '20000000-0000-4000-8000-000000000002';
const principal = { subject: '30000000-0000-4000-8000-000000000003', sessionId: 'session', authMethod: 'admin_password' };
const userId = '40000000-0000-4000-8000-000000000004';
const requestKey = '50000000-0000-4000-8000-000000000005';
const context = { venueId, id, principal, requestKey, reason: 'Court closure', clock: () => now };

function fixture({ status = 'confirmed', bookingType = 'online', amount = 500, applied = amount, wallet = 50,
  associatedVenue = venueId, failAudit = false } = {}) {
  let state = {
    booking: { id, userId, venueId, status, bookingType, slotUnitCount: 2, totalAmount: amount,
      creditsApplied: applied, venue: { timezone: 'Asia/Kolkata', currency: 'INR' },
      slotDate: new Date('2026-12-21'), sessionStartTime: '10:00', sessionEndTime: '12:00',
      slots: [{ status, court: { venueId } }, { status, court: { venueId } }], payments: [{ gateway: 'wallet', amount: 0, status: 'success', currency: 'INR', appliedAt: now }] },
    wallet, ledger: [], audit: [], notifications: ['scheduled', 'sending', 'sent'],
  };
  const txFor = (draft) => ({
    async $queryRaw(strings, ...params) {
      const sql = strings.join('?');
      if (sql.includes('FROM venues')) return [{ id: venueId, timezone: 'Asia/Kolkata' }];
      if (sql.includes('FROM bookings')) return params[0] === id && params[1] === venueId ? [{ id }] : [];
      return [{ id: params[0] }];
    },
    booking: {
      async findUniqueOrThrow() { return draft.booking; },
      async findMany() { return [{ venueId: associatedVenue }]; },
      async update({ data }) { draft.booking.status = data.status; },
    },
    bookingSlot: { async updateMany({ where, data }) {
      const slots = draft.booking.slots.filter((slot) => slot.status === where.status);
      slots.forEach((slot) => { slot.status = data.status; });
      return { count: slots.length };
    } },
    authSession: { async findUnique() { return {
      userId: principal.subject, authMethod: 'admin_password', status: 'active', expiresAt: new Date('2026-12-22'),
      user: { adminCredential: { status: 'active', passwordHash: 'test' } },
    }; } },
    venueUserRole: { async findFirst({ where }) { return where.venueId === venueId ? {
      role: { name: 'manager', permissions: ['manage_bookings', 'issue_credits'].map((key) => ({ permission: { key } })) },
    } : null; } },
    user: {
      async findUniqueOrThrow() { return { id: userId, walletCredits: new Prisma.Decimal(draft.wallet) }; },
      async update({ data }) { draft.wallet += Number(data.walletCredits.increment); },
    },
    walletTransaction: {
      async findMany() { return []; },
      async findFirst({ where }) { return draft.ledger.find((row) => row.requestKey === where.requestKey); },
      async create({ data }) {
        const entry = { ...data, id: 'ledger', amount: Number(data.amount), balanceAfter: Number(data.balanceAfter) };
        draft.ledger.push(entry);
        return entry;
      },
    },
    adminAuditEvent: {
      async findFirst({ where }) { return draft.audit.find((event) => event.metadata.request_key === where.metadata.equals); },
      async create({ data }) {
        if (failAudit) throw new Error('Injected audit failure');
        draft.audit.push(data);
      },
    },
    notification: { async updateMany({ where, data }) {
      draft.notifications = draft.notifications.map((value) => where.status.in.includes(value) ? data.status : value);
    } },
  });
  // The test harness simulates serialized transactions and commits a copy
  // only if the callback succeeds. Real PostgreSQL concurrency is exercised
  // separately by admin-booking-transitions.test.js.
  let queue = Promise.resolve();
  const prisma = { $transaction(work) {
    const run = queue.then(async () => {
      const draft = structuredClone(state);
      const result = await work(txFor(draft));
      state = draft;
      return result;
    });
    queue = run.catch(() => {});
    return run;
  } };
  return { repo: createBookingsRepository({ prisma }), state: () => state };
}

test('transactional cancellation releases all slots, applies the wallet credit, voids messages and replays once', async () => {
  const { repo, state } = fixture();
  const results = await Promise.all([repo.cancelAdminBooking(context), repo.cancelAdminBooking(context)]);
  assert.deepEqual(results.map((row) => row.replay), [false, true]);
  assert.equal(results[0].credit_issued, 500);
  assert.equal(state().booking.status, 'cancelled');
  assert.deepEqual(state().booking.slots.map(({ status }) => status), ['cancelled', 'cancelled']);
  assert.equal(state().wallet, 550);
  assert.equal(state().ledger.length, 1);
  assert.equal(state().ledger[0].balanceAfter, 550);
  assert.equal(state().audit.length, 1);
  assert.deepEqual(state().notifications, ['cancelled', 'cancelled', 'sent']);
  await assert.rejects(repo.cancelAdminBooking({ ...context, reason: 'Different' }), (error) => error.details.code === 'IDEMPOTENCY_KEY_REUSED');
});

test('wallet overflow and audit failure reject the transaction after staged writes', async () => {
  for (const options of [{ wallet: 99999999.99 }, { failAudit: true }]) {
    const { repo, state } = fixture(options);
    const before = structuredClone(state());
    await assert.rejects(repo.cancelAdminBooking(context));
    assert.deepEqual(state(), before);
  }
});

test('terminal, at-start and unauthorized global-wallet transactions leave the reservation untouched', async () => {
  const cases = [
    { options: { status: 'completed' }, code: 'INVALID_BOOKING_STATE' },
    { options: { associatedVenue: 'other' }, status: 403 },
    { options: {}, clock: () => new Date('2026-12-21T04:30:00Z'), code: 'BOOKING_ALREADY_STARTED' },
  ];
  for (const item of cases) {
    const { repo, state } = fixture(item.options);
    const before = structuredClone(state());
    await assert.rejects(repo.cancelAdminBooking({ ...context, clock: item.clock || context.clock }),
      (error) => item.code ? error.details.code === item.code : error.statusCode === item.status);
    assert.deepEqual(state(), before);
  }
});

test('a free booking cancels and replays with audit provenance and no zero ledger entry', async () => {
  const { repo, state } = fixture({ amount: 0 });
  assert.equal((await repo.cancelAdminBooking(context)).wallet_transaction_id, null);
  assert.equal((await repo.cancelAdminBooking(context)).replay, true);
  assert.equal(state().wallet, 50);
  assert.equal(state().ledger.length, 0);
  assert.equal(state().audit.length, 1);
});

test('release of an ongoing block is atomic and duplicate release is rejected', async () => {
  const { repo, state } = fixture({ status: 'admin_block', bookingType: 'admin_block', amount: 0 });
  const release = { ...context, clock: () => new Date('2026-12-21T05:00:00Z') };
  const result = await repo.releaseAdminBlock(release);
  assert.equal(result.released_slot_count, 2);
  assert.equal(state().booking.status, 'cancelled');
  assert.deepEqual(state().booking.slots.map(({ status }) => status), ['cancelled', 'cancelled']);
  assert.equal(state().ledger.length, 0);
  await assert.rejects(repo.releaseAdminBlock(release), (error) => error.details.code === 'INVALID_BLOCK_STATE');
});
