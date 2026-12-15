import assert from 'node:assert/strict';
import { describe, test, mock } from 'node:test';

import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createNotificationsService } from '../../src/modules/notifications/notifications.service.js';

// ─── Auth purgeExpiredRecords ────────────────────────────────────────────────

describe('authService.purgeExpiredRecords', () => {
  const fixedDate = new Date('2026-07-01T12:00:00.000Z');

  const createMockAuthService = (mockPurge) => {
    const mockRepo = {
      purgeExpiredRecords: mockPurge,
    };

    return createAuthService({
      repository: mockRepo,
      otpProvider: {},
      config: {
        auth: {
          accessTokenSecret: 'test-secret-32-chars-minimum-length',
          accessTokenTtlSeconds: 900,
          refreshTokenTtlSeconds: 86400,
          issuer: 'test',
          audience: 'test',
        },
        otp: {
          mode: 'sandbox',
          testCode: '123456',
          ttlSeconds: 300,
        },
        isProduction: false,
      },
      clock: () => fixedDate,
    });
  };

  test('calls repository with correct date boundaries', async () => {
    const mockPurge = mock.fn(async () => ({
      deletedOtps: 5,
      deletedSessions: 3,
      deletedTokens: 2,
    }));
    const service = createMockAuthService(mockPurge);

    const result = await service.purgeExpiredRecords();

    assert.equal(mockPurge.mock.calls.length, 1);
    const { oneDayAgo, thirtyDaysAgo } = mockPurge.mock.calls[0].arguments[0];

    const expectedOneDayAgo = new Date(fixedDate.getTime() - 24 * 60 * 60 * 1000);
    const expectedThirtyDaysAgo = new Date(fixedDate.getTime() - 30 * 24 * 60 * 60 * 1000);

    assert.equal(oneDayAgo.getTime(), expectedOneDayAgo.getTime());
    assert.equal(thirtyDaysAgo.getTime(), expectedThirtyDaysAgo.getTime());

    assert.deepEqual(result, {
      deletedOtps: 5,
      deletedSessions: 3,
      deletedTokens: 2,
    });
  });

  test('dates are calculated from clock(), not new Date()', async () => {
    const customDate = new Date('2025-01-15T06:30:00.000Z');
    const mockPurge = mock.fn(async () => ({
      deletedOtps: 0,
      deletedSessions: 0,
      deletedTokens: 0,
    }));

    const service = createAuthService({
      repository: { purgeExpiredRecords: mockPurge },
      otpProvider: {},
      config: {
        auth: {
          accessTokenSecret: 'test-secret-32-chars-minimum-length',
          accessTokenTtlSeconds: 900,
          refreshTokenTtlSeconds: 86400,
          issuer: 'test',
          audience: 'test',
        },
        otp: {
          mode: 'sandbox',
          testCode: '123456',
          ttlSeconds: 300,
        },
        isProduction: false,
      },
      clock: () => customDate,
    });

    await service.purgeExpiredRecords();

    const { oneDayAgo, thirtyDaysAgo } = mockPurge.mock.calls[0].arguments[0];

    // These should be relative to customDate, not the real current time
    assert.equal(oneDayAgo.getTime(), customDate.getTime() - 24 * 60 * 60 * 1000);
    assert.equal(thirtyDaysAgo.getTime(), customDate.getTime() - 30 * 24 * 60 * 60 * 1000);
  });
});

// ─── Reconciliation reconcileStalePayments ──────────────────────────────────

describe('notificationsService.dispatchDueNotifications', () => {
  const fixedDate = new Date('2026-08-09T03:30:00.000Z');

  test('exposes a callable dispatchDueNotifications entry point for the scheduler job', async () => {
    const claimDue = mock.fn(async () => []);
    const service = createNotificationsService({
      repository: { claimDue },
      transport: { send: mock.fn() },
      config: { frontendBaseUrl: 'https://app.example.test' },
      clock: () => fixedDate,
    });

    // The scheduler job calls service.dispatchDueNotifications() with no args —
    // it must default to the injected clock and return outcome counts.
    const result = await service.dispatchDueNotifications();

    assert.equal(claimDue.mock.calls.length, 1);
    const { now } = claimDue.mock.calls[0].arguments[0];
    assert.equal(now.getTime(), fixedDate.getTime());
    assert.equal(result.claimed, 0);
    assert.equal(result.sent, 0);
  });
});
