import { auditManagement, requireManagementPermission } from '../../shared/admin-management.js';
import { withVenueCalendarLock } from '../venues/venue-calendar-lock.js';
import { getPrisma } from '../../lib/prisma.js';
import { buildPagination } from '../../utils/pagination.js';

export const createRewardsRepository = ({ prisma } = {}) => {
  const db = () => prisma || getPrisma();

  return {
    async adminWrite(context, permission, action, work) {
      const { venueId, principal } = context;
      const write = async tx => {
        await requireManagementPermission(tx, principal, venueId, permission);
        const result = await work(tx);
        await auditManagement(tx, {
          ...context, action, resourceId: result.id || result.instance_id,
          userId: result.userId || principal.subject,
        });
        return result;
      };
      return context.instanceId ? db().$transaction(write)
        : withVenueCalendarLock({ db: db(), venueId, edit: true }, write);
    },

    // ── Issuance (runs inside the booking-confirmation transaction) ──────

    async findActiveMechanisms({ tx, venueId, triggerEvent, now }) {
      return (tx || db()).rewardMechanism.findMany({
        where: {
          venueId,
          triggerEvent,
          isActive: true,
          deletedAt: null,
          OR: [{ validFrom: null }, { validFrom: { lte: now } }],
          AND: [{ OR: [{ validUntil: null }, { validUntil: { gt: now } }] }],
        },
      });
    },

    async createInstance({ tx, data }) {
      return (tx || db()).rewardInstance.create({ data });
    },

    // ── Customer reads ────────────────────────────────────────────────────

    async getUserInstances({ userId, status, bookingId, page, limit }) {
      const where = { userId, ...(status && { status }), ...(bookingId && { bookingId }) };
      const [total, instances] = await db().$transaction([
        db().rewardInstance.count({ where }),
        db().rewardInstance.findMany({
          where, skip: (page - 1) * limit, take: limit,
          include: {
            mechanism: { select: { name: true } },
            booking: { select: { id: true, slotDate: true } },
          },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        }),
      ], { isolationLevel: 'RepeatableRead' });
      return { total, instances };
    },

    async getInstanceById({ instanceId, tx, venueId }) {
      return (tx || db()).rewardInstance.findFirst({
        where: { id: instanceId, ...(venueId && { mechanism: { venueId }, booking: { venueId } }) },
        include: {
          mechanism: { select: { name: true, venueId: true } },
          booking: { select: { id: true, slotDate: true } },
        },
      });
    },

    // ── Reveal (single transaction) ───────────────────────────────────────

    /**
     * Atomically reveals an instance and stamps voucher issuance data. The
     * status guard on `updateMany` is the concurrency gate: of two simultaneous
     * reveals only one observes `count === 1`; the loser sees 0 and is reported
     * as a conflict. Voucher-code assignment happens in the same transaction,
     * so a failure rolls everything back and the instance stays pending.
     */
    async revealInstance({ instanceId, now, voucher }) {
      return db().$transaction(async (tx) => {
        const claimed = await tx.rewardInstance.updateMany({
          where: { id: instanceId, status: 'pending' },
          data: { status: 'revealed', revealedAt: now },
        });
        if (claimed.count === 0) {
          return { claimed: false };
        }

        const instance = await tx.rewardInstance.update({
          where: { id: instanceId },
          data: voucher
            ? {
                voucherCode: voucher.code,
                voucherValidUntil: voucher.validUntil,
                outcome: voucher.outcome,
              }
            : {},
          include: { mechanism: { select: { name: true, venueId: true } } },
        });

        return { claimed: true, instance };
      });
    },

    // ── Voucher redemption (staff) ────────────────────────────────────────

    /**
     * Marks a revealed voucher redeemed. The `redeemedAt: null` guard makes
     * redemption first-wins under concurrency: a second stall scan sees
     * count 0 and reports "already redeemed" instead of double-honoring.
     */
    async redeemVoucher({ tx, instanceId, now, note }) {
      return tx.rewardInstance.updateMany({
        where: { id: instanceId, status: 'revealed', redeemedAt: null },
        data: { redeemedAt: now, redemptionNote: note ?? null },
      });
    },

    // ── Expiry ────────────────────────────────────────────────────────────

    async sweepExpiredInstances({ now, limit }) {
      const candidates = await db().rewardInstance.findMany({
        where: { status: 'pending', expiresAt: { lte: now } },
        select: { id: true },
        take: limit,
      });
      if (candidates.length === 0) return { count: 0 };

      return db().rewardInstance.updateMany({
        where: { id: { in: candidates.map((row) => row.id) }, status: 'pending' },
        data: { status: 'expired' },
      });
    },

    async expireInstance({ tx = db(), instanceId }) {
      return tx.rewardInstance.updateMany({
        where: { id: instanceId, status: 'pending' },
        data: { status: 'expired' },
      });
    },

    // ── Mechanism management ──────────────────────────────────────────────

    async getVenueMechanisms({ venueId }) {
      return db().rewardMechanism.findMany({
        where: { venueId, deletedAt: null },
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
      });
    },

    async getMechanismById({ tx, mechanismId, venueId }) {
      return tx.rewardMechanism.findFirst({
        where: { id: mechanismId, venueId, deletedAt: null },
      });
    },

    async createMechanism({ tx, data }) {
      return tx.rewardMechanism.create({ data });
    },

    async updateMechanism({ tx, mechanismId, data }) {
      return tx.rewardMechanism.update({
        where: { id: mechanismId },
        data,
      });
    },

    // ── Moderation listing ────────────────────────────────────────────────

    async getModerationInstances({ venueId, search, sort, direction = 'desc', status, mechanismId, voucherCode, redeemed, page, limit }) {
      const where = {
        mechanism: { venueId }, booking: { venueId },
        ...(search && { OR: [
          { user: { name: { contains: search, mode: 'insensitive' } } },
          { outcome: { path: ['label'], string_contains: search, mode: 'insensitive' } },
        ] }),
        ...(status ? { status } : {}),
        ...(mechanismId ? { mechanismId } : {}),
        ...(voucherCode ? { voucherCode } : {}),
        ...(redeemed === true ? { redeemedAt: { not: null } } : {}),
        ...(redeemed === false ? { redeemedAt: null } : {}),
      };
      return db().$transaction(async tx => {
        const total = await tx.rewardInstance.count({ where });
        const { skip, limit: take, pagination } = buildPagination({ page, limit }, total, { clamp: true });
        const instances = await tx.rewardInstance.findMany({
          where, skip, take,
          include: {
            mechanism: { select: { name: true } },
            user: { select: { id: true, name: true, phone: true } },
            booking: { select: { id: true, slotDate: true } },
          },
          orderBy: [
            sort === 'userName' ? { user: { name: direction } } :
              sort === 'expiresAt' ? { expiresAt: direction } : { createdAt: 'desc' },
            { id: 'asc' },
          ],
        });
        return { instances, pagination };
      }, { isolationLevel: 'RepeatableRead' });
    },
  };
};
