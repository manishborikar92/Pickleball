import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import dotenv from 'dotenv';

const server = fileURLToPath(new URL('../../', import.meta.url));
const web = fileURLToPath(new URL('../../../web/', import.meta.url));
const playwright = createRequire(new URL('../../../web/package.json', import.meta.url)).resolve('@playwright/test/cli');
const args = process.argv.slice(2);
const config = args.find(arg => arg.startsWith('--config='))?.slice('--config='.length)
  ?? (args.includes('--config') ? args[args.indexOf('--config') + 1] : '');
let child;
let interrupted;

function run(entry, args, cwd, env) {
  if (interrupted) return Promise.reject(new Error('Browser test run interrupted'));
  return new Promise((resolve, reject) => {
    child = spawn(process.execPath, [entry, ...args], { cwd, env, stdio: 'inherit' });
    child.once('error', reject);
    child.once('close', (code, signal) => {
      child = undefined;
      if (code === 0 && !interrupted) resolve();
      else reject(new Error(`Test command stopped with ${interrupted ?? signal ?? code}`));
    });
  });
}

function stop(signal) {
  interrupted = signal;
  child?.kill(signal);
}

async function runWithDatabase() {
  const local = dotenv.parse(readFileSync(new URL('../../.env.local', import.meta.url)));
  if (!local.DATABASE_URL) throw new Error('Set DATABASE_URL in server/.env.local before running browser tests');
  const source = new URL(local.DATABASE_URL);
  if (!['localhost', '127.0.0.1', '[::1]'].includes(source.hostname)) {
    throw new Error('Browser tests require local PostgreSQL in server/.env.local');
  }

  const name = `pickleball_e2e_${randomUUID().replaceAll('-', '')}`;
  const connection = new pg.Client({ connectionString: source.href });
  const testUrl = new URL(source);
  testUrl.pathname = `/${name}`;
  const env = {
    ...process.env,
    DATABASE_URL: testUrl.href,
    ADMIN_AUTH_EMAIL_MODE: 'disabled',
    NOTIFICATIONS_TRANSPORT_MODE: 'dry_run',
  };
  const seedEnv = {
    ...env,
    NODE_ENV: 'test',
    ADMIN_BOOTSTRAP_EMAIL: 'browser-bootstrap@example.com',
    ADMIN_BOOTSTRAP_PASSWORD: 'Local-Browser-Fixture-Only!',
  };

  await connection.connect();
  try {
    await connection.query(`CREATE DATABASE "${name}"`);
    try {
      await run('node_modules/prisma/build/index.js', ['migrate', 'deploy'], server, seedEnv);
      await run('prisma/seed.mjs', [], server, seedEnv);
      await run(playwright, ['test', ...args], web, env);
    } finally {
      await connection.query(`DROP DATABASE "${name}" WITH (FORCE)`);
    }
  } finally {
    await connection.end();
  }
}

process.on('SIGINT', stop);
process.on('SIGTERM', stop);
try {
  if (config.endsWith('playwright.public.config.mjs') || args.includes('--list') || args.includes('--help')) {
    await run(playwright, ['test', ...args], web, process.env);
  } else {
    await runWithDatabase();
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
