import assert from 'node:assert/strict';
import test from 'node:test';
import { serialTransaction } from '../../src/lib/transaction-pg.js';

test('relation reads, writes and release run in order on one connection only', async () => {
  const events = [];
  const gate = Promise.withResolvers();
  const first = serialTransaction({
    async queryRaw() { events.push('read'); await gate.promise; return 42; },
    async executeRaw() { events.push('write'); return 1; },
    async commit() { events.push('release'); },
  });
  const second = serialTransaction({ async queryRaw() { events.push('independent'); } });
  const work = Promise.all([first.queryRaw(), first.executeRaw(), first.commit()]);
  await second.queryRaw();
  assert.deepEqual(events, ['read', 'independent']);
  gate.resolve();
  assert.deepEqual(await work, [42, 1, undefined]);
  assert.deepEqual(events, ['read', 'independent', 'write', 'release']);
  await assert.rejects(first.rollback(), /closing/);
  await assert.rejects(first.queryRaw(), /closing/);
});

test('query failures propagate and leave savepoint recovery and rollback available', async () => {
  const events = [];
  const failure = new Error('failed statement');
  const tx = serialTransaction({
    async createSavepoint(name) { events.push('save ' + name); },
    async executeRaw() { throw failure; },
    async rollbackToSavepoint(name) { events.push('restore ' + name); },
    async releaseSavepoint(name) { events.push('release ' + name); },
    async rollback() { events.push('rollback'); },
  });
  await tx.createSavepoint('a');
  await assert.rejects(tx.executeRaw(), error => error === failure);
  await Promise.all([tx.rollbackToSavepoint('a'), tx.releaseSavepoint('a'), tx.rollback()]);
  assert.deepEqual(events, ['save a', 'restore a', 'release a', 'rollback']);
});
