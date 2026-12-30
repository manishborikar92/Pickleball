import assert from 'node:assert/strict';
import test from 'node:test';
import { createAdminCourtsService } from '../../src/modules/venues/admin-courts.service.js';
import { courtPatchSchema } from '../../src/modules/venues/admin-courts.validators.js';
import { withVenueCalendarLock } from '../../src/modules/venues/venue-calendar-lock.js';

const updatedAt = new Date('2026-12-19T09:00:00.000Z');
const current = { id: 'court', name: 'Court 1', surfaceType: null, status: 'active', updatedAt };
const principal = { subject: 'admin' };
const input = (fields) => ({ venueId: 'venue', courtId: 'court', principal, input: { expected_updated_at: updatedAt.toISOString(), ...fields } });
const slot = (end) => ({ bookingId: 'booking', courtId: 'court', slotDate: new Date('2026-12-19'), slotStartTime: '13:00', slotEndTime: end });

function service({ commitments = [], authorize = async () => {}, now = updatedAt } = {}) {
  const calls = [];
  const repository = {
    edit: (_id, work) => work({ adminAuditEvent: { create: async () => {} } }, { timezone: 'Asia/Kolkata' }),
    findCourt: async () => current,
    lockPendingBookings: async () => { calls.push('lock'); },
    findCommitments: async () => { calls.push('read'); return commitments; },
    updateCourt: async (_tx, _id, changes) => { calls.push('write'); return { ...current, ...changes }; },
  };
  return { calls, api: createAdminCourtsService({ repository, authorize, clock: () => now }) };
}

test('court service compares commitment ends in venue-local time and advances the revision', async () => {
  // 09:00 UTC is 14:30 IST. A slot ending at that instant has ended.
  const ended = service({ commitments: [slot('14:30')] });
  const updated = await ended.api.updateCourt(input({ status: 'offline' }));
  assert.deepEqual(ended.calls, ['lock', 'read', 'write']);
  assert.equal(updated.status, 'offline');
  assert.equal(updated.updated_at.getTime(), updatedAt.getTime() + 1);

  const ongoing = service({ commitments: [slot('15:00')] });
  await assert.rejects(ongoing.api.updateCourt(input({ name: 'New name', status: 'offline' })), { statusCode: 409, details: { code: 'COURT_BOOKING_CONFLICT', booking_id: 'booking', court_id: 'court', slot_date: '2026-12-19', start_time: '13:00', end_time: '15:00' } });
  assert.deepEqual(ongoing.calls, ['lock', 'read']);
});

test('metadata-only changes bypass booking conflicts and stale equivalent requests are idempotent', async () => {
  const manager = service({ commitments: [slot('15:00')] });
  const renamed = await manager.api.updateCourt(input({ name: 'Renamed' }));
  assert.equal(renamed.name, 'Renamed');
  assert.deepEqual(manager.calls, ['write']);
  const stale = service();
  await assert.rejects(stale.api.updateCourt(input({ name: 'Another', expected_updated_at: '2026-12-18T09:00:00.000Z' })), { statusCode: 409 });
  const unchanged = await stale.api.updateCourt(input({ name: current.name, expected_updated_at: '2026-12-18T09:00:00.000Z' }));
  assert.equal(unchanged.updated_at, updatedAt);
  assert.deepEqual(stale.calls, []);
});

test('court closure rechecks permission after waiting on booking row locks', async () => {
  let checks = 0;
  const { api, calls } = service({ authorize: async () => {
    if (++checks === 2) throw new Error('Permission revoked');
  } });
  await assert.rejects(api.updateCourt(input({ status: 'offline' })), /Permission revoked/);
  assert.deepEqual(calls, ['lock']);
});

test('court PATCH rejects unsupported fields and requires a full revision timestamp', () => {
  const timestamp = updatedAt.toISOString();
  assert.deepEqual(courtPatchSchema.describe().keys.status.allow, ['active', 'offline']);
  assert.equal(courtPatchSchema.validate({ expected_updated_at: timestamp, surface_type: null }).error, undefined);
  assert.equal(courtPatchSchema.validate({ expected_updated_at: timestamp, name: ' Court ' }).value.name, 'Court');
  for (const invalid of [
    { expected_updated_at: timestamp }, { expected_updated_at: '2026-12-19', status: 'active' },
    { expected_updated_at: '2026-02-30T09:00:00.000Z', status: 'active' },
    { expected_updated_at: timestamp, environment: 'indoor' }, { expected_updated_at: timestamp, name: '' },
    { expected_updated_at: timestamp, status: 'offline', reason: 'Closure' },
    { expected_updated_at: timestamp, status: 'Offline' }, { expected_updated_at: timestamp, status: null },
    { expected_updated_at: timestamp, name: 'Court\0name' }, { expected_updated_at: timestamp, surface_type: '\0' },
  ]) assert.ok(courtPatchSchema.validate(invalid, { stripUnknown: true }).error);
});

test('venue lock maps an expired interactive transaction to retryable calendar contention', async () => {
  const error = Object.assign(new Error('Transaction already closed: expired transaction'), { code: 'P2028' });
  await assert.rejects(withVenueCalendarLock({ db: { $transaction: async () => { throw error; } }, venueId: 'venue', edit: true }, () => {}), {
    statusCode: 503, details: { code: 'CALENDAR_BUSY' },
  });
});
