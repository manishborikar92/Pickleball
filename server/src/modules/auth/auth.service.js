import crypto from 'node:crypto';
import {
  AppError,
  BadRequestError,
  ForbiddenError,
  UnauthorizedError,
} from '../../utils/api-error.js';
import {
  DEFAULT_CUSTOMER_ROLE,
  isAdminRole,
  Permissions,
} from '../../shared/auth-constants.js';
import {
  createAccessToken,
  createOtpHash,
  createRefreshToken,
  hashRefreshToken,
  normalizeIndianPhone,
  verifyPasswordHash,
  verifyOtpHash,
} from './auth.utils.js';
import { canUseAdminCredential, isActiveSession } from './session.repository.js';

const DEFAULT_LOCKOUT_MAX_ATTEMPTS = 10;
const DEFAULT_LOCKOUT_DURATION_SECONDS = 30 * 60; // 30 minutes
const OTP_RESEND_COOLDOWN_SECONDS = 30;

const addSeconds = (date, seconds) => new Date(date.getTime() + seconds * 1000);

export const resolveOtpCode = (config) => {
  if (config.otp.mode === 'sandbox') {
    return '123456';
  }

  if (config.otp.mode === 'test') {
    return config.otp.testCode;
  }

  return String(crypto.randomInt(100000, 1000000));
};

const serializeCustomer = ({ user, isNewUser = false }) => ({
  id: user.id,
  phone: user.phone,
  name: user.name,
  role: DEFAULT_CUSTOMER_ROLE,
  permissions: [Permissions.VIEW_OWN_BOOKINGS],
  is_new_user: isNewUser,
  onboarding_complete: Boolean(user?.onboardingCompletedAt),
});

const serializeAdminUser = ({ credential }) => ({
  id: credential.user.id,
  phone: credential.user.phone,
  email: credential.email,
  name: credential.user.name,
  role: credential.role,
  permissions: credential.permissions || [],
  onboarding_complete: Boolean(credential.user?.onboardingCompletedAt),
  force_password_change: Boolean(credential.forcePasswordChange),
});

export const createSessionPair = async ({
  repository, config, userId, authMethod, ipAddress, userAgent, now, randomBytes,
}) => {
  const expiresAt = addSeconds(now, config.auth.refreshTokenTtlSeconds);
  const token = createRefreshToken({ randomBytes });
  const session = await repository.createSessionWithRefreshToken({
    session: { userId, authMethod, expiresAt, ipAddress, userAgent },
    refreshToken: { tokenHash: token.hash, expiresAt },
  });
  return {
    access_token: createAccessToken({ userId, sessionId: session.id, config: config.auth, now }),
    expires_in: config.auth.accessTokenTtlSeconds,
    refreshToken: { id: session.refreshTokens[0].id, raw: token.raw },
  };
};

export const createAuthService = ({
  repository,
  otpProvider,
  config,
  clock = () => new Date(),
  randomBytes,
}) => {
  const rotateTokenPair = async ({
    user,
    sessionId,
    replaceRefreshTokenId,
  }) => {
    const now = clock();
    const accessToken = createAccessToken({
      userId: user.id,
      sessionId,
      config: config.auth,
      now,
    });

    const refreshToken = createRefreshToken({ randomBytes });
    const refreshTokenRecord = {
      sessionId,
      userId: user.id,
      tokenHash: refreshToken.hash,
      parentTokenId: replaceRefreshTokenId,
      expiresAt: addSeconds(now, config.auth.refreshTokenTtlSeconds),
    };
    const savedRefreshToken = await repository.rotateRefreshToken({
      currentTokenId: replaceRefreshTokenId,
      nextToken: refreshTokenRecord,
    });

    return {
      access_token: accessToken,
      expires_in: config.auth.accessTokenTtlSeconds,
      refreshToken: {
        id: savedRefreshToken.id,
        raw: refreshToken.raw,
      },
    };
  };

  return {
    async sendCustomerOtp({ phone, ipAddress }) {
      const normalizedPhone = normalizeIndianPhone(phone);
      if (!normalizedPhone) {
        throw new BadRequestError('Invalid phone number');
      }

      const code = resolveOtpCode(config);
      const otpHash = await createOtpHash(code);
      await repository.withPhoneLock(normalizedPhone, async (locked) => {
        const now = clock();
        const latestOtp = await locked.findLatestCustomerOtp({ phone: normalizedPhone });
        if (latestOtp) {
          const secondsSinceLast = Math.floor((now.getTime() - latestOtp.createdAt.getTime()) / 1000);
          const retryAfter = OTP_RESEND_COOLDOWN_SECONDS - secondsSinceLast;
          if (retryAfter > 0) {
            throw new BadRequestError(`Please wait ${retryAfter} seconds before requesting a new OTP.`, {
              code: 'OTP_COOLDOWN',
              retry_after_seconds: retryAfter,
            });
          }
        }
        await locked.createOtpRequest({
          phone: normalizedPhone,
          purpose: 'customer_login',
          otpHash,
          createdAt: now,
          expiresAt: addSeconds(now, config.otp.ttlSeconds),
          ipAddress,
          attemptCount: 0,
        });
      });

      await otpProvider.sendOtp({
        phone: normalizedPhone,
        code,
        purpose: 'customer_login',
      });

      return {
        phone: normalizedPhone,
        expiresInSeconds: config.otp.ttlSeconds,
        resendAfterSeconds: OTP_RESEND_COOLDOWN_SECONDS,
        ...(config.otp.mode === 'sandbox' ? { sandboxOtp: code } : {}),
      };
    },

    async verifyCustomerOtp({
      phone,
      otp,
      ipAddress = null,
      userAgent = null,
    }) {
      const normalizedPhone = normalizeIndianPhone(phone);
      if (!normalizedPhone) {
        throw new BadRequestError('Invalid phone number');
      }

      const result = await repository.withPhoneLock(normalizedPhone, async (locked) => {
        const latestOtp = await locked.findLatestCustomerOtp({ phone: normalizedPhone });
        const now = clock();
        if (!latestOtp || latestOtp.verifiedAt || latestOtp.expiresAt <= now) {
          throw new BadRequestError('OTP expired or not found', { code: 'OTP_EXPIRED' });
        }

        if (latestOtp.attemptCount >= config.otp.maxAttempts) {
          throw new BadRequestError('Too many failed attempts. Please request a new OTP.', { code: 'OTP_ATTEMPTS_EXCEEDED' });
        }

        const valid = await verifyOtpHash(otp, latestOtp.otpHash);
        await locked.markOtpAttempt({
          id: latestOtp.id,
          verifiedAt: valid ? now : null,
        });

        if (!valid) return null;

        const { user, isNewUser } = await locked.findOrCreateUserByPhone({ phone: normalizedPhone });
        if (user.deletedAt) throw new UnauthorizedError('Account is unavailable');
        const tokenPair = await locked.withUserLock(user.id, (lockedRepository) => createSessionPair({
          repository: lockedRepository, config, userId: user.id, authMethod: 'customer_otp',
          ipAddress, userAgent, now, randomBytes,
        }));

        return {
          ...tokenPair,
          user: serializeCustomer({ user, isNewUser }),
          next_step: user.onboardingCompletedAt ? 'resume_booking' : 'complete_onboarding',
        };
      });
      if (!result) throw new BadRequestError('Invalid OTP', { code: 'OTP_INVALID' });
      return result;
    },

    async loginAdmin({
      email,
      password,
      ipAddress = null,
      userAgent = null,
    }) {
      const normalizedEmail = String(email || '').trim().toLowerCase();
      const credential = await repository.findAdminCredentialByEmail({
        email: normalizedEmail,
      });

      if (!credential || credential.deletedAt || credential.user.deletedAt) {
        throw new UnauthorizedError('Invalid credentials', { code: 'INVALID_CREDENTIALS' });
      }

      const now = clock();
      if (credential.status === 'suspended') {
        throw new ForbiddenError('Account suspended', { code: 'ACCOUNT_SUSPENDED' });
      }

      if (credential.status === 'withdrawn') {
        throw new UnauthorizedError('Invalid credentials', { code: 'INVALID_CREDENTIALS' });
      }
      if (credential.status === 'pending_activation') {
        throw new ForbiddenError('Account not activated', { code: 'ACCOUNT_NOT_ACTIVATED' });
      }

      const lockError = (current) => new AppError('Account locked', 423, {
        code: 'ACCOUNT_LOCKED', locked_until: current.lockedUntil,
      });
      if (credential.status === 'locked' && credential.lockedUntil > now) throw lockError(credential);

      const passwordValid = await verifyPasswordHash(password, credential.passwordHash);
      const result = await repository.withUserLock(credential.user.id, async (lockedRepository) => {
        const current = await lockedRepository.findAdminCredentialByEmail({ email: normalizedEmail });
        const checkedAt = clock();
        if (!canUseAdminCredential(current) || current.id !== credential.id
          || current.passwordHash !== credential.passwordHash) return null;
        if (current.status === 'locked') {
          if (current.lockedUntil > checkedAt) throw lockError(current);
          await lockedRepository.unlockAdminCredential(current.id);
          current.failedLoginAttempts = 0;
        }
        if (!passwordValid) {
          await lockedRepository.recordAdminLoginFailure({
            id: current.id,
            lockedUntil: current.failedLoginAttempts + 1 >= DEFAULT_LOCKOUT_MAX_ATTEMPTS
              ? addSeconds(checkedAt, DEFAULT_LOCKOUT_DURATION_SECONDS)
              : null,
          });
          return null;
        }
        if (!isAdminRole(current.role)) throw new ForbiddenError('Admin role assignment required');
        await lockedRepository.recordAdminLoginSuccess({ id: current.id, ipAddress });
        const tokenPair = await createSessionPair({
          repository: lockedRepository, config, userId: current.user.id, authMethod: 'admin_password',
          ipAddress, userAgent, now: checkedAt, randomBytes,
        });
        return {
          ...tokenPair,
          user: serializeAdminUser({ credential: current }),
          next_step: current.forcePasswordChange ? 'force_password_change' : 'admin_dashboard',
        };
      });
      if (!result) throw new UnauthorizedError('Invalid credentials', { code: 'INVALID_CREDENTIALS' });
      return result;
    },

    async refreshSession({ refreshToken }) {
      if (!refreshToken) {
        throw new UnauthorizedError('Refresh token required');
      }

      const existing = await repository.findRefreshTokenByHash(hashRefreshToken(refreshToken));
      const now = clock();
      if (!existing) {
        throw new UnauthorizedError('Invalid refresh token');
      }

      if (existing.expiresAt <= now) {
        throw new UnauthorizedError('Refresh token expired');
      }

      const sessionProfile = async (tokenRecord) => {
        const context = await repository.getUserAuthContext(tokenRecord.userId);
        if (!context.user || context.user.deletedAt) throw new UnauthorizedError('Account is unavailable');
        if (tokenRecord.session.authMethod === 'admin_password') {
          const credential = context.user.adminCredential;
          if (!canUseAdminCredential(credential) || !isAdminRole(context.role)) {
            throw new UnauthorizedError('Admin session is no longer active');
          }
          return {
            user: serializeAdminUser({ credential: { ...credential, ...context } }),
            next_step: credential.forcePasswordChange ? 'force_password_change' : 'admin_dashboard',
          };
        }
        return { user: serializeCustomer({ user: context.user }) };
      };

      const handleGracePeriod = async (tokenRecord) => {
        const currentNow = clock();
        const timeSinceRevocation = currentNow.getTime() - tokenRecord.revokedAt.getTime();
        const gracePeriodMs = 10000; // 10 seconds
        const clockSkewToleranceMs = 2000; // 2 seconds

        const isLegitimateConcurrentRefresh =
          tokenRecord.replacedByTokenId !== null &&
          tokenRecord.replacedByTokenId !== undefined &&
          isActiveSession(tokenRecord.session, currentNow) &&
          timeSinceRevocation >= -clockSkewToleranceMs &&
          timeSinceRevocation <= gracePeriodMs;

        if (isLegitimateConcurrentRefresh) {
          const profile = await sessionProfile(tokenRecord);
          const accessToken = createAccessToken({
            userId: tokenRecord.userId,
            sessionId: tokenRecord.sessionId,
            config: config.auth,
            now: currentNow,
          });
          return {
            access_token: accessToken,
            expires_in: config.auth.accessTokenTtlSeconds,
            ...profile,
            skipCookieUpdate: true,
          };
        } else {
          if (tokenRecord.session?.status === 'active') {
            await repository.revokeSession({
              sessionId: tokenRecord.sessionId,
              userId: tokenRecord.userId,
              reason: 'refresh_token_reuse',
            });
          }
          throw new UnauthorizedError('Refresh token has been revoked');
        }
      };

      // If the token is already revoked, we check if it qualifies for the grace period.
      if (existing.revokedAt) {
        return handleGracePeriod(existing);
      }

      // For unrevoked tokens, we enforce that the parent session must be active.
      if (!isActiveSession(existing.session, now)) {
        throw new UnauthorizedError('Refresh token expired');
      }

      const profile = await sessionProfile(existing);

      try {
        const tokenPair = await rotateTokenPair({
          user: profile.user,
          sessionId: existing.sessionId,
          replaceRefreshTokenId: existing.id,
        });

        return {
          ...tokenPair,
          ...profile,
        };
      } catch (err) {
        if (err.message === 'TOKEN_ALREADY_ROTATED') {
          const updatedToken = await repository.findRefreshTokenByHash(hashRefreshToken(refreshToken));
          if (updatedToken && updatedToken.revokedAt) {
            return handleGracePeriod(updatedToken);
          }
        }
        throw err;
      }
    },

    async logoutCurrent({ refreshToken }) {
      if (!refreshToken) {
        return;
      }
      const existing = await repository.findRefreshTokenByHash(hashRefreshToken(refreshToken));
      if (!existing) {
        return;
      }

      await repository.revokeSession({
        sessionId: existing.sessionId,
        userId: existing.userId,
        reason: 'logout_current',
      });
    },

    async logoutAll({ userId }) {
      await repository.revokeAllUserSessions({
        userId,
        reason: 'logout_all',
      });
    },

    async hasPermission({ userId, venueId, permission }) {
      if (!userId || !venueId || !permission) {
        return false;
      }
      return repository.hasVenuePermission({
        userId,
        venueId,
        permissionKey: permission,
      });
    },

    async purgeExpiredRecords() {
      const now = clock();
      const oneDayAgo = new Date(now.getTime() - 24 * 60 * 60 * 1000);
      const thirtyDaysAgo = new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000);
      return repository.purgeExpiredRecords({ oneDayAgo, thirtyDaysAgo });
    },
  };
};
