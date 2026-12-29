import assert from 'node:assert/strict';
import { randomInt, randomUUID } from 'node:crypto';
import test from 'node:test';
import request from 'supertest';
import { createAdminLifecycleFixture, emailLink, testPassword } from '../helpers/admin-lifecycle-fixture.js';
import { AdminEmailDeliveryError } from '../../src/modules/auth/admin-email.js';

const api = '/api/v1';
const newPassword = 'Test-Password-Replacement!';
const changePassword = 'Another-Local-Test-Password!';
const authPath = (name) => `${api}/auth/admin/${name}`;
const accessOf = (response) => response.body.data.access_token;
const cookieOf = (response) => response.headers['set-cookie'][0].split(';')[0];
const passwordBody = (token, password = newPassword) => ({ token, password, password_confirm: password });

test('admin invitation, activation, recovery and forced change enforce the lifecycle on PostgreSQL', async (t) => {
  let now = new Date();
  const fixture = await createAdminLifecycleFixture({ readClock: () => now });
  t.after(fixture.cleanUp);
  const { app, prisma, root, venue, email, deliveries, lifecycle } = fixture;
  const client = request(app);
  const login = (address, password = testPassword) => client.post(authPath('login')).send({ email: address, password });
  const rootLogin = await login(root.email);
  assert.equal(rootLogin.status, 200, JSON.stringify(rootLogin.body));
  const adminEmail = email('invited');
  const invite = ({ address = adminEmail, role = 'manager', venueId = venue.id, access = accessOf(rootLogin), resend = false } = {}) => (
    client.post(authPath('invitations')).auth(access, { type: 'bearer' })
      .send({ email: address, name: 'Invited Admin', role, venue_id: venueId, resend })
  );

  const [first, second] = await Promise.all([invite(), invite()]);
  assert.deepEqual([first.status, second.status].sort(), [200, 201], JSON.stringify([first.body, second.body]));
  assert.equal(first.body.data.user_id, second.body.data.user_id);
  assert.equal(first.body.data.status, 'invited');
  assert.equal((await invite({ venueId: randomUUID() })).status, 403);
  assert.equal((await invite({ role: 'super_admin' })).status, 409);
  assert.equal((await login(adminEmail)).body.data.code, 'ACCOUNT_NOT_ACTIVATED');
  await lifecycle.dispatch();
  assert.equal(deliveries.length, 1);
  const activation = emailLink(deliveries[0].payload);
  assert.equal(activation.pathname, '/admin/activate');
  assert.equal(activation.origin, 'https://frontend.example.com');
  const raw = activation.searchParams.get('token');
  const credential = await prisma.adminCredential.findUnique({ where: { email: adminEmail }, include: { lifecycleTokens: true } });
  assert.equal(credential.passwordHash, null);
  assert.equal(credential.lifecycleTokens[0].expiresAt - credential.lifecycleTokens[0].createdAt, 72 * 3600000);
  assert.equal(credential.lifecycleTokens[0].digest.length, 64);
  assert.ok(!JSON.stringify(credential).includes(raw));
  assert.equal((await client.post(authPath('reset-password')).send(passwordBody(raw))).body.data.code, 'INVALID_RESET_TOKEN');
  assert.equal((await client.post(authPath('activate')).send({ ...passwordBody(raw), password_confirm: 'mismatch' })).body.data.code, 'PASSWORD_MISMATCH');
  assert.equal((await client.post(authPath('activate')).send(passwordBody(raw, '😀'.repeat(19)))).body.data.code, 'PASSWORD_TOO_WEAK');

  now = new Date(now.getTime() + 6 * 60000);
  assert.equal((await invite({ resend: true })).status, 202);
  await lifecycle.dispatch();
  const replacement = emailLink(deliveries[1].payload).searchParams.get('token');
  assert.equal((await client.post(authPath('activate')).send(passwordBody(raw))).body.data.code, 'INVALID_ACTIVATION_TOKEN');
  const activations = await Promise.all([
    client.post(authPath('activate')).send(passwordBody(replacement)),
    client.post(authPath('activate')).send(passwordBody(replacement)),
  ]);
  assert.deepEqual(activations.map((response) => response.status).sort(), [200, 400]);
  assert.equal(activations.find(({ status }) => status === 200).body.data.next_step, 'admin_login');
  assert.equal(activations.find(({ status }) => status === 400).body.data.code, 'INVALID_ACTIVATION_TOKEN');
  assert.equal((await invite()).status, 409);

  const loginResult = await login(adminEmail, newPassword);
  assert.equal(loginResult.status, 200);
  assert.equal((await invite({ address: email('unauthorized'), access: accessOf(loginResult) })).status, 403);
  now = new Date(now.getTime() + 1);
  const recoveryRequestedAt = now;
  const forgotten = await Promise.all([email('unknown'), adminEmail, adminEmail].map((address) => (
    client.post(authPath('forgot-password')).send({ email: address })
  )));
  assert.ok(forgotten.every(({ status }) => status === 200));
  assert.deepEqual(forgotten[0].body, forgotten[1].body);
  assert.deepEqual(forgotten[1].body, forgotten[2].body);
  await lifecycle.dispatch();
  assert.equal(deliveries.length, 3);
  const cancelled = await prisma.adminAuthEmail.findMany({
    where: { createdAt: recoveryRequestedAt, tokenId: null, status: 'cancelled' }, select: { id: true },
  });
  assert.equal(cancelled.length, 1);
  t.after(() => prisma.adminAuthEmail.delete({ where: { id: cancelled[0].id } }));
  const reset = emailLink(deliveries[2].payload);
  assert.equal(reset.pathname, '/admin/reset-password');
  const resetToken = reset.searchParams.get('token');
  const resetRecord = await prisma.adminLifecycleToken.findFirstOrThrow({
    where: { credentialId: credential.id, purpose: 'password_reset' },
  });
  assert.equal(resetRecord.expiresAt - resetRecord.createdAt, 3600000);
  assert.equal((await client.post(authPath('activate')).send(passwordBody(resetToken))).body.data.code, 'INVALID_ACTIVATION_TOKEN');

  now = resetRecord.expiresAt;
  assert.equal((await client.post(authPath('reset-password')).send(passwordBody(resetToken))).body.data.code, 'INVALID_RESET_TOKEN');
  assert.equal((await client.post(authPath('forgot-password')).send({ email: adminEmail })).status, 200);
  await lifecycle.dispatch();
  const secondResetToken = emailLink(deliveries[3].payload).searchParams.get('token');
  const [, , resetResult, replay] = await Promise.all([
    login(adminEmail, newPassword),
    client.post(`${api}/auth/refresh`).set('Cookie', cookieOf(loginResult)),
    client.post(authPath('reset-password')).send(passwordBody(secondResetToken, changePassword)),
    client.post(authPath('reset-password')).send(passwordBody(secondResetToken, changePassword)),
  ]);
  assert.deepEqual([resetResult.status, replay.status].sort(), [200, 400]);
  assert.equal((await prisma.authSession.count({ where: { userId: credential.userId, status: 'active' } })), 0);
  assert.equal((await prisma.refreshToken.count({ where: { userId: credential.userId, revokedAt: null } })), 0);
  assert.equal((await client.get(`${api}/users/me`).auth(accessOf(loginResult), { type: 'bearer' })).status, 401);

  await prisma.adminCredential.update({ where: { id: credential.id }, data: { forcePasswordChange: true } });
  const forced = await login(adminEmail, changePassword);
  assert.equal(forced.status, 200);
  assert.equal(forced.body.data.next_step, 'force_password_change');
  const bearer = { type: 'bearer' };
  const profile = await client.get(`${api}/users/me`).auth(accessOf(forced), bearer);
  assert.equal(profile.status, 200, JSON.stringify(profile.body));
  assert.equal(profile.body.data.force_password_change, true, JSON.stringify(profile.body));
  const denied = await client.patch(`${api}/users/me`).auth(accessOf(forced), bearer).send({ name: 'Blocked Update' });
  assert.equal(denied.status, 403);
  assert.equal(denied.body.data.code, 'FORCE_PASSWORD_CHANGE_REQUIRED');
  assert.equal((await client.post(`${api}/admin/venues/${venue.id}/payments/${randomUUID()}/refunds`).auth(accessOf(forced), bearer).send({ amount: 100 })).body.data.code,
    'FORCE_PASSWORD_CHANGE_REQUIRED');
  const renewed = await client.post(`${api}/auth/refresh`).set('Cookie', cookieOf(forced));
  assert.equal(renewed.body.data.next_step, 'force_password_change');
  const change = (current) => client.post(authPath('change-password')).auth(accessOf(renewed), bearer).send({
    current_password: current, new_password: testPassword, new_password_confirm: testPassword,
  });
  assert.equal((await change(newPassword)).body.data.code, 'INVALID_CURRENT_PASSWORD');
  const changed = await change(changePassword);
  assert.equal(changed.status, 200, JSON.stringify(changed.body));
  assert.equal((await client.get(`${api}/users/me`).auth(accessOf(renewed), bearer)).status, 401);
  const restored = await client.patch(`${api}/users/me`).auth(accessOf(changed), bearer).send({ name: 'Allowed Update' });
  assert.equal(restored.status, 200);
  assert.equal(restored.body.data.force_password_change, false);
  assert.equal((await client.post(`${api}/auth/logout-all`).auth(accessOf(changed), bearer)).status, 200);
  assert.equal((await client.post(`${api}/auth/refresh`).set('Cookie', cookieOf(changed))).status, 401);
});

test('email retry reuses the same message and revoked or expired invitations cannot activate', async (t) => {
  let now = new Date();
  let attempts = 0;
  const fixture = await createAdminLifecycleFixture({
    readClock: () => now,
    send: async () => {
      if (++attempts === 1) throw new AdminEmailDeliveryError({ retryable: true, status: 503 });
    },
  });
  t.after(fixture.cleanUp);
  const { app, root, venue, email, deliveries, lifecycle, prisma } = fixture;
  const client = request(app);
  const login = await client.post(authPath('login')).send({ email: root.email, password: root.password });
  assert.equal((await client.post(authPath('invitations')).auth(accessOf(login), { type: 'bearer' })
    .send({ email: email('retry'), name: 'Retry Test', venue_id: venue.id, role: 'staff' })).status, 201);
  await lifecycle.dispatch();
  now = new Date(now.getTime() + 2 * 60000);
  await lifecycle.dispatch();
  assert.equal(deliveries.length, 2);
  assert.deepEqual(deliveries[0], deliveries[1]);
  const job = await prisma.adminAuthEmail.findUniqueOrThrow({ where: { id: deliveries[0].id } });
  assert.equal(job.status, 'accepted');
  assert.equal(job.payload, null);
  now = new Date(now.getTime() + 72 * 3600000);
  const expired = await client.post(authPath('activate')).send(passwordBody(emailLink(deliveries[0].payload).searchParams.get('token')));
  assert.equal(expired.status, 400);
  assert.equal(expired.body.data.code, 'INVALID_ACTIVATION_TOKEN');
});

test('a linked customer OTP session cannot exercise the identity’s venue roles or change an admin password', async (t) => {
  const fixture = await createAdminLifecycleFixture();
  t.after(fixture.cleanUp);
  const { app, prisma, root, venue } = fixture;
  const phone = `+919${randomInt(100000000, 999999999)}`;
  await prisma.user.update({ where: { id: root.userId }, data: { phone, isPhoneVerified: true } });
  t.after(() => prisma.otpRequest.deleteMany({ where: { phone } }));
  const client = request(app);
  assert.equal((await client.post(`${api}/auth/otp/send`).send({ phone })).status, 200);
  const verified = await client.post(`${api}/auth/otp/verify`).send({ phone, otp: '123456' });
  assert.equal(verified.status, 200, JSON.stringify(verified.body));
  assert.equal(verified.body.data.user.role, 'customer');
  assert.deepEqual(verified.body.data.user.permissions, ['view_own_bookings']);
  assert.equal(verified.body.data.next_step, 'resume_booking');
  const bearer = { type: 'bearer' };
  const me = await client.get(`${api}/users/me`).auth(accessOf(verified), bearer);
  assert.equal(me.body.data.role, 'customer');
  assert.deepEqual(me.body.data.venue_roles, []);
  const refreshed = await client.post(`${api}/auth/refresh`).set('Cookie', cookieOf(verified));
  assert.equal(refreshed.body.data.user.role, 'customer');
  for (const [method, path] of [
    ['get', `${api}/admin/venues/${venue.id}/notification-settings`],
    ['post', `${api}/admin/venues/${venue.id}/payments/${randomUUID()}/refunds`],
    ['post', authPath('invitations')],
    ['post', authPath('change-password')],
  ]) {
    const response = await client[method](path).auth(accessOf(refreshed), bearer);
    assert.equal(response.status, 403);
    assert.equal(response.body.data.code, 'ADMIN_SESSION_REQUIRED');
  }
});
