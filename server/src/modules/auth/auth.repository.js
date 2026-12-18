import { getPrisma } from '../../lib/prisma.js';
import { flattenAuthContext } from '../../shared/auth-context.js';
import { includeUserAuthContext } from '../../shared/auth-includes.js';
import { isActiveSession, lockAuthUser, revokeSessions } from './session.repository.js';
import { UnauthorizedError } from '../../utils/api-error.js';
import { findOrCreatePhoneUser, lockPhoneNumbers } from '../../shared/phone-user.js';

export const createAuthRepository = ({ prisma } = {}) => {
  const db = () => prisma || getPrisma();

  return {
  async createOtpRequest(record) {
    return db().otpRequest.create({
      data: record,
    });
  },

  async findLatestCustomerOtp({ phone }) {
    return db().otpRequest.findFirst({
      where: {
        phone,
        purpose: 'customer_login',
      },
      orderBy: { createdAt: 'desc' },
    });
  },

  async markOtpAttempt({ id, verifiedAt = null }) {
    return db().otpRequest.update({
      where: { id },
      data: {
        attemptCount: { increment: 1 },
        verifiedAt,
      },
    });
  },

  async findOrCreateUserByPhone({ phone }) {
    const result = await findOrCreatePhoneUser(db(), { phone, isPhoneVerified: true });
    if (result.user.deletedAt || result.user.isPhoneVerified) return result;
    const user = await db().user.update({
      where: { id: result.user.id },
      data: { isPhoneVerified: true },
    });
    return { ...result, user };
  },

  async findAdminCredentialByEmail({ email }) {
    const credential = await db().adminCredential.findUnique({
      where: { email: email.toLowerCase() },
      include: {
        user: {
          include: includeUserAuthContext,
        },
      },
    });

    if (!credential) {
      return null;
    }

    const authContext = flattenAuthContext(credential.user);
    return {
      ...credential,
      role: authContext.role,
      permissions: authContext.permissions,
    };
  },

  async recordAdminLoginFailure({ id, lockedUntil = null }) {
    return db().adminCredential.update({
      where: { id },
      data: {
        failedLoginAttempts: { increment: 1 },
        ...(lockedUntil
          ? {
              status: 'locked',
              lockedUntil,
            }
          : {}),
      },
    });
  },

  async recordAdminLoginSuccess({ id, ipAddress = null }) {
    return db().adminCredential.update({
      where: { id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        lastLoginAt: new Date(),
        lastLoginIp: ipAddress,
      },
    });
  },

  async unlockAdminCredential(id) {
    return db().adminCredential.update({
      where: { id },
      data: {
        failedLoginAttempts: 0,
        lockedUntil: null,
        status: 'active',
      },
    });
  },

  async withUserLock(userId, work) {
    if (!db().$transaction) {
      await lockAuthUser(db(), userId);
      return work(createAuthRepository({ prisma: db() }));
    }
    return db().$transaction(async (tx) => {
      await lockAuthUser(tx, userId);
      return work(createAuthRepository({ prisma: tx }));
    });
  },

  async withPhoneLock(phone, work) {
    return db().$transaction(async (tx) => {
      await lockPhoneNumbers(tx, phone);
      return work(createAuthRepository({ prisma: tx }));
    });
  },

  async createSessionWithRefreshToken({ session, refreshToken }) {
    return db().authSession.create({
      data: {
        ...session,
        refreshTokens: { create: { ...refreshToken, userId: session.userId } },
      },
      include: { refreshTokens: { select: { id: true } } },
    });
  },

  async rotateRefreshToken({ currentTokenId, nextToken }) {
    return db().$transaction(async (tx) => {
      await lockAuthUser(tx, nextToken.userId);
      const now = new Date();
      const session = await tx.authSession.findUnique({ where: { id: nextToken.sessionId } });
      if (!isActiveSession(session, now) || session.userId !== nextToken.userId) {
        throw new UnauthorizedError('Session is no longer active');
      }
      const updated = await tx.refreshToken.updateMany({
        where: {
          id: currentTokenId,
          revokedAt: null,
        },
        data: { revokedAt: now },
      });

      if (updated.count === 0) {
        throw new Error('TOKEN_ALREADY_ROTATED');
      }

      const created = await tx.refreshToken.create({
        data: { ...nextToken, expiresAt: session.expiresAt },
      });

      await tx.refreshToken.update({
        where: { id: currentTokenId },
        data: { replacedByTokenId: created.id },
      });

      return created;
    });
  },

  async findRefreshTokenByHash(tokenHash) {
    return db().refreshToken.findUnique({
      where: { tokenHash },
      include: { session: true },
    });
  },

  async revokeSession({ sessionId, userId, reason }) {
    return db().$transaction(async (tx) => {
      await lockAuthUser(tx, userId);
      return revokeSessions(tx, { sessionId, reason });
    });
  },

  async revokeAllUserSessions({ userId, reason }) {
    return db().$transaction(async (tx) => {
      await lockAuthUser(tx, userId);
      return revokeSessions(tx, { userId, reason });
    });
  },

  async getUserAuthContext(userId) {
    const user = await db().user.findUnique({
      where: { id: userId },
      include: {
        ...includeUserAuthContext,
        adminCredential: {
          select: { email: true, status: true, deletedAt: true, forcePasswordChange: true, passwordHash: true },
        },
      },
    });

    return flattenAuthContext(user);
  },

  async hasVenuePermission({ userId, venueId, permissionKey }) {
    const count = await db().venueUserRole.count({
      where: {
        userId,
        venueId,
        role: {
          permissions: {
            some: {
              permission: {
                key: permissionKey,
              },
            },
          },
        },
      },
    });

    return count > 0;
  },

  async purgeExpiredRecords({ oneDayAgo, thirtyDaysAgo }) {
    const [deletedOtps, deletedSessions, deletedTokens] = await Promise.all([
      db().otpRequest.deleteMany({
        where: { expiresAt: { lt: oneDayAgo } },
      }),
      db().authSession.deleteMany({
        where: {
          status: 'revoked',
          revokedAt: { lt: thirtyDaysAgo },
        },
      }),
      db().refreshToken.deleteMany({
        where: {
          revokedAt: { not: null, lt: thirtyDaysAgo },
        },
      }),
    ]);

    return {
      deletedOtps: deletedOtps.count,
      deletedSessions: deletedSessions.count,
      deletedTokens: deletedTokens.count,
    };
  },
  };
};
