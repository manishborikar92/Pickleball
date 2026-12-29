import { Roles, ADMIN_ROLES } from './auth-constants.js';
import { ConflictError, ForbiddenError, UnauthorizedError } from '../utils/api-error.js';
import { canUseAdminCredential, isActiveSession, lockAuthUser } from '../modules/auth/session.repository.js';

export async function lockManagedUsers(tx, ...userIds) {
  for (const id of [...new Set(userIds)].sort()) await lockAuthUser(tx, id);
}

export async function lockAdminDirectory(tx) {
  await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(781691203)`;
}

export async function requireManagementPermission(db, principal, venueId, permission, now = new Date(), allowSuperAdmin = false) {
  if (principal.authMethod !== 'admin_password') throw new ForbiddenError('Admin password sign-in required', { code: 'ADMIN_SESSION_REQUIRED' });
  const session = await db.authSession.findUnique({ where: { id: principal.sessionId }, include: { user: { include: { adminCredential: true } } } });
  if (!isActiveSession(session, now) || session.userId !== principal.subject || session.authMethod !== 'admin_password'
    || session.user.deletedAt || !canUseAdminCredential(session.user.adminCredential)) throw new UnauthorizedError('Session is no longer active');
  if (session.user.adminCredential.forcePasswordChange) throw new ForbiddenError('Change your password to continue', { code: 'FORCE_PASSWORD_CHANGE_REQUIRED' });
  const assignment = await db.venueUserRole.findFirst({ where: { userId: principal.subject, venueId, venue: { isActive: true, deletedAt: null }, role: { name: { in: [...ADMIN_ROLES] } } }, include: { role: { include: { permissions: { include: { permission: true } } } } } });
  if (!assignment || !((allowSuperAdmin && assignment.role.name === Roles.SUPER_ADMIN) || assignment.role.permissions.some(({ permission: item }) => item.key === permission))) {
    throw new ForbiddenError('Missing required venue permission');
  }
  return assignment.role.name;
}

export async function requireCustomerGlobalPermission(tx, { principal, venueId, userId, permission, clock = () => new Date() }) {
  await requireManagementPermission(tx, principal, venueId, permission, clock());
  const bookings = await tx.booking.findMany({
    where: { userId, bookingType: { not: 'admin_block' } },
    distinct: ['venueId'], select: { venueId: true },
  });
  const credits = await tx.walletTransaction.findMany({
    where: { userId, issuanceVenueId: { not: null } },
    distinct: ['issuanceVenueId'], select: { issuanceVenueId: true },
  });
  const venues = new Set([...bookings.map((row) => row.venueId), ...credits.map((row) => row.issuanceVenueId)]);
  for (const associatedVenue of venues) {
    if (associatedVenue !== venueId) {
      await requireManagementPermission(tx, principal, associatedVenue, permission, clock());
    }
  }
}

export async function auditManagement(tx, { principal, venueId, userId, action, resourceId, requestId, metadata = {} }) {
  return tx.adminAuditEvent.create({ data: { actorId: principal.subject, subjectUserId: userId, venueId, action, resourceId, requestId, metadata } });
}

export function nextRevision(current, expected, now = new Date()) {
  if ((current?.updatedAt.toISOString() ?? null) !== expected) {
    throw new ConflictError('Another administrator changed this record. Reload and review the latest values.', {
      code: 'STALE_ADMIN_EDIT',
    });
  }
  return current ? new Date(Math.max(now.getTime(), current.updatedAt.getTime() + 1)) : now;
}

export async function auditConfiguration(tx, context, action, resourceId, metadata = {}) {
  return auditManagement(tx, {
    ...context, action, resourceId, metadata, userId: context.principal.subject,
  });
}
