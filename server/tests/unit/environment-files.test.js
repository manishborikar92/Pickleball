import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { loadBackendEnvironment } from '../../src/config/load-environment.js';

function fixture(t, contents) {
  const directory = mkdtempSync(join(tmpdir(), 'pickleball-env-test-'));
  const file = join(directory, '.env.local');
  t.after(() => {
    unlinkSync(file);
    rmdirSync(directory);
  });
  writeFileSync(file, contents);
  return file;
}

test('backend local environment fills only missing development variables', (t) => {
  const file = fixture(t, 'NODE_ENV=development\nDATABASE_URL=local-fixture\nLOCAL_ONLY=fixture\nEMPTY_OVERRIDE=local-default\n');
  const env = { DATABASE_URL: 'injected-fixture', EMPTY_OVERRIDE: '' };

  loadBackendEnvironment({ env, file });

  assert.deepEqual(env, {
    NODE_ENV: 'development',
    DATABASE_URL: 'injected-fixture',
    LOCAL_ONLY: 'fixture',
    EMPTY_OVERRIDE: '',
  });
});

test('backend test, staging, and production modes skip local credentials', (t) => {
  const file = fixture(t, 'NODE_ENV=development\nDATABASE_URL=local-fixture\nLOCAL_ONLY=fixture\n');

  for (const NODE_ENV of ['test', 'staging', 'production']) {
    const env = { NODE_ENV, DATABASE_URL: 'injected-fixture' };
    loadBackendEnvironment({ env, file });
    assert.deepEqual(env, { NODE_ENV, DATABASE_URL: 'injected-fixture' });
  }

  const env = { NODE_TEST_CONTEXT: 'child' };
  assert.throws(() => loadBackendEnvironment({ env, file }), /Backend tests require NODE_ENV=test/);
  assert.deepEqual(env, { NODE_TEST_CONTEXT: 'child' });
});

test('missing local file is allowed and cannot activate a non-development mode', (t) => {
  const file = fixture(t, 'NODE_ENV=production\nLOCAL_ONLY=fixture\n');
  const env = {};

  assert.throws(() => loadBackendEnvironment({ env, file }), /Set NODE_ENV=development/);
  assert.deepEqual(env, {});
  assert.doesNotThrow(() => loadBackendEnvironment({ env, file: `${file}.missing` }));
  assert.deepEqual(env, {});
});
