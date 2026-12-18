import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { getPrisma } from '../../lib/prisma.js';
import { ADMIN_ROLES, Roles, isAdminRole } from '../../shared/auth-constants.js';
import { flattenAuthContext } from '../../shared/auth-context.js';
import { includeUserAuthContext } from '../../shared/auth-includes.js';
import { AppError, BadRequestError, ConflictError, ForbiddenError, UnauthorizedError } from '../../utils/api-error.js';
import defaultLogger from '../../utils/logger.js';
import { createAuthRepository } from './auth.repository.js';
import { createSessionPair } from './auth.service.js';
import { createPasswordHash, verifyPasswordHash } from './auth.utils.js';
import { canUseAdminCredential, isActiveSession, lockAuthUser, revokeSessions } from './session.repository.js';
import { buildAdminEmail, createAdminEmailCipher, createResendTransport } from './admin-email.js';
import { claimAdminEmail, finishAdminEmail, revokeLifecycleTokens, updateClaimedEmail } from './admin-lifecycle.repository.js';
import { auditManagement, lockAdminDirectory } from '../../shared/admin-management.js';

const INVITATION = 'invitation';
const RESET = 'password_reset';
const MINUTE = 60000;
const HOUR = 60 * MINUTE;
const RESEND_COOLDOWN = 5 * MINUTE;
const MAX_DELIVERY_ATTEMPTS = 5;
const unavailable = () => new AppError('Admin email is temporarily unavailable', 503);
const duplicateEmail = () => new ConflictError('An account or invitation already uses that email', { code: 'EMAIL_ALREADY_EXISTS' });
const invalidToken = (purpose) => new BadRequestError('This link is invalid or expired', {
  code: purpose === INVITATION ? 'INVALID_ACTIVATION_TOKEN' : 'INVALID_RESET_TOKEN',
});
const digestToken = (purpose, token) => createHash('sha256').update(`${purpose}:${token}`).digest('hex');
const isOpen = (token, now) => Boolean(token && !token.consumedAt && !token.revokedAt && token.expiresAt > now);
const hasAdminAssignment = (db, userId) => db.venueUserRole.findFirst({
  where: { userId, role: { name: { in: [...ADMIN_ROLES] } } },
  select: { userId: true },
});

const passwordUpdate = (passwordHash, now) => ({
  status: 'active',
  passwordHash,
  passwordChangedAt: now,
  forcePasswordChange: false,
  failedLoginAttempts: 0,
  lockedUntil: null,
});

export const createAdminLifecycleService = ({
  config, prisma, transport, clock = () => new Date(), logger = defaultLogger,
}) => {
  const db = () => prisma || getPrisma();
  const emailConfig = config.adminEmail;
  const mail = transport || (emailConfig?.mode === 'resend' && createResendTransport(emailConfig));
  const cipher = mail && createAdminEmailCipher(emailConfig.outboxKey);
  let dispatching;

  const audit = (operation, details) => logger.info('Admin account lifecycle', { operation, ...details });

  const issueToken = async (tx, { credential, purpose, jobId, now, issuedBy = null }) => {
    const rawToken = randomBytes(32).toString('base64url');
    const token = await tx.adminLifecycleToken.create({
      data: {
        credentialId: credential.id, purpose, issuedBy, digest: digestToken(purpose, rawToken),
        createdAt: now, expiresAt: new Date(now.getTime() + (purpose === INVITATION ? 72 : 1) * HOUR),
      },
    });
    const payload = cipher.seal(jobId, buildAdminEmail({ config: emailConfig, email: credential.email, purpose, rawToken }));
    return { token, payload };
  };

  const resolveAdminSession = async (tx, principal, now) => {
    if (principal.authMethod !== 'admin_password') throw new ForbiddenError('Admin password sign-in required');
    const session = await tx.authSession.findUnique({ where: { id: principal.sessionId } });
    if (!isActiveSession(session, now) || session.userId !== principal.subject || session.authMethod !== 'admin_password') {
      throw new UnauthorizedError('Session is no longer active');
    }
    const credential = await tx.adminCredential.findUnique({
      where: { userId: principal.subject }, include: { user: { include: includeUserAuthContext } },
    });
    if (!canUseAdminCredential(credential)) throw new UnauthorizedError('Admin session is no longer active');
    return credential;
  };

  const confirm = async ({ token: rawToken, password, purpose, requestId }) => {
    if (typeof rawToken !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(rawToken)) throw invalidToken(purpose);
    const digest = digestToken(purpose, rawToken);
    const candidate = await db().adminLifecycleToken.findUnique({
      where: { digest },
      select: {
        expiresAt: true, consumedAt: true, revokedAt: true,
        credential: { select: { userId: true, passwordHash: true } },
      },
    });
    if (!isOpen(candidate, clock())) throw invalidToken(purpose);
    if (purpose === RESET && await verifyPasswordHash(password, candidate.credential.passwordHash)) {
      throw new BadRequestError('Choose a different password', { code: 'PASSWORD_UNCHANGED' });
    }
    const passwordHash = await createPasswordHash(password);
    const credential = await db().$transaction(async (tx) => {
      await lockAuthUser(tx, candidate.credential.userId);
      const token = await tx.adminLifecycleToken.findUnique({
        where: { digest }, include: { credential: { include: { user: true } } },
      });
      const now = clock();
      if (!isOpen(token, now) || token.purpose !== purpose) throw invalidToken(purpose);
      const account = token.credential;
      if (account.deletedAt || account.user.deletedAt || !await hasAdminAssignment(tx, account.userId)) {
        throw invalidToken(purpose);
      }
      if (purpose === INVITATION ? account.status !== 'pending_activation'
        : !canUseAdminCredential(account) || account.passwordHash !== candidate.credential.passwordHash) {
        throw invalidToken(purpose);
      }
      const consumed = await tx.adminLifecycleToken.updateMany({
        where: { id: token.id, consumedAt: null, revokedAt: null, expiresAt: { gt: now } },
        data: { consumedAt: now },
      });
      if (!consumed.count) throw invalidToken(purpose);
      await revokeLifecycleTokens(tx, { credentialId: account.id, now });
      await tx.adminCredential.update({ where: { id: account.id }, data: passwordUpdate(passwordHash, now) });
      if (purpose === INVITATION) {
        await tx.user.update({ where: { id: account.userId }, data: { onboardingCompletedAt: now } });
      }
      await revokeSessions(tx, { userId: account.userId, reason: purpose === RESET ? 'admin_password_reset' : 'admin_activation', now });
      return account;
    }).catch((error) => {
      if (error instanceof UnauthorizedError) throw invalidToken(purpose);
      throw error;
    });
    audit(purpose === INVITATION ? 'admin:activated' : 'admin:password_reset', { userId: credential.userId, requestId });
    return { next_step: 'admin_login' };
  };

  const prepareReset = async (job) => {
    if (clock().getTime() - job.createdAt.getTime() >= HOUR) return null;
    const { email } = cipher.open(job.id, job.payload);
    const candidate = await db().adminCredential.findUnique({ where: { email }, select: { userId: true } });
    if (!candidate) return null;
    return db().$transaction(async (tx) => {
      await lockAuthUser(tx, candidate.userId);
      const now = clock();
      const credential = await tx.adminCredential.findUnique({
        where: { email }, include: { user: true },
      });
      if (!canUseAdminCredential(credential) || credential.userId !== candidate.userId
        || !await hasAdminAssignment(tx, credential.userId)) return null;
      const recent = await tx.adminLifecycleToken.findFirst({
        where: {
          credentialId: credential.id, purpose: RESET,
          createdAt: { gt: new Date(now.getTime() - RESEND_COOLDOWN) },
        },
      });
      // A request submitted before a credential change must not mint a later reset link.
      if (recent || credential.createdAt > job.createdAt || (credential.emailChangedAt && credential.emailChangedAt >= job.createdAt)
        || (credential.passwordChangedAt && credential.passwordChangedAt >= job.createdAt)) return null;
      await revokeLifecycleTokens(tx, { credentialId: credential.id, purpose: RESET, now });
      const { token, payload } = await issueToken(tx, { credential, purpose: RESET, jobId: job.id, now });
      const update = await updateClaimedEmail(tx, job, { tokenId: token.id, payload });
      if (!update.count) throw new Error('Admin email claim expired');
      return { ...job, tokenId: token.id, payload };
    });
  };

  const deliverJob = async (initialJob) => {
    let job = initialJob;
    try {
      if (!job.tokenId) job = await prepareReset(job);
      if (!job) return finishAdminEmail(db(), initialJob, 'cancelled');
      const now = clock();
      const token = await db().adminLifecycleToken.findUnique({
        where: { id: job.tokenId }, include: { credential: { include: { user: true } } },
      });
      const credential = token?.credential;
      const eligible = token?.purpose === INVITATION
        ? credential.status === 'pending_activation' && !credential.deletedAt && !credential.user.deletedAt
        : canUseAdminCredential(credential);
      if (!isOpen(token, now) || !eligible || now.getTime() - token.createdAt.getTime() >= 12 * HOUR
        || !await hasAdminAssignment(db(), credential.userId)) return finishAdminEmail(db(), job, 'cancelled');
      if (job.attempts > MAX_DELIVERY_ATTEMPTS) return finishAdminEmail(db(), job, 'failed');
      await mail.send(cipher.open(job.id, job.payload), job.id);
      await finishAdminEmail(db(), job, 'accepted');
      audit('admin:email_accepted', { emailJobId: job.id, purpose: token.purpose });
    } catch (error) {
      const claimed = job || initialJob;
      const retry = claimed.attempts < MAX_DELIVERY_ATTEMPTS && error.retryable !== false;
      if (retry) {
        await updateClaimedEmail(db(), claimed, {
          nextAttemptAt: new Date(clock().getTime() + 2 ** (claimed.attempts - 1) * MINUTE),
          leaseId: null, leaseUntil: null,
        });
      } else {
        await finishAdminEmail(db(), claimed, 'failed');
      }
      logger.warn('Admin email dispatch failed', {
        operation: 'admin:email_failed', emailJobId: claimed.id, retry: Boolean(retry), providerStatus: error.status,
      });
    }
  };

  const drain = async () => {
    let processed = 0;
    while (processed < 10) {
      const job = await claimAdminEmail(db(), clock());
      if (!job) break;
      await deliverJob(job);
      processed++;
    }
    return { processed };
  };

  const dispatch = () => {
    if (!mail) return Promise.resolve({ processed: 0 });
    dispatching ||= drain().finally(() => { dispatching = undefined; });
    return dispatching;
  };

  const wakeDispatcher = () => {
    void dispatch().catch(() => logger.error('Admin email queue unavailable', { operation: 'admin:email_queue_error' }));
  };

  return {
    async queueManagementEmail(tx, { credential, purpose, now, issuedBy }) {
      if (!mail) throw unavailable();
      const jobId = randomUUID();
      const { token, payload } = await issueToken(tx, { credential, purpose, jobId, now, issuedBy });
      await tx.adminAuthEmail.create({ data: { id: jobId, tokenId: token.id, payload, createdAt: now, nextAttemptAt: now } });
      return token;
    },
    wakeDispatcher,
    async invite({ principal, email, name, venueId, role, resend, requestId }) {
      if (!isAdminRole(role)) throw new BadRequestError('Invalid admin role');
      const normalizedEmail = email.trim().toLowerCase();
      const invitation = await db().$transaction(async (tx) => {
        await lockAdminDirectory(tx);
        await lockAuthUser(tx, principal.subject);
        const now = clock();
        const actor = await resolveAdminSession(tx, principal, now);
        if (actor.forcePasswordChange) {
          throw new ForbiddenError('Change your password to continue', { code: 'FORCE_PASSWORD_CHANGE_REQUIRED' });
        }
        const assignment = actor.user.venueRoles.find((item) => item.venueId === venueId && item.role.name === Roles.SUPER_ADMIN
          && item.venue?.isActive && !item.venue.deletedAt);
        if (!assignment) throw new ForbiddenError('Only a super admin at this venue can invite administrators');
        if (!mail) throw unavailable();
        // Serialize creation for an email even when its credential does not exist yet.
        await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${normalizedEmail}, 0))`;
        let account = await tx.adminCredential.findUnique({ where: { email: normalizedEmail }, include: { user: { include: includeUserAuthContext } } });
        const created = !account;
        if (account) {
          const targetAssignment = account.user.venueRoles.find((entry) => entry.venueId === venueId && entry.role.name === role);
          if (!['pending_activation', 'withdrawn'].includes(account.status) || account.deletedAt || account.user.deletedAt || !targetAssignment || account.user.venueRoles.length !== 1) throw duplicateEmail();
          await lockAuthUser(tx, account.userId);
          account = await tx.adminCredential.findUnique({ where: { id: account.id } });
          if (!account || !['pending_activation', 'withdrawn'].includes(account.status) || account.deletedAt) throw duplicateEmail();
          if ((account.status === 'withdrawn' || account.invitationRevokedAt) && !resend) throw new ConflictError('Use resend to reopen this invitation', { code: 'INVITATION_REVOKED' });
          const previous = await tx.adminLifecycleToken.findFirst({
            where: { credentialId: account.id, purpose: INVITATION },
            orderBy: { createdAt: 'desc' }, include: { email: { select: { status: true } } },
          });
          if (isOpen(previous, now) && (!resend || now.getTime() - previous.createdAt.getTime() < RESEND_COOLDOWN)) {
            return { created: false, queued: false, delivery: previous.email?.status || 'pending', expiresAt: previous.expiresAt, userId: account.userId };
          }
          await revokeLifecycleTokens(tx, { credentialId: account.id, purpose: INVITATION, now });
          await tx.adminCredential.update({ where: { id: account.id }, data: { status: 'pending_activation', invitationRevokedAt: null } });
        } else {
          const roleRecord = await tx.role.findUniqueOrThrow({ where: { name: role } });
          const user = await tx.user.create({ data: { name } });
          account = await tx.adminCredential.create({
            data: { userId: user.id, email: normalizedEmail, createdBy: actor.userId },
          });
          await tx.venueUserRole.create({
            data: { userId: user.id, venueId, roleId: roleRecord.id, assignedBy: actor.userId },
          });
        }
        // Actor-wide issuance limit across instances and venues. Duplicates above are free.
        const recent = await tx.adminLifecycleToken.count({
          where: { purpose: INVITATION, issuedBy: actor.userId, createdAt: { gt: new Date(now.getTime() - 15 * MINUTE) } },
        });
        if (recent >= 10) throw new AppError('Too many invitations', 429, { code: 'RATE_LIMITED' });
        const jobId = randomUUID();
        const { token, payload } = await issueToken(tx, { credential: account, purpose: INVITATION, jobId, now, issuedBy: actor.userId });
        await tx.adminAuthEmail.create({ data: { id: jobId, tokenId: token.id, payload, createdAt: now, nextAttemptAt: now } });
        await auditManagement(tx, { principal, venueId, userId: account.userId, requestId, action: created ? 'admin:invited' : 'admin:invitation_reissued', resourceId: account.id });
        return { created, queued: true, delivery: 'pending', expiresAt: token.expiresAt, userId: account.userId };
      }).catch((error) => {
        if (error.code === 'P2002') throw duplicateEmail();
        throw error;
      });
      if (invitation.queued) {
        audit(invitation.created ? 'admin:invited' : 'admin:invitation_reissued', {
          actorId: principal.subject, userId: invitation.userId, venueId, requestId,
        });
        wakeDispatcher();
      }
      return invitation;
    },

    activate: (input) => confirm({ ...input, purpose: INVITATION }),
    resetPassword: (input) => confirm({ ...input, purpose: RESET }),

    async forgotPassword({ email }) {
      if (!mail) throw unavailable();
      const normalizedEmail = email.trim().toLowerCase();
      const now = clock();
      const id = randomUUID();
      const dedupeKey = cipher.recipientKey(normalizedEmail, Math.floor(now.getTime() / RESEND_COOLDOWN));
      await db().adminAuthEmail.createMany({
        data: { id, dedupeKey, payload: cipher.seal(id, { email: normalizedEmail }), createdAt: now, nextAttemptAt: now },
        skipDuplicates: true,
      });
      wakeDispatcher();
    },

    async changePassword({ principal, currentPassword, password, ipAddress, userAgent, requestId }) {
      const candidate = await db().adminCredential.findUnique({ where: { userId: principal.subject } });
      const invalidPassword = () => new BadRequestError('Current password is incorrect', { code: 'INVALID_CURRENT_PASSWORD' });
      if (!canUseAdminCredential(candidate) || !await verifyPasswordHash(currentPassword, candidate.passwordHash)) throw invalidPassword();
      if (await verifyPasswordHash(password, candidate.passwordHash)) {
        throw new BadRequestError('Choose a different password', { code: 'PASSWORD_UNCHANGED' });
      }
      const passwordHash = await createPasswordHash(password);
      const response = await db().$transaction(async (tx) => {
        await lockAuthUser(tx, principal.subject);
        const now = clock();
        const account = await resolveAdminSession(tx, principal, now);
        const { role, permissions } = flattenAuthContext(account.user);
        if (!isAdminRole(role)) throw new ForbiddenError('Admin role assignment required');
        if (account.passwordHash !== candidate.passwordHash) throw invalidPassword();
        await tx.adminCredential.update({ where: { id: account.id }, data: passwordUpdate(passwordHash, now) });
        await revokeLifecycleTokens(tx, { credentialId: account.id, now });
        await revokeSessions(tx, { userId: account.userId, reason: 'admin_password_changed', now });
        const pair = await createSessionPair({
          repository: createAuthRepository({ prisma: tx }), config, userId: account.userId,
          authMethod: 'admin_password', ipAddress, userAgent, now,
        });
        return {
          ...pair,
          user: {
            id: account.userId, email: account.email, name: account.user.name, phone: account.user.phone,
            role, permissions, onboarding_complete: Boolean(account.user.onboardingCompletedAt), force_password_change: false,
          },
          next_step: 'admin_dashboard',
        };
      });
      audit('admin:password_changed', { userId: principal.subject, requestId });
      return response;
    },

    dispatch,

    async purge() {
      const now = clock().getTime();
      const cutoff = new Date(now - 7 * 24 * HOUR);
      await db().adminAuthEmail.updateMany({
        where: {
          status: 'pending',
          OR: [
            { createdAt: { lt: new Date(now - 12 * HOUR) } },
            { tokenId: null, createdAt: { lt: new Date(now - HOUR) } },
            { token: { expiresAt: { lte: new Date(now) } } },
          ],
        },
        data: { status: 'cancelled', payload: null, leaseId: null, leaseUntil: null },
      });
      const emails = await db().adminAuthEmail.deleteMany({ where: { createdAt: { lt: cutoff } } });
      const tokens = await db().adminLifecycleToken.deleteMany({ where: { expiresAt: { lt: cutoff } } });
      const phoneChallenges = await db().phoneChangeChallenge.deleteMany({ where: { expiresAt: { lte: new Date(now) } } });
      return { deletedAdminEmails: emails.count, deletedAdminLifecycleTokens: tokens.count, deletedPhoneChangeChallenges: phoneChallenges.count };
    },
  };
};
