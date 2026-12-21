import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { getPrisma } from '../../lib/prisma.js';
import { Permissions } from '../../shared/auth-constants.js';
import { auditManagement, lockManagedUsers, requireCustomerGlobalPermission, requireManagementPermission } from '../../shared/admin-management.js';
import { lockPhoneNumbers } from '../../shared/phone-user.js';
import { AppError, BadRequestError, ConflictError, NotFoundError } from '../../utils/api-error.js';
import { buildPagination } from '../../utils/pagination.js';
import { createOtpHash, verifyOtpHash } from '../auth/auth.utils.js';
import { resolveOtpCode } from '../auth/auth.service.js';
import { createOtpProvider } from '../auth/otp.provider.js';
import { revokeSessions } from '../auth/session.repository.js';
import { serializeModerationInstance } from '../rewards/rewards.service.js';
import { serializeBookingSummary, serializeWalletTransaction } from './users.repository.js';
import { issueAdministrativeWalletCredit } from './wallet-credit.js';

const bookingScope = (venueId) => ({ venueId, bookingType: { not: 'admin_block' } });
const customerScope = (venueId) => ({ deletedAt: null, phone: { not: null }, bookings: { some: bookingScope(venueId) } });
const profile = (user) => ({ id: user.id, name: user.name, phone: user.phone, phone_verified: user.isPhoneVerified });
const duplicatePhone = () => new ConflictError('Phone number already belongs to an account', { code: 'PHONE_ALREADY_EXISTS' });
const invalidChallenge = () => new BadRequestError('Verification code is invalid or expired', { code: 'INVALID_PHONE_VERIFICATION' });
const walletEntry = (entry) => ({ ...serializeWalletTransaction(entry), booking_id: entry.bookingId, venue_id: entry.issuanceVenueId || entry.booking?.venueId || null });
const bookingInclude = { venue: { select: { id: true, name: true, slug: true } }, slots: { include: { court: { select: { name: true } } } }, review: { select: { id: true } } };

export function createAdminUsersService({ config, prisma, otpProvider = createOtpProvider({ config }), clock = () => new Date() }) {
  const db = () => prisma || getPrisma();
  const authority = (tx, context, permission) => requireManagementPermission(tx, context.principal, context.venueId, permission, clock());
  async function customer(tx, { id, venueId }) {
    const user = await tx.user.findFirst({ where: { ...customerScope(venueId), id } });
    if (!user) throw new NotFoundError('Customer not found');
    return user;
  }
  async function lockCustomer(tx, context, permission) {
    await authority(tx, context, permission);
    await customer(tx, context);
    await lockManagedUsers(tx, context.id, context.principal.subject);
    await requireCustomerGlobalPermission(tx, { principal: context.principal, venueId: context.venueId, userId: context.id, permission, clock });
    return customer(tx, context);
  }
  return {
    async lookup(context) {
      await authority(db(), context, Permissions.MANAGE_BOOKINGS);
      const user = await db().user.findFirst({ where: { ...customerScope(context.venueId), phone: context.query.phone } });
      return user ? [profile(user)] : [];
    },
    async bookings(context) {
      await authority(db(), context, Permissions.MANAGE_BOOKINGS);
      await customer(db(), context);
      const where = { ...bookingScope(context.venueId), userId: context.id, ...(context.query.status ? { status: context.query.status } : {}) };
      const { skip, limit, pagination } = buildPagination(context.query, await db().booking.count({ where }));
      const rows = await db().booking.findMany({ where, include: bookingInclude, orderBy: [{ slotDate: 'desc' }, { sessionStartTime: 'desc' }, { id: 'desc' }], skip, take: limit });
      return { rows: rows.map(serializeBookingSummary), pagination };
    },
    async rewards(context) {
      await authority(db(), context, Permissions.MANAGE_BOOKINGS);
      await customer(db(), context);
      const where = { userId: context.id, booking: { venueId: context.venueId }, mechanism: { venueId: context.venueId } };
      const { skip, limit, pagination } = buildPagination(context.query, await db().rewardInstance.count({ where }));
      const rows = await db().rewardInstance.findMany({ where, include: { mechanism: { select: { name: true } }, booking: { select: { id: true, slotDate: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: limit });
      return { rows: rows.map(serializeModerationInstance), pagination };
    },
    async wallet(context) {
      return db().$transaction(async (tx) => {
        const user = await lockCustomer(tx, context, Permissions.ISSUE_CREDITS);
        const where = { userId: user.id };
        const { skip, limit, pagination } = buildPagination(context.query, await tx.walletTransaction.count({ where }));
        const rows = await tx.walletTransaction.findMany({ where, include: { booking: { select: { venueId: true } } }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], skip, take: limit });
        return { balance: Number(user.walletCredits), currency: 'INR', rows: rows.map(walletEntry), pagination };
      });
    },
    async credits(context) {
      const { id, venueId, principal, requestKey, input, requestId } = context;
      return db().$transaction(async (tx) => {
        await authority(tx, context, Permissions.ISSUE_CREDITS);
        const key = `${venueId}:${principal.subject}:${requestKey}`;
        await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(${key}, 192))`;
        const user = await lockCustomer(tx, context, Permissions.ISSUE_CREDITS);
        const amount = new Prisma.Decimal(input.amount.toFixed(2));
        if (await tx.adminAuditEvent.findFirst({
          where: { venueId, actorId: principal.subject, action: 'booking:cancelled', metadata: { path: ['request_key'], equals: requestKey } },
        })) throw new ConflictError('Submission key was used for a booking cancellation', { code: 'IDEMPOTENCY_KEY_REUSED' });
        const replay = await tx.walletTransaction.findFirst({ where: { issuanceVenueId: venueId, issuedBy: principal.subject, requestKey } });
        if (replay) {
          if (replay.userId !== id || !replay.amount.equals(amount) || replay.reason !== input.reason || replay.bookingId !== (input.booking_id ?? null)) throw new ConflictError('Submission key was used for another credit', { code: 'IDEMPOTENCY_KEY_REUSED' });
          return { replay: true, entry: walletEntry(replay) };
        }
        if (input.booking_id && !await tx.booking.findFirst({ where: { ...bookingScope(venueId), id: input.booking_id, userId: id }, select: { id: true } })) throw new NotFoundError('Booking not found');
        const entry = await issueAdministrativeWalletCredit(tx, {
          user, amount, bookingId: input.booking_id, reason: input.reason, venueId, actorId: principal.subject, requestKey,
        });
        await auditManagement(tx, { principal, venueId, userId: id, action: 'customer:credit_issued', resourceId: entry.id, requestId, metadata: { amount: amount.toFixed(2), booking_id: input.booking_id ?? null } });
        await tx.notification.create({ data: { walletTransactionId: entry.id, venueId, userId: id, type: 'wallet_credit_issued', scheduledFor: clock() } });
        return { replay: false, entry: walletEntry(entry) };
      });
    },
    async initiatePhoneChange(context) {
      const { principal, venueId, id, input } = context;
      await authority(db(), context, Permissions.MANAGE_COURTS);
      const code = resolveOtpCode(config);
      const otpHash = await createOtpHash(code);
      const challenge = await db().$transaction(async (tx) => {
        await lockPhoneNumbers(tx, input.phone);
        const user = await lockCustomer(tx, context, Permissions.MANAGE_COURTS);
        if (user.phone === input.phone) throw new BadRequestError('Enter a different phone number');
        if (await tx.user.findUnique({ where: { phone: input.phone }, select: { id: true } })) throw duplicatePhone();
        const now = clock();
        const previous = await tx.phoneChangeChallenge.findUnique({ where: { userId: id } });
        if (previous && now - previous.createdAt < 60000) throw new AppError('Wait before requesting another code', 429, { code: 'RATE_LIMITED' });
        const recent = await tx.phoneChangeChallenge.count({ where: { newPhone: input.phone, createdAt: { gt: new Date(now.getTime() - 60000) } } });
        if (recent) throw new AppError('Wait before requesting another code', 429, { code: 'RATE_LIMITED' });
        const data = { id: randomUUID(), actorId: principal.subject, venueId, oldPhone: user.phone, newPhone: input.phone, otpHash, attempts: 0, createdAt: now, expiresAt: new Date(now.getTime() + config.otp.ttlSeconds * 1000) };
        return tx.phoneChangeChallenge.upsert({ where: { userId: id }, create: { ...data, userId: id }, update: data });
      });
      try { await otpProvider.sendOtp({ phone: input.phone, code, purpose: 'phone_change' }); }
      catch {
        await db().phoneChangeChallenge.deleteMany({ where: { id: challenge.id } });
        throw new AppError('Phone verification delivery temporarily unavailable', 503);
      }
      return { challenge_id: challenge.id, expires_at: challenge.expiresAt };
    },
    async updatePhone(context) {
      const { id, venueId, principal, input, requestId } = context;
      await authority(db(), context, Permissions.MANAGE_COURTS);
      const original = await customer(db(), context);
      const result = await db().$transaction(async (tx) => {
        await lockPhoneNumbers(tx, original.phone, input.phone);
        const user = await lockCustomer(tx, context, Permissions.MANAGE_COURTS);
        if (user.phone !== original.phone) throw invalidChallenge();
        const challenge = await tx.phoneChangeChallenge.findUnique({ where: { userId: id } });
        const now = clock();
        if (!challenge || challenge.id !== input.challenge_id || challenge.actorId !== principal.subject || challenge.venueId !== venueId || challenge.oldPhone !== user.phone || challenge.newPhone !== input.phone || challenge.expiresAt <= now || challenge.attempts >= config.otp.maxAttempts) throw invalidChallenge();
        if (!await verifyOtpHash(input.otp, challenge.otpHash)) {
          await tx.phoneChangeChallenge.update({ where: { id: challenge.id }, data: { attempts: { increment: 1 } } });
          return null;
        }
        if (await tx.user.findUnique({ where: { phone: input.phone }, select: { id: true } })) throw duplicatePhone();
        const updated = await tx.user.update({ where: { id }, data: { phone: input.phone, isPhoneVerified: true } });
        await tx.otpRequest.deleteMany({ where: { phone: { in: [user.phone, input.phone] }, verifiedAt: null } });
        await tx.phoneChangeChallenge.delete({ where: { id: challenge.id } });
        await revokeSessions(tx, { userId: id, authMethod: 'customer_otp', reason: 'customer_phone_changed', now });
        await auditManagement(tx, { principal, venueId, userId: id, action: 'customer:phone_changed', requestId, metadata: { old_suffix: user.phone.slice(-4), new_suffix: input.phone.slice(-4) } });
        return profile(updated);
      }).catch((error) => { if (error.code === 'P2002') throw duplicatePhone(); throw error; });
      if (!result) throw invalidChallenge();
      return result;
    },
  };
}
