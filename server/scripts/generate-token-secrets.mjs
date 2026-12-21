/* eslint-disable no-console */
import { randomBytes } from 'node:crypto';

const args = process.argv.slice(2);
if (args.includes('--help') || args.includes('-h')) {
  console.log('Usage: node scripts/generate-token-secrets.mjs [--check]\nGenerate the access JWT secret and independent admin email outbox key. --check reports configuration validity without displaying secret values.');
} else if (args.includes('--check')) {
  let values;
  try {
    await import('../src/config/load-environment.js');
    values = process.env;
  } catch {
    console.error('Unable to load backend environment configuration.');
    process.exitCode = 1;
  }
  if (values) {
    const accessValid = typeof values.JWT_ACCESS_SECRET === 'string' && values.JWT_ACCESS_SECRET.length >= 32 && values.JWT_ACCESS_SECRET !== 'development-access-secret-change-before-production';
    const outboxValid = typeof values.ADMIN_AUTH_OUTBOX_KEY === 'string' && /^[a-f0-9]{64}$/i.test(values.ADMIN_AUTH_OUTBOX_KEY);
    console.log(`JWT_ACCESS_SECRET: ${accessValid ? 'configured' : 'missing or weak'}`);
    console.log(`ADMIN_AUTH_OUTBOX_KEY: ${outboxValid ? 'configured' : 'missing or invalid'}`);
    if (!accessValid || !outboxValid) process.exitCode = 1;
  }
} else if (args.length === 0) {
  console.log(`JWT_ACCESS_SECRET=${randomBytes(64).toString('base64url')}`);
  console.log(`ADMIN_AUTH_OUTBOX_KEY=${randomBytes(32).toString('hex')}`);
} else {
  console.error('Unknown option. Use --help for supported commands.');
  process.exitCode = 1;
}
