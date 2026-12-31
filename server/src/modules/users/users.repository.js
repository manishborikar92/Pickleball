import { Prisma } from '@prisma/client';
import { getPrisma } from '../../lib/prisma.js';
import { NotFoundError } from '../../utils/api-error.js';
import { flattenAuthContext } from '../../shared/auth-context.js';
import { includeUserAuthContext } from '../../shared/auth-includes.js';
import { formatTime, toDateOnly } from '../bookings/booking-time.js';

const serializeAuthProfile = (user) => {
  const venueRoles = user.venueRoles?.map((assignment) => ({
    venue_id: assignment.venueId,
    venue_name: assignment.venue?.name,
    role: assignment.role.name,
    permissions: (assignment.role.permissions || []).map(({ permission }) => permission.key),
  })) || [];
  const authContext = flattenAuthContext(user);

  return {
    id: user.id,
    phone: user.phone,
    name: user.name,
    onboarding_complete: Boolean(user.onboardingCompletedAt),
    role: authContext.role,
    venue_roles: venueRoles,
    permissions: authContext.permissions,
  };
};

const money = (value) => Number(value || 0);

export const serializeBookingSummary = (booking) => {
  const courtNames = [...new Set((booking.slots || []).map((s) => s.court?.name).filter(Boolean))].sort();

  return {
    id: booking.id,
    court_names: courtNames,
    venue: booking.venue ? {
      id: booking.venue.id,
      name: booking.venue.name,
      slug: booking.venue.slug,
    } : null,
    slot_date: toDateOnly(booking.slotDate),
    session_start_time: formatTime(booking.sessionStartTime),
    session_end_time: formatTime(booking.sessionEndTime),
    status: booking.status,
    total_amount: money(booking.totalAmount),
    has_review: Boolean(booking.review),
    pending_reward_id: booking.rewardInstances?.[0]?.id ?? null,
  };
};

export const serializeWalletTransaction = (transaction) => ({
  id: transaction.id,
  type: transaction.type,
  amount: money(transaction.amount),
  balance_after: money(transaction.balanceAfter),
  reason: transaction.reason,
  created_at: transaction.createdAt.toISOString(),
});

const summaryInclude = () => ({
  rewardInstances: {
    where: { status: 'pending', expiresAt: { gt: new Date() } }, take: 1,
    orderBy: { id: 'asc' }, select: { id: true },
  },
  venue: {
    select: { id: true, name: true, slug: true },
  },
  slots: {
    orderBy: [
      { slotDate: 'asc' },
      { slotStartTime: 'asc' },
    ],
    include: {
      court: {
        select: { id: true, name: true },
      },
    },
  },
  review: {
    select: { id: true },
  },
});

// Restrict before pagination. PostgreSQL resolves local wall time at each venue,
// including sessions ending on the next local date.
async function groupedBookings(db, { userId, group, status, page, limit }) {
  const upcoming = group === 'upcoming';
  const predicate = upcoming
    ? Prisma.sql`status IN ('confirmed','walk_in') AND ends_at > CURRENT_TIMESTAMP`
    : Prisma.sql`(status = 'completed' OR (status IN ('confirmed','walk_in') AND ends_at <= CURRENT_TIMESTAMP))`;
  const order = upcoming ? Prisma.sql`starts_at ASC, id ASC` : Prisma.sql`starts_at DESC, id ASC`;
  const [result] = await db.$queryRaw`
    WITH sessions AS (
      SELECT b.id, b.status,
        (b.slot_date + b.session_start_time) AT TIME ZONE v.timezone AS starts_at,
        (b.slot_date + (b.session_end_time <= b.session_start_time)::int + b.session_end_time)
          AT TIME ZONE v.timezone AS ends_at
      FROM bookings b JOIN venues v ON v.id = b.venue_id
      WHERE b.user_id = ${userId}::uuid
        ${status ? Prisma.sql`AND b.status::text = ${status}` : Prisma.empty}
    ), filtered AS (SELECT * FROM sessions WHERE ${predicate})
    SELECT count(*)::int AS total, ARRAY(
      SELECT id FROM filtered ORDER BY ${order} LIMIT ${limit} OFFSET ${(page - 1) * limit}
    ) AS ids FROM filtered`;
  const rows = result.ids.length ? await db.booking.findMany({
    where: { userId, id: { in: result.ids } }, include: summaryInclude(),
  }) : [];
  const byId = new Map(rows.map(row => [row.id, serializeBookingSummary(row)]));
  return { data: result.ids.map(id => byId.get(id)).filter(Boolean), pagination: { page, limit, total: result.total } };
}

export const createUsersRepository = ({ prisma } = {}) => {
  const db = () => prisma || getPrisma();

  const updateUserName = async ({ userId, name }) => {
    try {
      return await db().$transaction(async (tx) => {
        const existing = await tx.user.findUnique({ where: { id: userId } });
        if (!existing) {
          throw new NotFoundError('User not found');
        }

        const user = await tx.user.update({
          where: { id: userId },
          data: {
            name,
            onboardingCompletedAt: existing.onboardingCompletedAt || new Date(),
          },
          include: includeUserAuthContext,
        });

        return serializeAuthProfile(user);
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2025') {
        throw new NotFoundError('User not found');
      }
      throw error;
    }
  };

  return {
    async getCurrentUser(userId) {
      const user = await db().user.findUnique({
        where: { id: userId },
        include: includeUserAuthContext,
      });

      if (!user) {
        throw new NotFoundError('User not found');
      }

      return serializeAuthProfile(user);
    },

    async completeOnboarding({ userId, name }) {
      return updateUserName({ userId, name });
    },

    async updateProfile({ userId, name }) {
      return updateUserName({ userId, name });
    },

    async getMyActiveHolds({ userId }) {
      const holds = await db().booking.findMany({
        where: { userId, status: 'pending_payment', bookingType: 'online', expiresAt: { gt: new Date() } },
        orderBy: [{ expiresAt: 'asc' }, { id: 'asc' }], take: 2,
        select: {
          id: true, expiresAt: true, slotDate: true, sessionStartTime: true, sessionEndTime: true,
          venue: { select: { id: true, slug: true, name: true } },
          slots: { select: { court: { select: { name: true } } } },
        },
      });
      return holds.map(row => ({
        id: row.id, expires_at: row.expiresAt, venue: row.venue,
        court_names: [...new Set(row.slots.map(slot => slot.court.name))].sort(),
        slot_date: toDateOnly(row.slotDate),
        session_start_time: formatTime(row.sessionStartTime),
        session_end_time: formatTime(row.sessionEndTime),
      }));
    },

    async getMyOverview({ userId }) {
      const [upcoming, completed, pending, wallet, recent, holds] = await Promise.all([
        this.getMyBookings({ userId, group: 'upcoming', limit: 4 }),
        db().booking.count({ where: { userId, status: 'completed' } }),
        db().rewardInstance.count({ where: { userId, status: 'pending', expiresAt: { gt: new Date() } } }),
        this.getMyWallet({ userId }),
        db().booking.findMany({ where: { userId },
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], take: 4, include: summaryInclude() }),
        this.getMyActiveHolds({ userId }),
      ]);
      return {
        active_holds: holds,
        upcoming_count: upcoming.pagination.total, completed_count: completed,
        pending_reward_count: pending, wallet_balance: wallet.balance,
        upcoming_bookings: upcoming.data, recent_bookings: recent.map(serializeBookingSummary),
      };
    },

    async getMyBookings({ userId, group, status, page = 1, limit = 20 }) {
      if (group === 'upcoming' || group === 'past') {
        // A cancellation between selecting the page and reading its details
        // must not turn an upcoming row into a cancelled booking.
        return db().$transaction(
          tx => groupedBookings(tx, { userId, group, status, page, limit }),
          { isolationLevel: 'RepeatableRead' },
        );
      }
      if (group === 'cancelled') {
        if (status && status !== 'cancelled') return { data: [], pagination: { page, limit, total: 0 } };
        status = 'cancelled';
      }
      const where = {
        userId,
        ...(status ? { status } : {}),
      };
      // Keep the total, page and included relations on one snapshot.
      return db().$transaction(async tx => {
        const total = await tx.booking.count({ where });
        const pagination = { page, limit, total };
        if (page > Math.ceil(total / limit)) return { data: [], pagination };

        const rows = await tx.booking.findMany({
          where,
          orderBy: [
            { slotDate: 'desc' },
            { sessionStartTime: 'desc' },
            { id: 'asc' },
          ],
          skip: (page - 1) * limit,
          take: limit,
          include: summaryInclude(),
        });
        return { data: rows.map(serializeBookingSummary), pagination };
      }, { isolationLevel: 'RepeatableRead' });
    },

    async getMyWallet({ userId }) {
      const user = await db().user.findUnique({ where: { id: userId }, select: { walletCredits: true } });
      if (!user) throw new NotFoundError('User not found');
      return { balance: money(user.walletCredits) };
    },

    async getWalletTransactions({ userId, page, limit, type }) {
      const where = { userId, ...(type && { type }) };
      const [total, rows] = await db().$transaction([
        db().walletTransaction.count({ where }),
        db().walletTransaction.findMany({
          where, orderBy: [{ createdAt: 'desc' }, { id: 'asc' }], skip: (page - 1) * limit, take: limit,
        }),
      ], { isolationLevel: 'RepeatableRead' });
      return { data: rows.map(serializeWalletTransaction), pagination: { page, limit, total } };
    },
  };
};
