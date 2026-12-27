import { nextRevision } from '../../shared/admin-management.js';
import { Permissions } from '../../shared/auth-constants.js';
import {
  BadRequestError,
  AppError,
  ConflictError,
  NotFoundError,
} from '../../utils/api-error.js';
import defaultLogger from '../../utils/logger.js';
import {
  DEFAULT_SWEEP_LIMIT,
  DEFAULT_VOUCHER_VALIDITY_DAYS,
  REWARD_ERROR_CODES,
  VOUCHER_CODE_ALPHABET,
  VOUCHER_CODE_PREFIX,
  VOUCHER_CODE_RANDOM_LENGTH,
} from './rewards.constants.js';

function checkWindow(from, until) {
  if (from && until && until <= from) throw new BadRequestError('End date must be after the start date');
}

const addDays = (date, days) => new Date(date.getTime() + days * 24 * 60 * 60 * 1000);

const isUniqueConflict = (error) => error?.code === 'P2002';

/**
 * Weighted random draw over `config.prizes`. Probabilities are validated to sum
 * to 1.0 at save time; any residual float drift falls through to the last prize
 * so the draw can never come up empty.
 */
export const drawPrize = (prizes, rng) => {
  const roll = rng();
  let cumulative = 0;
  for (const prize of prizes) {
    cumulative += prize.probability;
    if (roll < cumulative) return prize;
  }
  return prizes[prizes.length - 1];
};

const generateVoucherCode = (rng) => {
  let suffix = '';
  for (let i = 0; i < VOUCHER_CODE_RANDOM_LENGTH; i++) {
    suffix += VOUCHER_CODE_ALPHABET[Math.floor(rng() * VOUCHER_CODE_ALPHABET.length)];
  }
  return `${VOUCHER_CODE_PREFIX}${suffix}`;
};

const serializeOutcome = (outcome) => ({
  prize_id: outcome.prize_id,
  label: outcome.label,
  type: outcome.type,
  ...(outcome.terms ? { terms: outcome.terms } : {}),
});

const serializeVoucher = (instance) => (
  instance.voucherCode
    ? {
        voucher: {
          code: instance.voucherCode,
          valid_until: instance.voucherValidUntil,
          redeemed: Boolean(instance.redeemedAt),
          ...(instance.redeemedAt ? { redeemed_at: instance.redeemedAt } : {}),
        },
      }
    : {}
);

// The outcome is only serialized once revealed — a pending or expired instance
// never leaks its pre-computed prize (spec §12.3).
const serializeInstance = (instance) => ({
  id: instance.id,
  mechanism_type: instance.mechanismType,
  mechanism_name: instance.mechanism?.name,
  status: instance.status,
  booking_id: instance.bookingId,
  booking_slot_date: instance.booking?.slotDate ?? undefined,
  card_theme: instance.configSnapshot?.card_theme ?? null,
  expires_at: instance.expiresAt,
  created_at: instance.createdAt,
  ...(instance.status === 'revealed'
    ? {
        revealed_at: instance.revealedAt,
        outcome: serializeOutcome(instance.outcome),
        ...serializeVoucher(instance),
      }
    : {}),
});

export const serializeModerationInstance = (instance) => ({
  ...serializeInstance(instance),
  // Moderation is a staff surface — the outcome is visible regardless of
  // status so prize distribution can be audited before reveal.
  outcome: serializeOutcome(instance.outcome),
  ...serializeVoucher(instance),
  ...(instance.redemptionNote ? { redemption_note: instance.redemptionNote } : {}),
  user: instance.user
    ? { id: instance.user.id, name: instance.user.name, phone: instance.user.phone }
    : undefined,
});

const serializeMechanism = (mechanism) => ({
  id: mechanism.id,
  venue_id: mechanism.venueId,
  name: mechanism.name,
  type: mechanism.type,
  trigger_event: mechanism.triggerEvent,
  config: mechanism.config,
  instance_expiry_days: mechanism.instanceExpiryDays,
  is_active: mechanism.isActive,
  valid_from: mechanism.validFrom,
  valid_until: mechanism.validUntil,
  created_at: mechanism.createdAt,
  updated_at: mechanism.updatedAt,
});

/**
 * Issuance runs inside the booking-confirmation transaction (spec §12.2): a
 * booking is never confirmed without its instances, and a rolled-back
 * confirmation never leaves orphaned instances. Duplicate trigger signals
 * (webhook redelivery and competing Checkout verification) are absorbed by the
 * UNIQUE (booking_id, mechanism_id) constraint.
 */
export const createRewardIssuanceService = ({
  repository,
  rng = Math.random,
  logger = defaultLogger,
} = {}) => {
  if (!repository) throw new Error('repository is required');

  return {
    async issueForBooking({ tx, booking, now }) {
      const mechanisms = await repository.findActiveMechanisms({
        tx,
        venueId: booking.venueId,
        triggerEvent: 'booking_confirmed',
        now,
      });

      const issued = [];
      for (const mechanism of mechanisms) {
        const prize = drawPrize(mechanism.config.prizes, rng);
        const outcome = {
          prize_id: prize.id,
          label: prize.label,
          type: prize.type,
          ...(prize.terms ? { terms: prize.terms } : {}),
          ...(prize.validity_days !== undefined ? { validity_days: prize.validity_days } : {}),
        };

        try {
          const instance = await repository.createInstance({
            tx,
            data: {
              mechanismId: mechanism.id,
              mechanismType: mechanism.type,
              userId: booking.userId,
              bookingId: booking.id,
              status: 'pending',
              configSnapshot: mechanism.config,
              outcome,
              prizeType: prize.type,
              expiresAt: addDays(now, mechanism.instanceExpiryDays),
            },
          });
          issued.push(instance);
        } catch (error) {
          if (isUniqueConflict(error)) {
            // Instance already exists for (booking, mechanism) — idempotent confirm.
            continue;
          }
          throw error;
        }
      }

      if (issued.length > 0) {
        logger.info('Reward instances issued', {
          operation: 'rewards:issue',
          bookingId: booking.id,
          count: issued.length,
        });
      }

      return issued;
    },
  };
};

export const createRewardsService = ({
  repository,
  rng = Math.random,
  clock = () => new Date(),
  logger = defaultLogger,
} = {}) => {
  if (!repository) throw new Error('repository is required');

  return {
    // ── Customer surface ────────────────────────────────────────────────

    async getUserInstances({ userId, status, bookingId, page = 1, limit = 20 }) {
      const { instances, total } = await repository.getUserInstances({ userId, status, bookingId, page, limit });
      return { data: instances.map(serializeInstance), pagination: { page, limit, total } };
    },

    async getInstance({ userId, instanceId }) {
      const instance = await repository.getInstanceById({ instanceId });
      if (!instance || instance.userId !== userId) {
        throw new NotFoundError('Reward not found', { code: REWARD_ERROR_CODES.NOT_FOUND });
      }
      return serializeInstance(instance);
    },

    async revealInstance({ userId, instanceId }) {
      const now = clock();
      const instance = await repository.getInstanceById({ instanceId });

      // Non-owners get the same 404 as a missing id — never leak existence.
      if (!instance || instance.userId !== userId) {
        throw new NotFoundError('Reward not found', { code: REWARD_ERROR_CODES.NOT_FOUND });
      }
      if (instance.status === 'revealed') {
        throw new ConflictError('Reward has already been revealed', {
          code: REWARD_ERROR_CODES.ALREADY_REVEALED,
        });
      }
      if (instance.status === 'expired') {
        throw new AppError('Reward has expired', 410, { code: REWARD_ERROR_CODES.EXPIRED });
      }
      // Lazily expire a pending instance the sweeper has not reached yet.
      if (instance.expiresAt <= now) {
        await repository.expireInstance({ instanceId });
        throw new AppError('Reward has expired', 410, { code: REWARD_ERROR_CODES.EXPIRED });
      }

      // A voucher prize materializes at reveal: unique code + redemption window
      // (prize-specific validity_days, or the platform default).
      const buildVoucher = () => {
        if (instance.outcome.type !== 'voucher') return null;
        const validityDays = instance.outcome.validity_days ?? DEFAULT_VOUCHER_VALIDITY_DAYS;
        return {
          code: generateVoucherCode(rng),
          validUntil: addDays(now, validityDays),
          outcome: instance.outcome,
        };
      };

      // Retry only on voucher-code collisions (globally unique column).
      let result;
      for (let attempt = 0; ; attempt++) {
        try {
          result = await repository.revealInstance({ instanceId, now, voucher: buildVoucher() });
          break;
        } catch (error) {
          if (isUniqueConflict(error) && attempt < 4) continue;
          logger.error('Reward reveal failed', {
            operation: 'rewards:reveal:error',
            instanceId,
            error,
          });
          throw error;
        }
      }

      if (!result.claimed) {
        // A concurrent reveal won the status-guard race.
        throw new ConflictError('Reward has already been revealed', {
          code: REWARD_ERROR_CODES.ALREADY_REVEALED,
        });
      }

      logger.info('Reward revealed', {
        operation: 'rewards:reveal',
        instanceId,
        prizeType: result.instance.prizeType,
      });

      return {
        instance_id: result.instance.id,
        mechanism_type: result.instance.mechanismType,
        status: 'revealed',
        revealed_at: result.instance.revealedAt,
        outcome: serializeOutcome(result.instance.outcome),
        ...serializeVoucher(result.instance),
      };
    },

    // ── Voucher redemption (manage_bookings) ────────────────────────────

    async redeemVoucher(context) {
      const { instanceId, note, venueId } = context;
      const saved = await repository.adminWrite(context, Permissions.MANAGE_BOOKINGS, 'reward:redeemed', async tx => {
        const instance = await repository.getInstanceById({ tx, instanceId, venueId });
        const now = clock();
        if (!instance) {
          throw new NotFoundError('Reward not found', { code: REWARD_ERROR_CODES.NOT_FOUND });
        }

        if (instance.status !== 'revealed' || instance.prizeType !== 'voucher' || !instance.voucherCode) {
          throw new ConflictError('Only revealed vouchers can be redeemed', {
            code: REWARD_ERROR_CODES.VOUCHER_NOT_REDEEMABLE,
          });
        }
        if (instance.redeemedAt) {
          throw new ConflictError('Voucher has already been redeemed', {
            code: REWARD_ERROR_CODES.VOUCHER_ALREADY_REDEEMED,
          });
        }
        if (instance.voucherValidUntil && instance.voucherValidUntil <= now) {
          throw new AppError('Voucher validity period has passed', 410, {
            code: REWARD_ERROR_CODES.VOUCHER_EXPIRED,
          });
        }

        const result = await repository.redeemVoucher({ tx, instanceId, now, note });
        if (result.count === 0) {
          // A concurrent redemption won the redeemedAt-null guard.
          throw new ConflictError('Voucher has already been redeemed', {
            code: REWARD_ERROR_CODES.VOUCHER_ALREADY_REDEEMED,
          });
        }

        logger.info('Voucher redeemed', {
          operation: 'rewards:redeem',
          instanceId,
          venueId, actorId: context.userId, requestId: context.requestId,
        });

        return {
          userId: instance.userId, instance_id: instanceId,
          voucher_code: instance.voucherCode,
          redeemed_at: now,
          ...(note ? { redemption_note: note } : {}),
        };
      });
      return { instance_id: saved.instance_id, voucher_code: saved.voucher_code, redeemed_at: saved.redeemed_at,
        ...(note && { redemption_note: note }) };
    },

    // ── Expiry sweeper (scheduler job) ──────────────────────────────────

    async sweepExpiredInstances({ limit = DEFAULT_SWEEP_LIMIT } = {}) {
      const now = clock();
      const result = await repository.sweepExpiredInstances({ now, limit });
      return { expired_count: result.count };
    },

    // ── Mechanism management (edit_pricing) ─────────────────────────────

    async getVenueMechanisms({ venueId }) {
      const mechanisms = await repository.getVenueMechanisms({ venueId });
      return mechanisms.map(serializeMechanism);
    },

    async createMechanism(context) {
      const { venueId, input } = context;
      checkWindow(input.valid_from, input.valid_until);
      const mechanism = await repository.adminWrite(context, Permissions.EDIT_PRICING, 'reward_mechanism:create', tx =>
        repository.createMechanism({ tx, data: {
          venueId, name: input.name, type: input.type, triggerEvent: input.trigger_event,
          config: input.config, instanceExpiryDays: input.instance_expiry_days, isActive: input.is_active,
          validFrom: input.valid_from ?? null, validUntil: input.valid_until ?? null,
        } }));
      return serializeMechanism(mechanism);
    },

    async updateMechanism(context) {
      const { venueId, mechanismId, input } = context;
      const updated = await repository.adminWrite(context, Permissions.EDIT_PRICING, 'reward_mechanism:update', async tx => {
        const current = await repository.getMechanismById({ tx, venueId, mechanismId });
        if (!current) throw new NotFoundError('Reward configuration not found');
        const data = { updatedAt: nextRevision(current, input.expected_updated_at, clock()) };
        for (const [key, field] of Object.entries({
          name: 'name', config: 'config', instance_expiry_days: 'instanceExpiryDays',
          is_active: 'isActive', valid_from: 'validFrom', valid_until: 'validUntil',
        })) {
          if (input[key] !== undefined) data[field] = input[key];
        }
        const merged = { ...current, ...data };
        checkWindow(merged.validFrom, merged.validUntil);
        return repository.updateMechanism({ tx, mechanismId, data });
      });
      return serializeMechanism(updated);
    },

    // ── Instance moderation (manage_bookings) ───────────────────────────

    async getModerationInstances({ venueId, search, sort, direction, status, mechanismId, voucherCode, redeemed, page = 1, limit = 20 }) {
      const { instances, pagination } = await repository.getModerationInstances({
        venueId, search, sort, direction,
        status,
        mechanismId,
        voucherCode,
        redeemed,
        page,
        limit,
      });
      return {
        data: instances.map(serializeModerationInstance),
        pagination: { page: pagination.page, limit: pagination.limit, total: pagination.total, total_pages: pagination.totalPages },
      };
    },

    async expireInstanceManually(context) {
      const { instanceId, venueId } = context;
      await repository.adminWrite(context, Permissions.MANAGE_BOOKINGS, 'reward:expired', async tx => {
        const instance = await repository.getInstanceById({ tx, instanceId, venueId });
        if (!instance) {
          throw new NotFoundError('Reward not found', { code: REWARD_ERROR_CODES.NOT_FOUND });
        }

        const result = await repository.expireInstance({ tx, instanceId });
        if (result.count === 0) {
          throw new ConflictError('Only pending rewards can be expired', {
            code: instance.status === 'revealed'
              ? REWARD_ERROR_CODES.ALREADY_REVEALED
              : REWARD_ERROR_CODES.EXPIRED,
          });
        }
        return { instance_id: instanceId, userId: instance.userId };
      });
      return { instance_id: instanceId, status: 'expired' };
    },

  };
};
