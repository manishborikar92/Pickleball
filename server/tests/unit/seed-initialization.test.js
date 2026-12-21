import assert from 'node:assert/strict';
import test from 'node:test';
import { Prisma } from '@prisma/client';
import { initializeDatabase } from '../../prisma/seed.mjs';

function mockDatabase({ populated = false } = {}) {
  const calls = [];
  const tx = {
    $queryRaw: async () => { calls.push('lock'); return [{ locked: 1 }]; },
    $executeRaw: async () => { calls.push('read-only'); },
  };
  for (const { name } of Prisma.dmmf.datamodel.models) {
    const key = name[0].toLowerCase() + name.slice(1);
    tx[key] = {
      findFirst: async ({ select }) => {
        calls.push(`read:${key}`);
        assert.equal(Object.keys(select).length, 1);
        return populated && key === 'user' ? { id: 'synthetic-user' } : null;
      },
      findMany: async () => [],
      findUnique: async () => null,
      create: async ({ data }) => { calls.push(`create:${key}`); return { id: `${key}-${calls.length}`, ...data }; },
      createMany: async () => { calls.push(`createMany:${key}`); return { count: 1 }; },
    };
  }
  return { calls, db: { $transaction: async (callback) => callback(tx) } };
}

test('empty seed examines every application model and performs create-only initialization', async () => {
  const { calls, db } = mockDatabase();
  const result = await initializeDatabase(db, { email: 'synthetic@example.com', password: 'Synthetic-Test-Password!' });
  assert.equal(result.initialized, true);
  assert.equal(calls.filter((call) => call.startsWith('read:')).length, 32);
  assert.equal(calls.filter((call) => call === 'create:court').length, 2);
  assert.equal(calls.filter((call) => call === 'create:adminCredential').length, 1);
});

test('partially initialized seed performs read-only validation and reports missing configuration', async () => {
  const { calls, db } = mockDatabase({ populated: true });
  const result = await initializeDatabase(db);
  assert.equal(result.initialized, false);
  assert.ok(result.discrepancies.includes('Launch venue: missing'));
  assert.ok(result.discrepancies.includes('Role super_admin: missing grant manage_venues'));
  assert.ok(calls.includes('read-only'));
  assert.ok(calls.every((call) => !call.startsWith('create')));
});

test('empty seed requires designated bootstrap credentials before writing application rows', async () => {
  const { calls, db } = mockDatabase();
  await assert.rejects(initializeDatabase(db), /approved ADMIN_BOOTSTRAP/);
  assert.ok(calls.every((call) => !call.startsWith('create')));
});
