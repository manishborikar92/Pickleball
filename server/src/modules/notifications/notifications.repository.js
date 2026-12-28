import { auditConfiguration, requireManagementPermission } from '../../shared/admin-management.js';
import { Permissions } from '../../shared/auth-constants.js';
import { getPrisma } from '../../lib/prisma.js';
import { buildPagination } from '../../utils/pagination.js';
import {
  DEFAULT_DISPATCH_LIMIT,
  DEFAULT_MAX_ATTEMPTS,
  NotificationStatus,
  NotificationType,
  RETRY_BACKOFF_MS,
  REVIEW_MAX_DELAY_MS,
} from './notifications.constants.js';

const isUniqueConflict = (error) => error?.code === 'P2002';

export function voidBookingNotifications(tx, bookingId) {
  return tx.notification.updateMany({
    where: { bookingId, status: { in: [NotificationStatus.SCHEDULED, NotificationStatus.SENDING] } },
    data: { status: NotificationStatus.CANCELLED, lastError: 'Booking cancelled', nextRetryAt: null },
  });
}

/**
 * Notifications outbox repository. The `tx`-accepting methods are called inside
 * the booking-confirmation transaction (atomic scheduling); the rest back the
 * dispatcher and admin surfaces. See docs/adrs/ADR-011.
 *
 * @param {{ prisma?: import('@prisma/client').PrismaClient }} deps
 */
export const createNotificationsRepository = ({ prisma } = {}) => {
  const db = () => prisma || getPrisma();

  // ── Scheduling (inside the confirm transaction) ──────────────────────────

  /**
   * Idempotently schedules a notification row. `UNIQUE (booking_id, type)`
   * absorbs duplicate confirm signals (P2002 → no-op). Past-target reminders
   * are never inserted by the planner, but this method is defensive: callers
   * pass already-computed `scheduledFor` values.
   * @returns {Promise<boolean>} true if a new row was created.
   */
  async function createScheduled({ tx, data }) {
    try {
      await tx.notification.create({ data });
      return true;
    } catch (error) {
      if (isUniqueConflict(error)) return false;
      throw error;
    }
  }

  /** The venue's notification toggles (or null if none configured). */
  async function getSettings({ tx, venueId }) {
    const client = tx || db();
    return client.notificationSetting.findUnique({ where: { venueId } });
  }

  // ── Dispatch (scheduler job) ─────────────────────────────────────────────

  /**
   * Atomically claims due outbox rows for dispatch: flips `scheduled → sending`
   * for rows whose `scheduledFor <= now` and whose retry window is open, bounded
   * by `limit`. The status-guarded update makes the claim safe under future
   * multi-instance dispatchers — only one claimant can flip each row.
   * @returns {Promise<object[]>} claimed IDs and retry metadata. Recipient and
   * booking state are read immediately before dispatch.
   */
  async function claimDue({ now, limit = DEFAULT_DISPATCH_LIMIT } = {}) {
    // A credit has already committed when its notification is claimed. If a
    // worker disappears mid-send, surface the unknown delivery for review.
    await db().notification.updateMany({ where: { type: NotificationType.WALLET_CREDIT_ISSUED, status: NotificationStatus.SENDING, updatedAt: { lt: new Date(now.getTime() - 2 * 60 * 60 * 1000) } }, data: { status: NotificationStatus.FAILED, lastError: 'Delivery outcome unknown after interrupted dispatch' } });
    const due = { status: NotificationStatus.SCHEDULED, scheduledFor: { lte: now }, OR: [{ nextRetryAt: null }, { nextRetryAt: { lte: now } }] };
    const claimed = await db().notification.findMany({
      where: due,
      orderBy: { scheduledFor: 'asc' },
      take: limit,
      select: { id: true },
    });

    if (claimed.length === 0) return [];

    const ids = claimed.map((row) => row.id);
    const claimedRows = await db().notification.updateManyAndReturn({
      where: { id: { in: ids }, ...due },
      data: { status: NotificationStatus.SENDING },
      select: { id: true, attempts: true, type: true },
    });
    return claimedRows;
  }

  async function findClaimed(id) {
    return db().notification.findFirst({
      where: { id, status: NotificationStatus.SENDING },
      include: {
        user: { select: { id: true, phone: true, isPhoneVerified: true, deletedAt: true } },
        walletTransaction: { select: { amount: true, balanceAfter: true } },
        booking: {
          select: {
            id: true,
            status: true,
            slotDate: true,
            sessionStartTime: true,
            sessionEndTime: true,
            venue: { select: { id: true, timezone: true, name: true, slug: true } },
            user: { select: { id: true, phone: true, name: true } },
          },
        },
      },
    });
  }

  /** Releases a claim back to `scheduled` (e.g. review_request awaiting completion). */
  async function releaseToScheduled({ id, nextRetryAt = null }) {
    await db().notification.updateMany({
      where: { id, status: NotificationStatus.SENDING },
      data: { status: NotificationStatus.SCHEDULED, nextRetryAt },
    });
  }

  /** Marks a notification successfully delivered. */
  async function markSent({ id, provider, now }) {
    // A provider may accept an already-submitted message while cancellation
    // commits. Record the observed delivery in that case.
    await db().notification.updateMany({
      where: { id, status: { in: [NotificationStatus.SENDING, NotificationStatus.CANCELLED] } },
      data: { status: NotificationStatus.SENT, sentAt: now, provider, lastError: null, nextRetryAt: null },
    });
  }

  /** Marks a notification no longer applicable (cancelled/expired booking, etc.). */
  async function markCancelled({ id, reason }) {
    await db().notification.updateMany({
      where: { id, status: NotificationStatus.SENDING },
      data: { status: NotificationStatus.CANCELLED, lastError: reason, nextRetryAt: null },
    });
  }

  /** Marks a notification permanently skipped with a reason (too late, etc.). */
  async function markSkipped({ id, reason }) {
    await db().notification.updateMany({
      where: { id, status: NotificationStatus.SENDING },
      data: { status: NotificationStatus.SKIPPED, lastError: reason, nextRetryAt: null },
    });
  }

  /**
   * Records a dispatch failure and schedules a retry with backoff, or dead-
   * letters the row once `maxAttempts` is reached. Returns the new status.
   */
  async function markFailed({ id, error, attempts, maxAttempts = DEFAULT_MAX_ATTEMPTS, now }) {
    const nextAttempts = attempts + 1;
    if (nextAttempts >= maxAttempts) {
      const changed = await db().notification.updateMany({
        where: { id, status: NotificationStatus.SENDING },
        data: { status: NotificationStatus.FAILED, attempts: nextAttempts, lastError: error, nextRetryAt: null },
      });
      return changed.count ? NotificationStatus.FAILED : NotificationStatus.CANCELLED;
    }

    const backoff = RETRY_BACKOFF_MS[Math.min(nextAttempts - 1, RETRY_BACKOFF_MS.length - 1)];
    const changed = await db().notification.updateMany({
      where: { id, status: NotificationStatus.SENDING },
      data: {
        status: NotificationStatus.SCHEDULED,
        attempts: nextAttempts,
        lastError: error,
        nextRetryAt: new Date(now.getTime() + backoff),
      },
    });
    return changed.count ? NotificationStatus.SCHEDULED : NotificationStatus.CANCELLED;
  }

  /** The max review-request wait before a still-uncompleted booking gives up. */
  const reviewMaxDelayMs = () => REVIEW_MAX_DELAY_MS;

  // ── Admin: settings ──────────────────────────────────────────────────────

  async function upsertSettings(context) {
    const { venueId, remindersEnabled, reviewRequestsEnabled, updatedBy } = context;
    return db().$transaction(async tx => {
      await requireManagementPermission(tx, context.principal, venueId, Permissions.MANAGE_VENUES);
      const updated = await tx.notificationSetting.upsert({
        where: { venueId },
        update: {
          ...(remindersEnabled !== undefined ? { remindersEnabled } : {}),
          ...(reviewRequestsEnabled !== undefined ? { reviewRequestsEnabled } : {}),
          ...(updatedBy !== undefined ? { updatedBy } : {}),
        },
        create: {
          venueId,
          remindersEnabled: remindersEnabled ?? false,
          reviewRequestsEnabled: reviewRequestsEnabled ?? false,
          ...(updatedBy !== undefined ? { updatedBy } : {}),
        },
      });
      await auditConfiguration(tx, context, 'notifications:settings', updated.id, {
        remindersEnabled: updated.remindersEnabled, reviewRequestsEnabled: updated.reviewRequestsEnabled,
      });
      return updated;
    });
  }

  // ── Admin: dispatch log (observability) ──────────────────────────────────

  async function findLog({ venueId, status, type, page = 1, limit = 20 }) {
    const where = {
      venueId,
      ...(status ? { status } : {}),
      ...(type ? { type } : {}),
    };
    return db().$transaction(async tx => {
      const total = await tx.notification.count({ where });
      const { skip, limit: take, pagination } = buildPagination({ page, limit }, total, { clamp: true });
      const rows = await tx.notification.findMany({
        where, skip, take,
        orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
        include: {
          user: { select: { id: true, name: true, phone: true } },
          walletTransaction: { select: { userId: true, issuanceVenueId: true } },
          booking: {
            select: {
              id: true,
              userId: true,
              venueId: true,
              slotDate: true,
              sessionStartTime: true,
              sessionEndTime: true,
            },
          },
        },
      });
      const summary = await statusCounts(tx, venueId);
      return { rows, pagination, summary };
    }, { isolationLevel: 'RepeatableRead' });
  }

  /** Aggregate venue-wide counts by status for the notification activity log. */
  async function statusCounts(tx, venueId) {
    const grouped = await tx.notification.groupBy({
      by: ['status'],
      where: { venueId },
      _count: { _all: true },
    });
    const counts = {};
    for (const g of grouped) counts[g.status] = g._count._all;
    return counts;
  }

  // ── Helpers shared with the planner ──────────────────────────────────────

  /** Loads the venue timezone + notification settings for the planner, in-tx. */
  async function getPlannerContext({ tx, venueId }) {
    const [venue, settings] = await Promise.all([
      tx.venue.findUnique({
        where: { id: venueId },
        select: { id: true, timezone: true },
      }),
      getSettings({ tx, venueId }),
    ]);
    return { venue, settings };
  }

  return {
    // scheduling
    createScheduled,
    getSettings,
    getPlannerContext,
    // dispatch
    claimDue,
    findClaimed,
    releaseToScheduled,
    markSent,
    markCancelled,
    markSkipped,
    markFailed,
    reviewMaxDelayMs,
    // admin
    upsertSettings,
    findLog,
  };
};
