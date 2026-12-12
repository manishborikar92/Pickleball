import assert from 'node:assert/strict';
import test from 'node:test';
import { buildAdminEmail, createAdminEmailCipher, createResendTransport } from '../../src/modules/auth/admin-email.js';
import { ApiResponse } from '../../src/utils/api-response.js';

test('admin outbox encryption authenticates the job and keeps the email and secret link out of stored plaintext', () => {
  const cipher = createAdminEmailCipher('42'.repeat(32));
  const payload = { email: 'local@example.com', link: 'https://frontend.example.com/admin/activate?token=secret' };
  const stored = cipher.seal('expected-job', payload);
  assert.ok(!stored.includes('local@example.com') && !stored.includes('secret'));
  assert.notEqual(stored, cipher.seal('expected-job', payload));
  assert.deepEqual(cipher.open('expected-job', stored), payload);
  assert.throws(() => cipher.open('different-job', stored));
  assert.equal(cipher.recipientKey(payload.email, 1), cipher.recipientKey(payload.email, 1));
  assert.notEqual(cipher.recipientKey(payload.email, 1), cipher.recipientKey(payload.email, 2));
});

test('Resend receives immutable email content and idempotency headers, with sanitized provider failures', async () => {
  const requests = [];
  let status = 429;
  const transport = createResendTransport({
    apiKey: 'fake-resend-test-key',
    fetchImpl: async (url, options) => {
      requests.push({ url, options });
      return new Response('provider body may contain sensitive data', { status });
    },
  });
  const payload = buildAdminEmail({
    config: { from: 'admin@example.com', origin: 'https://frontend.example.com' },
    email: 'local@example.com', purpose: 'password_reset', rawToken: 'a'.repeat(43),
  });
  await assert.rejects(transport.send(payload, 'test-job'), (error) =>
    error.retryable && error.status === 429 && error.message === 'Admin email provider request failed');
  status = 400;
  await assert.rejects(transport.send(payload, 'test-job'), (error) => !error.retryable && error.status === 400);
  assert.ok(requests.every(({ url, options }) => url === 'https://api.resend.com/emails'
    && options.headers['Idempotency-Key'] === 'admin-auth/test-job' && options.redirect === 'error'));
  assert.equal(requests[0].options.body, requests[1].options.body);
  assert.match(JSON.parse(requests[0].options.body).text, /https:\/\/frontend.example.com\/admin\/reset-password\?token=/);
});

test('the API serializer exposes force status and strips actual secrets', () => {
  assert.deepEqual(ApiResponse.success({
    force_password_change: true, password_hash: 'secret', password_reset_token: 'secret',
  }).data, { force_password_change: true });
});
