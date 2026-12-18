import { getPrisma } from '../../lib/prisma.js';
import { ADMIN_ROLES, Permissions, Roles } from '../../shared/auth-constants.js';
import { auditManagement, lockAdminDirectory, lockManagedUsers, requireManagementPermission } from '../../shared/admin-management.js';
import { BadRequestError, ConflictError, ForbiddenError, NotFoundError } from '../../utils/api-error.js';
import { buildPagination } from '../../utils/pagination.js';
import { revokeLifecycleTokens } from './admin-lifecycle.repository.js';
import { revokeSessions } from './session.repository.js';

const assignmentInclude = { role: true, venue: true };
const include = {
  user: { include: { venueRoles: { include: assignmentInclude } } },
  lifecycleTokens: { where: { purpose: 'invitation' }, orderBy: { createdAt: 'desc' }, take: 1, include: { email: { select: { status: true } } } },
};
const effectiveStatus = (account, now) => {
  if (account.status === 'locked' && account.lockedUntil <= now) return 'active';
  if (account.status === 'pending_activation') {
    if (account.invitationRevokedAt) return 'invitation_revoked';
    const token = account.lifecycleTokens[0];
    return token && !token.revokedAt && !token.consumedAt && token.expiresAt > now ? 'invited' : 'invitation_expired';
  }
  return account.status;
};
const serialize = (account, venueId, now) => ({
  id: account.userId, name: account.user.name, email: account.email,
  role: account.user.venueRoles.find((entry) => entry.venueId === venueId).role.name,
  status: effectiveStatus(account, now), locked_until: account.lockedUntil,
  force_password_change: account.forcePasswordChange,
  created_at: account.createdAt, last_login_at: account.lastLoginAt,
  invitation: account.lifecycleTokens[0] ? {
    expires_at: account.lifecycleTokens[0].expiresAt,
    delivery: account.lifecycleTokens[0].email?.status ?? null,
  } : null,
});
const invalidState = () => new ConflictError('Account cannot perform this transition', { code: 'INVALID_ACCOUNT_STATE' });
const missing = () => new NotFoundError('Admin account not found');

export function createAdminAccountsService({ prisma, adminLifecycle, clock = () => new Date() }) {
  const db = () => prisma || getPrisma();
  const scope = (venueId) => ({ deletedAt: null, user: { deletedAt: null, venueRoles: { some: { venueId, role: { name: { in: [...ADMIN_ROLES] } } } } } });
  const requirePermission = (tx, principal, venueId, now) => requireManagementPermission(tx, principal, venueId, Permissions.MANAGE_COURTS, now, true);

  async function protectSuperAdmin(tx, account, venueId, now) {
    const superAdmin = account.user.venueRoles.find((entry) => entry.venueId === venueId && entry.role.name === Roles.SUPER_ADMIN);
    if (!superAdmin || !superAdmin.venue.isActive || superAdmin.venue.deletedAt) return;
    const count = await tx.adminCredential.count({ where: {
      ...scope(venueId), userId: { not: account.userId }, passwordHash: { not: null }, forcePasswordChange: false,
      OR: [{ status: 'active' }, { status: 'locked', lockedUntil: { lte: now } }],
      user: { deletedAt: null, venueRoles: { some: { venueId, role: { name: Roles.SUPER_ADMIN } } } },
    } });
    if (!count) throw new ConflictError('The venue must retain a usable Super Admin', { code: 'LAST_SUPER_ADMIN' });
  }

  return {
    async list({ principal, venueId, query }) {
      const now = clock();
      await requirePermission(db(), principal, venueId, now);
      const where = scope(venueId);
      if (query.role) where.user.venueRoles.some.role.name = query.role;
      if (query.status === 'active') where.OR = [{ status: 'active' }, { status: 'locked', lockedUntil: { lte: now } }];
      else if (query.status === 'locked') Object.assign(where, { status: 'locked', lockedUntil: { gt: now } });
      else if (query.status === 'invitation_revoked') Object.assign(where, { status: 'pending_activation', invitationRevokedAt: { not: null } });
      else if (query.status === 'invited') Object.assign(where, { status: 'pending_activation', invitationRevokedAt: null, lifecycleTokens: { some: { purpose: 'invitation', revokedAt: null, consumedAt: null, expiresAt: { gt: now } } } });
      else if (query.status === 'invitation_expired') Object.assign(where, { status: 'pending_activation', invitationRevokedAt: null, lifecycleTokens: { none: { purpose: 'invitation', revokedAt: null, consumedAt: null, expiresAt: { gt: now } } } });
      else if (query.status) where.status = query.status;
      const total = await db().adminCredential.count({ where });
      const { skip, limit, pagination } = buildPagination(query, total);
      const accounts = await db().adminCredential.findMany({ where, include, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: limit });
      return { rows: accounts.map((account) => serialize(account, venueId, now)), pagination };
    },

    async mutate({ principal, venueId, id, operation, input = {}, requestId }) {
      const result = await db().$transaction(async (tx) => {
        await lockAdminDirectory(tx);
        // Resolve the target in venue scope before locking it, then read its current state.
        await requirePermission(tx, principal, venueId, clock());
        if (!await tx.adminCredential.findFirst({ where: { ...scope(venueId), userId: id }, select: { id: true } })) throw missing();
        await lockManagedUsers(tx, principal.subject, id);
        const now = clock();
        const actorRole = await requirePermission(tx, principal, venueId, now);
        const account = await tx.adminCredential.findFirst({ where: { ...scope(venueId), userId: id }, include });
        if (!account) throw missing();
        const localRole = account.user.venueRoles.find((entry) => entry.venueId === venueId).role.name;
        const roleChanged = operation === 'update' && input.role && input.role !== localRole;
        const globalChange = operation !== 'update' || input.email !== undefined || input.name !== undefined;
        if (localRole === Roles.SUPER_ADMIN || input.role === Roles.SUPER_ADMIN) {
          if (actorRole !== Roles.SUPER_ADMIN) throw new ForbiddenError('Super Admin authority required');
        }
        if (globalChange) {
          for (const assignment of account.user.venueRoles.filter((entry) => ADMIN_ROLES.includes(entry.role.name))) {
            const authority = await requirePermission(tx, principal, assignment.venueId, now);
            if (assignment.role.name === Roles.SUPER_ADMIN && authority !== Roles.SUPER_ADMIN) throw new ForbiddenError('Super Admin authority required at every affected venue');
          }
        }
        if (principal.subject === id && (operation !== 'update' || roleChanged || input.email !== undefined)) throw new ForbiddenError('Use another authorized administrator for this action', { code: 'SELF_MANAGEMENT_FORBIDDEN' });
        const pending = account.status === 'pending_activation';
        const data = {};
        let queuePurpose;
        let revoke = false;
        let revokeTokens = false;
        const metadata = {};
        switch (operation) {
          case 'update': {
            if (account.status === 'withdrawn') throw invalidState();
            if (roleChanged) {
              await protectSuperAdmin(tx, account, venueId, now);
              const role = await tx.role.findUnique({ where: { name: input.role } });
              if (!role) throw new BadRequestError('Unknown role');
              await tx.venueUserRole.update({ where: { userId_venueId: { userId: id, venueId } }, data: { roleId: role.id, assignedBy: principal.subject, assignedAt: now } });
              metadata.role = { from: localRole, to: input.role };
            }
            if (input.name !== undefined && input.name !== account.user.name) {
              await tx.user.update({ where: { id }, data: { name: input.name } });
              metadata.name_changed = true;
            }
            if (input.email !== undefined && input.email !== account.email) {
              data.email = input.email;
              data.emailChangedAt = now;
              metadata.email_changed = true;
              revoke = true; revokeTokens = true;
              if (pending) { queuePurpose = 'invitation'; data.invitationRevokedAt = null; }
            }
            break;
          }
          case 'suspend':
            if (account.status === 'suspended') return { account: serialize(account, venueId, now) };
            if (!['active', 'locked'].includes(account.status)) throw invalidState();
            for (const assignment of account.user.venueRoles) await protectSuperAdmin(tx, account, assignment.venueId, now);
            Object.assign(data, { status: 'suspended', lockedUntil: null, failedLoginAttempts: 0, emailChangedAt: now });
            revoke = true; revokeTokens = true; metadata.reason = input.reason;
            break;
          case 'activate':
            if (account.status === 'active') return { account: serialize(account, venueId, now) };
            if (account.status !== 'suspended' || !account.passwordHash) throw invalidState();
            Object.assign(data, { status: 'active', lockedUntil: null, failedLoginAttempts: 0 });
            break;
          case 'unlock':
            if (account.status === 'active') return { account: serialize(account, venueId, now) };
            if (account.status !== 'locked') throw invalidState();
            Object.assign(data, { status: 'active', lockedUntil: null, failedLoginAttempts: 0 });
            break;
          case 'force-password-reset': {
            if (!['active', 'locked'].includes(account.status)) throw invalidState();
            const openReset = account.forcePasswordChange && await tx.adminLifecycleToken.findFirst({ where: { credentialId: account.id, purpose: 'password_reset', consumedAt: null, revokedAt: null, expiresAt: { gt: now } }, include: { email: { select: { status: true } } } });
            if (openReset && (!['failed', 'cancelled'].includes(openReset.email?.status) || now - openReset.createdAt < 300000)) return { account: serialize(account, venueId, now), queued: false };
            for (const assignment of account.user.venueRoles) await protectSuperAdmin(tx, account, assignment.venueId, now);
            data.forcePasswordChange = true; data.emailChangedAt = now;
            revoke = true; revokeTokens = true; queuePurpose = 'password_reset';
            break;
          }
          case 'revoke-invitation':
          case 'withdraw-invitation':
            if (account.status === 'withdrawn' && operation === 'withdraw-invitation') return { account: serialize(account, venueId, now) };
            if (!pending) throw invalidState();
            if (operation === 'revoke-invitation' && account.invitationRevokedAt) return { account: serialize(account, venueId, now) };
            data.invitationRevokedAt = now;
            if (operation === 'withdraw-invitation') data.status = 'withdrawn';
            revokeTokens = true;
            break;
          default: throw new BadRequestError('Unknown account operation');
        }
        if (Object.keys(data).length) await tx.adminCredential.update({ where: { id: account.id }, data });
        if (revokeTokens) await revokeLifecycleTokens(tx, { credentialId: account.id, now });
        if (revoke) await revokeSessions(tx, { userId: id, authMethod: 'admin_password', reason: `admin_${operation}`, now });
        if (queuePurpose) await adminLifecycle.queueManagementEmail(tx, { credential: { ...account, ...data }, purpose: queuePurpose, now, issuedBy: principal.subject });
        if (Object.keys(data).length || Object.keys(metadata).length) await auditManagement(tx, { principal, venueId, userId: id, requestId, action: `admin:${operation}`, resourceId: account.id, metadata });
        const updated = await tx.adminCredential.findUniqueOrThrow({ where: { id: account.id }, include });
        return { account: serialize(updated, venueId, now), queued: Boolean(queuePurpose) };
      }).catch((error) => {
        if (error.code === 'P2002') throw new ConflictError('Email already exists', { code: 'EMAIL_ALREADY_EXISTS' });
        throw error;
      });
      if (result.queued) adminLifecycle.wakeDispatcher();
      return result;
    },
  };
}
