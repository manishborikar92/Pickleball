import { UnauthorizedError } from '../../utils/api-error.js';

export const lockAuthUser = async (tx, userId) => {
  const rows = await tx.$queryRaw`SELECT id FROM users WHERE id = ${userId}::uuid FOR NO KEY UPDATE`;
  if (!rows.length) throw new UnauthorizedError('Account is unavailable');
};

export const isActiveSession = (session, now) => Boolean(
  session?.status === 'active' && !session.revokedAt && session.expiresAt > now,
);

export const canUseAdminCredential = (credential) => Boolean(
  credential?.passwordHash && !credential.deletedAt && !credential.user?.deletedAt
  && ['active', 'locked'].includes(credential.status),
);

export const revokeSessions = async (tx, { userId, sessionId, authMethod, reason, now = new Date() }) => {
  const sessionScope = sessionId ? { id: sessionId } : { userId, ...(authMethod ? { authMethod } : {}) };
  await tx.authSession.updateMany({
    where: { ...sessionScope, status: 'active' },
    data: { status: 'revoked', revokedAt: now, revokeReason: reason },
  });
  await tx.refreshToken.updateMany({
    where: { ...(sessionId ? { sessionId } : { userId, ...(authMethod ? { session: { authMethod } } : {}) }), revokedAt: null },
    data: { revokedAt: now },
  });
};
