import assert from 'node:assert/strict';
import test from 'node:test';

import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createPasswordHash, hashRefreshToken } from '../../src/modules/auth/auth.utils.js';
import { Permissions } from '../../src/shared/auth-constants.js';

const baseConfig = {
  auth: {
    accessTokenSecret: 'access-secret-with-at-least-32-characters',
    accessTokenTtlSeconds: 900,
    refreshTokenTtlSeconds: 60 * 60 * 24 * 30,
    issuer: 'baseline-api',
    audience: 'baseline-web',
  },
  otp: {
    mode: 'sandbox',
    testCode: '123456',
    ttlSeconds: 300,
  },
  isProduction: false,
};

const fixedNow = new Date('2026-06-02T00:00:00.000Z');
let idCounter = 0;
const nextId = (prefix) => `${prefix}-${++idCounter}`;

function createMemoryRepository(clock = () => fixedNow) {
  const users = new Map();
  const otps = [];
  const sessions = new Map();
  const refreshTokens = new Map();
  const adminCredentials = new Map();
  const authContexts = new Map();

  return {
    data: { users, otps, sessions, refreshTokens, adminCredentials, authContexts },
    async createOtpRequest(record) {
      const saved = { id: nextId('otp'), createdAt: clock(), ...record };
      otps.push(saved);
      return saved;
    },
    async findLatestCustomerOtp({ phone }) {
      return [...otps].reverse().find((otp) => otp.phone === phone && otp.purpose === 'customer_login') || null;
    },
    async markOtpAttempt({ id, verifiedAt = null }) {
      const otp = otps.find((item) => item.id === id);
      otp.attemptCount += 1;
      otp.verifiedAt = verifiedAt;
      return otp;
    },
    async findOrCreateUserByPhone({ phone }) {
      if (users.has(phone)) {
        return { user: users.get(phone), isNewUser: false };
      }
      const user = {
        id: nextId('user'),
        phone,
        name: null,
        isPhoneVerified: true,
      };
      users.set(phone, user);
      return { user, isNewUser: true };
    },
    async findAdminCredentialByEmail({ email }) {
      return adminCredentials.get(email.toLowerCase()) || null;
    },
    async recordAdminLoginFailure({ id }) {
      const credential = [...adminCredentials.values()].find((item) => item.id === id);
      credential.failedLoginAttempts += 1;
      return credential;
    },
    async recordAdminLoginSuccess({ id, ipAddress }) {
      const credential = [...adminCredentials.values()].find((item) => item.id === id);
      credential.failedLoginAttempts = 0;
      credential.lastLoginIp = ipAddress;
      credential.lastLoginAt = fixedNow;
      return credential;
    },
    async unlockAdminCredential(id) {
      const credential = [...adminCredentials.values()].find((item) => item.id === id);
      credential.failedLoginAttempts = 0;
      credential.lockedUntil = null;
      credential.status = 'active';
      return credential;
    },
    async withPhoneLock(_phone, work) { return work(this); },
    async withUserLock(_userId, work) {
      return work(this);
    },
    async createSessionWithRefreshToken({ session: record, refreshToken }) {
      const session = {
        id: nextId('session'),
        status: 'active',
        ...record,
      };
      const token = {
        id: nextId('refresh'), revokedAt: null, sessionId: session.id, userId: record.userId, ...refreshToken,
      };
      refreshTokens.set(token.id, token);
      sessions.set(session.id, session);
      return { ...session, refreshTokens: [token] };
    },
    async rotateRefreshToken({ currentTokenId, nextToken }) {
      const current = refreshTokens.get(currentTokenId);
      if (current.revokedAt) {
        throw new Error('TOKEN_ALREADY_ROTATED');
      }
      current.revokedAt = fixedNow;
      const created = { id: nextId('refresh'), revokedAt: null, ...nextToken };
      refreshTokens.set(created.id, created);
      current.replacedByTokenId = created.id;
      return created;
    },
    async findRefreshTokenByHash(tokenHash) {
      const token = [...refreshTokens.values()].find((item) => item.tokenHash === tokenHash) || null;
      if (!token) return null;
      const session = sessions.get(token.sessionId);
      return {
        ...token,
        session,
      };
    },
    async revokeSession({ sessionId, reason }) {
      const session = sessions.get(sessionId);
      session.status = 'revoked';
      session.revokedAt = fixedNow;
      session.revokeReason = reason;
      for (const token of refreshTokens.values()) {
        if (token.sessionId === sessionId && !token.revokedAt) token.revokedAt = fixedNow;
      }
      return session;
    },
    async revokeAllUserSessions({ userId, reason }) {
      for (const session of sessions.values()) {
        if (session.userId === userId) {
          session.status = 'revoked';
          session.revokedAt = fixedNow;
          session.revokeReason = reason;
        }
      }
    },
    async getUserAuthContext(userId) {
      const adminCredential = [...adminCredentials.values()].find((item) => item.user.id === userId);
      const user = [...users.values()].find((item) => item.id === userId)
        || (adminCredential && { ...adminCredential.user, adminCredential });
      const context = authContexts.get(userId);
      if (context) {
        return { user, ...context };
      }
      return {
        user,
        role: 'customer',
        permissions: [Permissions.VIEW_OWN_BOOKINGS],
      };
    },
    async hasVenuePermission({ userId, _venueId, permissionKey }) {
      const user = [...users.values()].find((item) => item.id === userId);
      if (!user) return false;
      return user.permissions?.includes(permissionKey) || false;
    },
  };
}

test('sendCustomerOtp stores a hashed sandbox OTP and dispatches provider send', async () => {
  const repository = createMemoryRepository();
  const sent = [];
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async (payload) => sent.push(payload) },
    config: baseConfig,
    clock: () => fixedNow,
  });

  const result = await service.sendCustomerOtp({
    phone: '98765 43210',
    ipAddress: '127.0.0.1',
  });

  assert.equal(result.phone, '+919876543210');
  assert.equal(result.expiresInSeconds, 300);
  assert.equal(result.resendAfterSeconds, 30);
  assert.equal(result.sandboxOtp, '123456');
  assert.equal(sent[0].phone, '+919876543210');
  assert.equal(sent[0].code, '123456');
  assert.equal(repository.data.otps[0].otpHash.includes('123456'), false);
});

test('verifyCustomerOtp creates user, session, access token, and refresh token', async () => {
  const repository = createMemoryRepository();
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
    randomBytes: () => Buffer.alloc(32, 9),
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });
  const result = await service.verifyCustomerOtp({
    phone: '+919876543210',
    otp: '123456',
    ipAddress: '127.0.0.1',
    userAgent: 'node-test',
  });

  assert.equal(result.user.phone, '+919876543210');
  assert.equal(result.user.role, 'customer');
  assert.deepEqual(result.user.permissions, [Permissions.VIEW_OWN_BOOKINGS]);
  assert.equal(result.user.onboarding_complete, false);
  assert.equal(result.next_step, 'complete_onboarding');
  assert.equal(result.access_token.split('.').length, 3);
  assert.equal(result.refreshToken.raw.length > 40, true);
  assert.equal(repository.data.sessions.size, 1);
});

test('verifyCustomerOtp keeps a named customer incomplete until onboarding is completed', async () => {
  const repository = createMemoryRepository();
  repository.data.users.set('+919876543210', {
    id: 'user-without-completion-1',
    phone: '+919876543210',
    name: 'Asha Mehta',
    onboardingCompletedAt: null,
    isPhoneVerified: true,
  });
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
    randomBytes: () => Buffer.alloc(32, 8),
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });
  const result = await service.verifyCustomerOtp({ phone: '+919876543210', otp: '123456' });

  assert.equal(result.user.onboarding_complete, false);
  assert.equal(result.next_step, 'complete_onboarding');
});

test('refreshSession rotates refresh token and revokes the used token', async () => {
  const repository = createMemoryRepository();
  let bytesValue = 1;
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
    randomBytes: () => Buffer.alloc(32, bytesValue++),
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });
  const verified = await service.verifyCustomerOtp({ phone: '+919876543210', otp: '123456' });

  const refreshed = await service.refreshSession({ refreshToken: verified.refreshToken.raw });
  const oldToken = await repository.findRefreshTokenByHash(hashRefreshToken(verified.refreshToken.raw));

  assert.equal(refreshed.access_token.split('.').length, 3);
  assert.equal(refreshed.user.role, 'customer');
  assert.deepEqual(refreshed.user.permissions, [Permissions.VIEW_OWN_BOOKINGS]);
  assert.notEqual(refreshed.refreshToken.raw, verified.refreshToken.raw);
  assert.notEqual(oldToken.revokedAt, null);
});

test('loginAdmin issues token pair for an active admin credential', async () => {
  const repository = createMemoryRepository();
  const adminUser = {
    id: 'admin-user-1',
    phone: '+919999999999',
    name: 'Ravi Kumar',
    isPhoneVerified: true,
  };
  repository.data.adminCredentials.set('manager@baselinearena.in', {
    id: 'admin-credential-1',
    email: 'manager@baselinearena.in',
    passwordHash: await createPasswordHash('SecurePass123!'),
    status: 'active',
    forcePasswordChange: false,
    failedLoginAttempts: 0,
    user: adminUser,
    role: 'manager',
    permissions: ['manage_bookings'],
  });

  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
    randomBytes: () => Buffer.alloc(32, 7),
  });

  const result = await service.loginAdmin({
    email: 'Manager@BaselineArena.IN',
    password: 'SecurePass123!',
    ipAddress: '127.0.0.1',
    userAgent: 'node-test',
  });

  assert.equal(result.user.email, 'manager@baselinearena.in');
  assert.equal(result.user.role, 'manager');
  assert.deepEqual(result.user.permissions, ['manage_bookings']);
  assert.equal(result.next_step, 'admin_dashboard');
  assert.equal(result.access_token.split('.').length, 3);
  assert.equal(repository.data.sessions.size, 1);
});

test('refreshSession preserves the admin role and permissions', async () => {
  const repository = createMemoryRepository();
  const adminUser = {
    id: 'admin-user-refresh-1',
    phone: '+919999999999',
    name: 'Ravi Kumar',
    isPhoneVerified: true,
  };
  const permissions = ['manage_bookings'];
  repository.data.authContexts.set(adminUser.id, { role: 'manager', permissions });
  repository.data.adminCredentials.set('manager-refresh@baselinearena.in', {
    id: 'admin-credential-refresh-1',
    email: 'manager-refresh@baselinearena.in',
    passwordHash: await createPasswordHash('SecurePass123!'),
    status: 'active',
    forcePasswordChange: false,
    failedLoginAttempts: 0,
    user: adminUser,
    role: 'manager',
    permissions,
  });

  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
    randomBytes: () => Buffer.alloc(32, 6),
  });

  const login = await service.loginAdmin({
    email: 'manager-refresh@baselinearena.in',
    password: 'SecurePass123!',
  });
  const refreshed = await service.refreshSession({ refreshToken: login.refreshToken.raw });

  assert.equal(refreshed.user.role, 'manager');
  assert.deepEqual(refreshed.user.permissions, permissions);
});

test('sendCustomerOtp enforces the 30-second cooldown before dispatching another code', async () => {
  let mockTime = new Date('2026-06-02T00:00:00.000Z');
  const repository = createMemoryRepository(() => mockTime);
  const sent = [];
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async (payload) => sent.push(payload) },
    config: baseConfig,
    clock: () => mockTime,
  });

  // First request should succeed
  await service.sendCustomerOtp({ phone: '+919876543210' });

  // Second request immediately after should fail
  await assert.rejects(
    () => service.sendCustomerOtp({ phone: '+919876543210' }),
    (error) => error.statusCode === 400 && error.details.code === 'OTP_COOLDOWN'
      && error.details.retry_after_seconds === 30,
  );

  // One millisecond before expiry must still fail.
  mockTime = new Date(mockTime.getTime() + 29999);
  await assert.rejects(
    () => service.sendCustomerOtp({ phone: '+919876543210' }),
    (error) => error.details.retry_after_seconds === 1,
  );

  assert.equal(sent.length, 1);
  mockTime = new Date(mockTime.getTime() + 1);
  const result = await service.sendCustomerOtp({ phone: '+919876543210' });
  assert.equal(result.phone, '+919876543210');
  assert.equal(result.resendAfterSeconds, 30);
  assert.equal(sent.length, 2);
});

test('only the newest OTP is eligible and a consumed resend cannot expose an older code', async () => {
  let now = new Date(fixedNow);
  const repository = createMemoryRepository(() => now);
  const config = { ...baseConfig, otp: { ...baseConfig.otp, mode: 'test', maxAttempts: 5 } };
  const service = createAuthService({ repository, config, clock: () => now, otpProvider: { sendOtp: async () => {} } });
  const phone = '+919876543210';

  await service.sendCustomerOtp({ phone });
  now = new Date(now.getTime() + 30000);
  config.otp.testCode = '654321';
  await service.sendCustomerOtp({ phone });
  await assert.rejects(service.verifyCustomerOtp({ phone, otp: '123456' }), (error) => error.details.code === 'OTP_INVALID');
  await service.verifyCustomerOtp({ phone, otp: '654321' });
  for (const otp of ['123456', '654321']) {
    await assert.rejects(service.verifyCustomerOtp({ phone, otp }), (error) => error.details.code === 'OTP_EXPIRED');
  }
  assert.equal(repository.data.sessions.size, 1);
  assert.equal(repository.data.otps[0].attemptCount, 0);
  assert.equal(repository.data.otps[1].attemptCount, 2);
});

test('OTP expiration is enforced at its exact deadline', async () => {
  let now = new Date(fixedNow);
  const repository = createMemoryRepository(() => now);
  const service = createAuthService({
    repository, config: baseConfig, clock: () => now, otpProvider: { sendOtp: async () => {} },
  });
  const phone = '+919876543210';
  await service.sendCustomerOtp({ phone });
  now = new Date(now.getTime() + baseConfig.otp.ttlSeconds * 1000);
  await assert.rejects(service.verifyCustomerOtp({ phone, otp: '123456' }), (error) => error.details.code === 'OTP_EXPIRED');
  assert.equal(repository.data.sessions.size, 0);
  assert.equal(repository.data.otps[0].attemptCount, 0);
});

test('delivery failure retains cooldown and permits recovery with a fresh code after it expires', async () => {
  let now = new Date(fixedNow);
  const repository = createMemoryRepository(() => now);
  let calls = 0;
  const service = createAuthService({
    repository, config: baseConfig, clock: () => now,
    otpProvider: { async sendOtp() { if (++calls === 1) throw new Error('delivery failed'); } },
  });
  const phone = '+919876543210';
  await assert.rejects(service.sendCustomerOtp({ phone }), /delivery failed/);
  await assert.rejects(service.sendCustomerOtp({ phone }), (error) => error.details.code === 'OTP_COOLDOWN');
  assert.equal(calls, 1);
  now = new Date(now.getTime() + 30000);
  await service.sendCustomerOtp({ phone });
  assert.equal(calls, 2);
  assert.equal(repository.data.otps.length, 2);
});

test('loginAdmin fails closed when the credential has no non-customer role assignment', async () => {
  const repository = createMemoryRepository();
  const adminUser = {
    id: 'admin-user-without-role',
    phone: '+919999999999',
    name: 'Unassigned Admin',
  };
  repository.data.adminCredentials.set('unassigned@baselinearena.in', {
    id: 'admin-credential-without-role',
    email: 'unassigned@baselinearena.in',
    passwordHash: await createPasswordHash('SecurePass123!'),
    status: 'active',
    forcePasswordChange: false,
    failedLoginAttempts: 0,
    user: adminUser,
    role: 'customer',
    permissions: [Permissions.VIEW_OWN_BOOKINGS],
  });

  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
  });

  await assert.rejects(
    () => service.loginAdmin({
      email: 'unassigned@baselinearena.in',
      password: 'SecurePass123!',
    }),
    (error) => error.statusCode === 403 && /role assignment/i.test(error.message),
  );
});

test('verifyCustomerOtp blocks verification after maxAttempts limit is reached', async () => {
  const repository = createMemoryRepository();
  const testConfig = {
    ...baseConfig,
    otp: {
      ...baseConfig.otp,
      maxAttempts: 3,
    },
  };

  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: testConfig,
    clock: () => fixedNow,
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });

  // Attempt 1: Failed
  await assert.rejects(
    () => service.verifyCustomerOtp({ phone: '+919876543210', otp: '000000' }),
    /Invalid OTP/
  );

  // Attempt 2: Failed
  await assert.rejects(
    () => service.verifyCustomerOtp({ phone: '+919876543210', otp: '000000' }),
    /Invalid OTP/
  );

  // Attempt 3: Failed
  await assert.rejects(
    () => service.verifyCustomerOtp({ phone: '+919876543210', otp: '000000' }),
    /Invalid OTP/
  );

  // Attempt 4: Should be blocked by attempt count check
  await assert.rejects(
    () => service.verifyCustomerOtp({ phone: '+919876543210', otp: '123456' }),
    (error) => error.statusCode === 400 && error.details.code === 'OTP_ATTEMPTS_EXCEEDED'
  );
});

test('loginAdmin automatically unlocks and resets attempts if lock has expired', async () => {
  const repository = createMemoryRepository();
  const adminUser = {
    id: 'admin-user-1',
    phone: '+919999999999',
    name: 'Ravi Kumar',
    isPhoneVerified: true,
  };

  const pastLockTime = new Date(fixedNow.getTime() - 60000);
  repository.data.adminCredentials.set('manager@baselinearena.in', {
    id: 'admin-credential-1',
    email: 'manager@baselinearena.in',
    passwordHash: await createPasswordHash('SecurePass123!'),
    status: 'locked',
    forcePasswordChange: false,
    failedLoginAttempts: 10,
    lockedUntil: pastLockTime,
    user: adminUser,
    role: 'manager',
    permissions: ['manage_bookings'],
  });

  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
    randomBytes: () => Buffer.alloc(32, 7),
  });

  const result = await service.loginAdmin({
    email: 'manager@baselinearena.in',
    password: 'SecurePass123!',
    ipAddress: '127.0.0.1',
    userAgent: 'node-test',
  });

  assert.equal(result.user.email, 'manager@baselinearena.in');

  const cred = repository.data.adminCredentials.get('manager@baselinearena.in');
  assert.equal(cred.status, 'active');
  assert.equal(cred.failedLoginAttempts, 0);
  assert.equal(cred.lockedUntil, null);
});

test('refreshSession allows concurrent refresh requests inside grace window', async () => {
  const repository = createMemoryRepository();
  let time = new Date('2026-06-02T00:00:00.000Z');
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => time,
    randomBytes: () => Buffer.alloc(32, 1),
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });
  const verified = await service.verifyCustomerOtp({ phone: '+919876543210', otp: '123456' });

  // Rotate once to generate a rotated token
  await service.refreshSession({ refreshToken: verified.refreshToken.raw });

  // Advance time by 5 seconds (inside 10s grace window)
  time = new Date(time.getTime() + 5000);

  // Parallel/concurrent refresh request using the original revoked token
  const refreshed2 = await service.refreshSession({ refreshToken: verified.refreshToken.raw });

  // It should successfully return the new access token and skip cookie update
  assert.equal(refreshed2.skipCookieUpdate, true);
  assert.equal(refreshed2.access_token.split('.').length, 3);
});

test('refreshSession rejects reuse of a revoked token outside grace window', async () => {
  const repository = createMemoryRepository();
  let time = new Date('2026-06-02T00:00:00.000Z');
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => time,
    randomBytes: () => Buffer.alloc(32, 1),
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });
  const verified = await service.verifyCustomerOtp({ phone: '+919876543210', otp: '123456' });

  // Rotate once
  await service.refreshSession({ refreshToken: verified.refreshToken.raw });

  // Advance time by 11 seconds (outside 10s grace window)
  time = new Date(time.getTime() + 11000);

  // Attempt reuse
  await assert.rejects(
    () => service.refreshSession({ refreshToken: verified.refreshToken.raw }),
    /Refresh token has been revoked/
  );

  // Parent session must be revoked now
  const session = repository.data.sessions.get(repository.data.refreshTokens.values().next().value.sessionId);
  assert.equal(session.status, 'revoked');
  assert.equal(session.revokeReason, 'refresh_token_reuse');
});

test('refreshSession blocks refresh attempt after logout', async () => {
  const repository = createMemoryRepository();
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
    randomBytes: () => Buffer.alloc(32, 1),
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });
  const verified = await service.verifyCustomerOtp({ phone: '+919876543210', otp: '123456' });

  // Perform logout
  await service.logoutCurrent({ refreshToken: verified.refreshToken.raw });

  // Attempt refresh with the logged out token - should fail
  await assert.rejects(
    () => service.refreshSession({ refreshToken: verified.refreshToken.raw }),
    /Refresh token has been revoked/
  );
});

test('refreshSession blocks refresh attempt after session is revoked', async () => {
  const repository = createMemoryRepository();
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
    randomBytes: () => Buffer.alloc(32, 1),
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });
  const verified = await service.verifyCustomerOtp({ phone: '+919876543210', otp: '123456' });

  // Revoke session manually (simulate admin revocation or logout all)
  const session = repository.data.sessions.get(repository.data.refreshTokens.values().next().value.sessionId);
  await repository.revokeSession({ sessionId: session.id, reason: 'admin_revocation' });

  // Attempt refresh - should fail
  await assert.rejects(
    () => service.refreshSession({ refreshToken: verified.refreshToken.raw }),
    /Refresh token has been revoked/
  );
});

test('refreshSession handles multiple parallel refresh requests in grace window', async () => {
  const repository = createMemoryRepository();
  let time = new Date('2026-06-02T00:00:00.000Z');
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => time,
    randomBytes: () => Buffer.alloc(32, 1),
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });
  const verified = await service.verifyCustomerOtp({ phone: '+919876543210', otp: '123456' });

  // Rotate once to generate a rotated token
  await service.refreshSession({ refreshToken: verified.refreshToken.raw });

  // Advance time within grace window
  time = new Date(time.getTime() + 2000);

  // Execute multiple parallel refreshes using the original revoked token
  const promises = [
    service.refreshSession({ refreshToken: verified.refreshToken.raw }),
    service.refreshSession({ refreshToken: verified.refreshToken.raw }),
    service.refreshSession({ refreshToken: verified.refreshToken.raw }),
  ];

  const results = await Promise.all(promises);
  for (const res of results) {
    assert.equal(res.skipCookieUpdate, true);
    assert.equal(res.access_token.split('.').length, 3);
  }
});

test('refreshSession falls back to grace period when rotateRefreshToken throws TOKEN_ALREADY_ROTATED', async () => {
  const repository = createMemoryRepository();
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
    randomBytes: () => Buffer.alloc(32, 1),
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });
  const verified = await service.verifyCustomerOtp({ phone: '+919876543210', otp: '123456' });

  // Manually mock rotateRefreshToken to throw TOKEN_ALREADY_ROTATED during refreshSession.
  // This simulates the race condition where two requests read it as active, but one commits first.
  let throwRotated = false;
  repository.rotateRefreshToken = async ({ currentTokenId, nextToken }) => {
    if (throwRotated) {
      // Simulate that the token was concurrently updated in the DB
      const current = repository.data.refreshTokens.get(currentTokenId);
      current.revokedAt = fixedNow;
      current.replacedByTokenId = 'refresh-concurrent-successor';
      throw new Error('TOKEN_ALREADY_ROTATED');
    }
    // Normal first rotation behavior
    const current = repository.data.refreshTokens.get(currentTokenId);
    current.revokedAt = fixedNow;
    const created = { id: 'refresh-concurrent-successor', revokedAt: null, ...nextToken };
    repository.data.refreshTokens.set(created.id, created);
    current.replacedByTokenId = created.id;
    return created;
  };

  // Turn on simulation of the race condition
  throwRotated = true;

  // This call will hit rotateRefreshToken, which throws TOKEN_ALREADY_ROTATED.
  // It should catch the error, re-read the now-revoked token, and process it via the grace period path.
  const refreshed = await service.refreshSession({ refreshToken: verified.refreshToken.raw });

  assert.equal(refreshed.skipCookieUpdate, true);
  assert.equal(refreshed.access_token.split('.').length, 3);
});

test('refreshSession allows concurrent refresh with negative clock skew within grace limit', async () => {
  const repository = createMemoryRepository();
  let time = new Date('2026-06-02T00:00:10.000Z');
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => time,
    randomBytes: () => Buffer.alloc(32, 1),
  });

  await service.sendCustomerOtp({ phone: '+919876543210' });
  const verified = await service.verifyCustomerOtp({ phone: '+919876543210', otp: '123456' });

  // Rotate the token once, setting revokedAt in DB to 2026-06-02T00:00:10.000Z
  await service.refreshSession({ refreshToken: verified.refreshToken.raw });

  // Simulate a negative clock skew: the clock on the service evaluates currentNow to 2026-06-02T00:00:08.000Z (2 seconds in the past)
  time = new Date('2026-06-02T00:00:08.000Z');

  // Verify that the reuse of the revoked token is allowed because timeSinceRevocation (-2000ms) is >= -gracePeriodMs (-10000ms)
  const refreshedSkew = await service.refreshSession({ refreshToken: verified.refreshToken.raw });

  assert.equal(refreshedSkew.skipCookieUpdate, true);
  assert.equal(refreshedSkew.access_token.split('.').length, 3);
});

test('AuthService.hasPermission evaluates user permissions at a venue correctly', async () => {
  const repository = createMemoryRepository();
  const service = createAuthService({
    repository,
    otpProvider: { sendOtp: async () => {} },
    config: baseConfig,
    clock: () => fixedNow,
  });

  // Create a user in repository.data.users
  const userWithPerm = {
    id: 'user-with-perm',
    phone: '+919876543210',
    name: 'Authorized Admin',
    isPhoneVerified: true,
    permissions: ['issue_credits'],
  };
  repository.data.users.set(userWithPerm.phone, userWithPerm);

  const hasPerm = await service.hasPermission({
    userId: 'user-with-perm',
    venueId: 'venue-1',
    permission: 'issue_credits',
  });
  assert.equal(hasPerm, true);

  const lacksPerm = await service.hasPermission({
    userId: 'user-with-perm',
    venueId: 'venue-1',
    permission: 'manage_courts',
  });
  assert.equal(lacksPerm, false);

  const missingUser = await service.hasPermission({
    userId: 'non-existent',
    venueId: 'venue-1',
    permission: 'issue_credits',
  });
  assert.equal(missingUser, false);
});
