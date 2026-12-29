import { readFileSync } from 'node:fs';
import dotenv from 'dotenv';

const localEnvFile = new URL('../../.env.local', import.meta.url);

export function loadBackendEnvironment({ env = process.env, file = localEnvFile } = {}) {
  if (env.NODE_TEST_CONTEXT) env.NODE_ENV ??= 'test';
  if (env.NODE_TEST_CONTEXT && env.NODE_ENV !== 'test') {
    throw new Error('Backend tests require NODE_ENV=test');
  }
  const mode = env.NODE_ENV ?? 'development';
  if (mode !== 'development' && mode !== 'test') return;

  let values;
  try {
    values = dotenv.parse(readFileSync(file));
  } catch (error) {
    if (error.code === 'ENOENT') return;
    throw new Error('Unable to read the backend local environment file.', { cause: error });
  }

  if (Object.hasOwn(values, 'NODE_ENV') && values.NODE_ENV !== 'development') {
    throw new Error('Set NODE_ENV=development in the backend local environment file. Select staging or production through the process environment.');
  }

  // Automated tests use the local database without loading provider credentials.
  if (mode === 'test') {
    if (values.DATABASE_URL !== undefined) env.DATABASE_URL ??= values.DATABASE_URL;
    return;
  }

  for (const [key, value] of Object.entries(values)) {
    if (env[key] === undefined) env[key] = value;
  }
}

// Runtime, Prisma and tooling import this module before reading process.env.
loadBackendEnvironment();
