import { Prisma } from '@prisma/client';
import { AppError, NotFoundError } from '../../utils/api-error.js';

export const withVenueCalendarLock = async ({ db, venueId, edit = false }, work) => {
  const lock = edit ? Prisma.sql`FOR NO KEY UPDATE` : Prisma.sql`FOR SHARE`;
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await db.$transaction(async (tx) => {
        const [venue] = await tx.$queryRaw`
          SELECT id, timezone FROM venues
          WHERE id = ${venueId}::uuid AND is_active AND deleted_at IS NULL
          ${lock}
        `;
        if (!venue) throw new NotFoundError('Venue not found');
        return work(tx, venue);
      }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
    } catch (error) {
      if (error.code === 'P2028' && /expired transaction|start a transaction in the given time/i.test(error.meta?.error || error.message)) {
        throw new AppError('The venue calendar is busy. Please retry.', 503, { code: 'CALENDAR_BUSY' });
      }
      const retryable = error.code === 'P2034' || ['40001', '40P01'].includes(error.meta?.code);
      if (!retryable) throw error;
      if (attempt === 3) throw new AppError('The venue calendar is busy. Please retry.', 503, { code: 'CALENDAR_BUSY' });
    }
  }
};
