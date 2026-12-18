#!/usr/bin/env node

/**
 * Promo Code (Coupon) Creation Tool.
 *
 * Creates a single `coupons` record, applying the same validation and business
 * rules as the venue pricing API. The CLI also supports platform-wide coupons.
 *
 * Usage:
 *   node scripts/create-promo-code.mjs --code=WELCOME10 --type=percentage --value=10
 *   npm run promo:create -- --code=FLAT150 --type=flat --value=150 --max-uses-total=500
 *
 * Required:
 *   --code=<CODE>               3-50 chars, A-Z 0-9 _ - (normalized to UPPERCASE).
 *   --type=<flat|percentage>    Discount type.
 *   --value=<number>            Discount amount. percentage: 0 < v <= 100; flat: v > 0.
 *
 * Optional:
 *   --venue=<uuid>              Restrict to one venue (default: platform-wide).
 *   --max-uses-total=<int>      Global redemption cap (default: unlimited).
 *   --max-uses-per-phone=<int>  Per-phone redemption cap (default: 1).
 *   --valid-from=<ISO>          Activation timestamp, ISO 8601 (default: immediately).
 *   --valid-until=<ISO>         Expiry timestamp, ISO 8601 (default: never).
 *   --inactive                  Create the coupon deactivated (default: active).
 *   --json                      Print the created coupon as JSON to stdout.
 *   --help, -h                  Show this help message.
 *
 * Exit codes: 0 on success, 1 on validation / duplicate / database failure.
 *
 * @see docs/specs/01-DATABASE-SCHEMA.md — `coupons`
 * @see docs/product/02-BUSINESS-LOGIC.md §Coupon Application
 */

import { disconnectPrisma } from '../src/lib/prisma.js';
import { createAdminPricingRepository } from '../src/modules/venues/admin-pricing.repository.js';
import { createAdminPricingService } from '../src/modules/venues/admin-pricing.service.js';
import { uuid } from '../src/validators/common.validator.js';
import { AppError } from '../src/utils/api-error.js';
import logger from '../src/utils/logger.js';

const FLAG_ALIASES = { '-h': '--help' };
const BOOLEAN_FLAGS = new Set(['--inactive', '--json', '--help']);
const KNOWN_VALUE_FLAGS = new Set([
  '--code',
  '--type',
  '--value',
  '--venue',
  '--max-uses-total',
  '--max-uses-per-phone',
  '--valid-from',
  '--valid-until',
]);

const USAGE = `
Promo Code (Coupon) Creation Tool

Usage:
  node scripts/create-promo-code.mjs --code=WELCOME10 --type=percentage --value=10
  npm run promo:create -- --code=FLAT150 --type=flat --value=150 --max-uses-total=500

Required:
  --code=<CODE>               3-50 chars, A-Z 0-9 _ - (normalized to UPPERCASE).
  --type=<flat|percentage>    Discount type.
  --value=<number>            Discount amount. percentage: 0 < v <= 100; flat: v > 0.

Optional:
  --venue=<uuid>              Restrict to one venue (default: platform-wide).
  --max-uses-total=<int>      Global redemption cap (default: unlimited).
  --max-uses-per-phone=<int>  Per-phone redemption cap (default: 1).
  --valid-from=<ISO>          Activation timestamp, ISO 8601 (default: immediately).
  --valid-until=<ISO>         Expiry timestamp, ISO 8601 (default: never).
  --inactive                  Create the coupon deactivated (default: active).
  --json                      Print the created coupon as JSON to stdout.
  --help, -h                  Show this help message.
`;

const parseArgs = (argv) => {
  const args = {};

  for (const raw of argv.slice(2)) {
    const arg = FLAG_ALIASES[raw] || raw;

    if (BOOLEAN_FLAGS.has(arg)) {
      args[arg.slice(2)] = true;
      continue;
    }

    const match = arg.match(/^(--[a-z-]+)=(.*)$/);
    if (match && KNOWN_VALUE_FLAGS.has(match[1])) {
      args[match[1].slice(2)] = match[2];
      continue;
    }

    throw new AppError(`Unknown or malformed argument: ${raw}. Run with --help for usage.`, 400);
  }

  return args;
};

// Assemble the snake_case input the schema validates. Values are left as raw
// strings; Joi (convert: true) performs coercion, so parsing rules live in one
// place. Absent flags are dropped so schema defaults apply.
const buildInput = (args) => {
  const input = {
    code: args.code,
    discount_type: args.type,
    discount_value: args.value,
    max_uses_total: args['max-uses-total'],
    max_uses_per_phone: args['max-uses-per-phone'],
    valid_from: args['valid-from'],
    valid_until: args['valid-until'],
  };

  if (args.inactive) {
    input.is_active = false;
  }

  for (const key of Object.keys(input)) {
    if (input[key] === undefined) {
      delete input[key];
    }
  }

  return input;
};

async function main() {
  const args = parseArgs(process.argv);

  if (args.help) {
    process.stdout.write(`${USAGE}\n`);
    return;
  }

  const venue = uuid.validate(args.venue);
  if (venue.error) throw new AppError('Invalid venue UUID', 400);
  const service = createAdminPricingService({ repository: createAdminPricingRepository() });

  try {
    const coupon = await service.provisionCoupon({ venueId: venue.value, input: buildInput(args) });

    if (args.json) {
      process.stdout.write(`${JSON.stringify(coupon, null, 2)}\n`);
    }

    logger.info('[Promo Code] Created successfully', {
      operation: 'promo:create',
      couponId: coupon.id,
      code: coupon.code,
      discountType: coupon.discount_type,
      discountValue: coupon.discount_value,
      venueId: coupon.venue_id,
      isActive: coupon.is_active,
    });
  } finally {
    await disconnectPrisma();
  }
}

main().catch((error) => {
  if (error instanceof AppError) {
    logger.error(`[Promo Code] ${error.message}`, {
      operation: 'promo:create:failed',
      statusCode: error.statusCode,
      details: error.details,
    });
  } else {
    logger.error('[Promo Code] Unexpected error', {
      operation: 'promo:create:failed',
      error,
    });
  }
  process.exit(1);
});
