import assert from 'node:assert/strict';
import { mkdtempSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { buildConfig } from '../../src/config/env.js';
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

test('backend tests load only the local database URL and keep explicit overrides', (t) => {
  const file = fixture(t, 'NODE_ENV=development\nDATABASE_URL=local-fixture\nRAZORPAY_KEY_SECRET=unused-fixture\n');
  const env = { NODE_TEST_CONTEXT: 'child' };
  loadBackendEnvironment({ env, file });
  assert.deepEqual(env, { NODE_TEST_CONTEXT: 'child', NODE_ENV: 'test', DATABASE_URL: 'local-fixture' });

  const override = { NODE_ENV: 'test', DATABASE_URL: 'injected-fixture' };
  loadBackendEnvironment({ env: override, file });
  assert.deepEqual(override, { NODE_ENV: 'test', DATABASE_URL: 'injected-fixture' });
  assert.throws(
    () => loadBackendEnvironment({ env: { NODE_TEST_CONTEXT: 'child', NODE_ENV: 'production' }, file }),
    /Backend tests require NODE_ENV=test/,
  );
});

test('backend staging and production modes skip local credentials', (t) => {
  const file = fixture(t, 'NODE_ENV=development\nDATABASE_URL=local-fixture\nLOCAL_ONLY=fixture\n');

  for (const NODE_ENV of ['staging', 'production']) {
    const env = { NODE_ENV, DATABASE_URL: 'injected-fixture' };
    loadBackendEnvironment({ env, file });
    assert.deepEqual(env, { NODE_ENV, DATABASE_URL: 'injected-fixture' });
  }

});

test('environment validation names invalid fields without including their values', (t) => {
  for (const key of ['DATABASE_URL', 'RAZORPAY_KEY_ID']) {
    const original = process.env[key];
    const restore = () => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    };
    t.after(restore);
    process.env[key] = 'invalid-configuration-fixture';
    assert.throws(() => buildConfig(), { message: `Invalid environment configuration: ${key} is invalid` });
    restore();
  }
});

test('missing local file is allowed and cannot activate a non-development mode', (t) => {
  const file = fixture(t, 'NODE_ENV=production\nLOCAL_ONLY=fixture\n');
  const env = {};

  assert.throws(() => loadBackendEnvironment({ env, file }), /Set NODE_ENV=development/);
  assert.deepEqual(env, {});
  assert.doesNotThrow(() => loadBackendEnvironment({ env, file: `${file}.missing` }));
  assert.deepEqual(env, {});
});
