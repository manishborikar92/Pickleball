import jwt from 'jsonwebtoken';

import defaultConfig from '../config/env.js';
import { getPrisma } from '../lib/prisma.js';
import { ForbiddenError, UnauthorizedError } from '../utils/api-error.js';
import { ADMIN_ROLES } from '../shared/auth-constants.js';
import { canUseAdminCredential, isActiveSession } from '../modules/auth/session.repository.js';

const extractBearerToken = (req) => {
  const authorization = req.get('authorization');
  if (!authorization?.startsWith('Bearer ')) {
    throw new UnauthorizedError('Bearer token required');
  }

  const token = authorization.slice('Bearer '.length).trim();
  if (!token) {
    throw new UnauthorizedError('Bearer token required');
  }

  return token;
};

const resolveSessionId = (decoded) => decoded.sid || null;

const validateDatabaseSession = async ({ config, decoded }) => {
  if (!config.database?.enabled) {
    return !['production', 'staging'].includes(config.env);
  }

  const sessionId = resolveSessionId(decoded);
  if (!sessionId || !decoded.sub) {
    return false;
  }

  const session = await getPrisma().authSession.findUnique({
    where: { id: sessionId },
    select: {
      userId: true,
      status: true,
      expiresAt: true,
      revokedAt: true,
      authMethod: true,
      user: {
        select: {
          deletedAt: true,
          adminCredential: {
            select: { status: true, deletedAt: true, passwordHash: true, forcePasswordChange: true },
          },
          venueRoles: {
            where: { role: { name: { in: [...ADMIN_ROLES] } } },
            select: { roleId: true },
            take: 1,
          },
        },
      },
    },
  });

  if (!isActiveSession(session, new Date()) || session.userId !== decoded.sub || session.user.deletedAt) {
    return false;
  }
  const credential = session.user.adminCredential;
  if (session.authMethod === 'admin_password'
    && (!canUseAdminCredential(credential) || !session.user.venueRoles.length)) return false;
  return {
    authMethod: session.authMethod,
    forcePasswordChange: session.authMethod === 'admin_password' && credential.forcePasswordChange,
  };
};

export const requireAdminSession = (req, _res, next) => {
  if (req.auth?.authMethod !== 'admin_password') {
    return next(new ForbiddenError('Admin password sign-in required', { code: 'ADMIN_SESSION_REQUIRED' }));
  }
  return next();
};

export const authenticate = (options = {}) => async (req, _res, next) => {
  try {
    const config = options.config || req.app.get('config') || defaultConfig;
    const token = extractBearerToken(req);
    const verifyOptions = {
      ...(config.auth.issuer ? { issuer: config.auth.issuer } : {}),
      ...(config.auth.audience ? { audience: config.auth.audience } : {}),
    };
    let decoded;
    try {
      decoded = jwt.verify(token, config.auth.accessTokenSecret, verifyOptions);
    } catch {
      throw new UnauthorizedError('Invalid or expired token');
    }
    const sessionValidator = options.validateSession || validateDatabaseSession;
    const session = await sessionValidator({
      sessionId: resolveSessionId(decoded),
      userId: decoded.sub,
      decoded,
      req,
      config,
    });

    if (!session) {
      throw new UnauthorizedError('Session is no longer active');
    }
    if (session.forcePasswordChange && !options.allowForcedPasswordChange) {
      throw new ForbiddenError('Change your password to continue', { code: 'FORCE_PASSWORD_CHANGE_REQUIRED' });
    }

    let principal = {
      subject: decoded.sub,
      sessionId: resolveSessionId(decoded),
      claims: decoded,
      authMethod: session.authMethod || 'customer_otp',
      forcePasswordChange: Boolean(session.forcePasswordChange),
    };

    if (typeof options.resolveUser === 'function') {
      const resolved = await options.resolveUser(decoded, req);
      if (!resolved) {
        throw new UnauthorizedError('Authenticated principal not found');
      }

      principal = {
        ...principal,
        user: resolved,
      };
    }

    req.auth = principal;
    return next();
  } catch (error) {
    return next(error);
  }
};
