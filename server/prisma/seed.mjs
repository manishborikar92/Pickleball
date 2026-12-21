import { Prisma } from '@prisma/client';
import { isDeepStrictEqual } from 'node:util';
import { pathToFileURL } from 'node:url';
import { getPrisma, disconnectPrisma } from '../src/lib/prisma.js';
import { createPasswordHash } from '../src/modules/auth/auth.utils.js';
import { adminLoginSchema } from '../src/modules/auth/auth.validators.js';
import { seedVenueCourts, launchCourts, launchSchedule } from './seed-courts.mjs';

const permissions = [
  ['manage_courts', 'Create, update, and retire courts'],
  ['edit_pricing', 'Manage base prices, pricing rules, and coupons'],
  ['edit_schedule', 'Manage schedules and exceptions'],
  ['manage_bookings', 'View and manage venue bookings'],
  ['issue_credits', 'Issue wallet credits'],
  ['walk_in_entry', 'Record walk-in bookings and cash payments'],
  ['view_own_bookings', 'View own bookings and wallet'],
  ['manage_venues', 'Manage venue-level settings'],
];

const rolePermissions = {
  super_admin: permissions.map(([key]) => key),
  manager: ['edit_pricing', 'edit_schedule', 'manage_bookings', 'issue_credits', 'walk_in_entry', 'view_own_bookings'],
  staff: ['manage_bookings', 'walk_in_entry', 'view_own_bookings'],
  customer: ['view_own_bookings'],
};

const launchVenue = {
  slug: 'besa-nagpur',
  name: 'Besa, Nagpur',
  address: 'Baseline Arena, Plot No. 78, Sanskriti Society, Behind Puma Outlet, Besa-Manish Nagar Road, Nagpur',
  city: 'Nagpur',
  timezone: 'Asia/Kolkata',
  currency: 'INR',
  rolloverTime: new Date('1970-01-01T08:00:00.000Z'),
  advanceBookingDays: 7,
  phone: '+919970409410',
  secondaryPhone: '+919096030362',
  email: 'support@baselinearena.in',
  isActive: true,
};

const launchReward = {
  name: 'Post-Booking Scratch Card',
  type: 'scratch_card',
  triggerEvent: 'booking_confirmed',
  config: {
    card_theme: 'court_green',
    prizes: [
      { id: 'p1', label: 'Better luck next time!', type: 'no_prize', probability: 0.7 },
      { id: 'p2', label: 'Free Iced Coffee at the Baseline Café', type: 'voucher', terms: 'Show this voucher at the café counter. One per visit.', validity_days: 14, probability: 0.2 },
      { id: 'p3', label: '20% Off Any Snack Combo', type: 'voucher', terms: 'Valid on snack combos at the venue stall.', validity_days: 30, probability: 0.1 },
    ],
  },
  instanceExpiryDays: 7,
  isActive: true,
};
const launchNotifications = { remindersEnabled: false, reviewRequestsEnabled: false };
const roleDescription = (name) => `${name.replaceAll('_', ' ')} role`;

export function validateBootstrap(email, password) {
  const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
  if (typeof password !== 'string' || adminLoginSchema.validate({ email: normalized, password }).error || Buffer.byteLength(password) > 72) {
    throw new Error('Provide the approved ADMIN_BOOTSTRAP_EMAIL and ADMIN_BOOTSTRAP_PASSWORD before initialization');
  }
  return normalized;
}

async function isEmpty(tx) {
  for (const model of Prisma.dmmf.datamodel.models) {
    const delegate = model.name[0].toLowerCase() + model.name.slice(1);
    const field = model.fields.find(({ kind }) => kind === 'scalar').name;
    if (await tx[delegate].findFirst({ select: { [field]: true } })) {
      return false;
    }
  }
  return true;
}

async function initialize(tx, email, passwordHash) {
  const records = new Map();
  for (const [key, description] of permissions) {
    records.set(key, await tx.permission.create({ data: { key, description } }));
  }
  const roles = new Map();
  for (const [name, keys] of Object.entries(rolePermissions)) {
    const role = await tx.role.create({ data: { name, description: roleDescription(name) } });
    roles.set(name, role);
    await tx.rolePermission.createMany({ data: keys.map((key) => ({ roleId: role.id, permissionId: records.get(key).id })) });
  }
  const venue = await tx.venue.create({ data: launchVenue });
  await seedVenueCourts(tx, venue.id);
  await tx.rewardMechanism.create({ data: { venueId: venue.id, ...launchReward } });
  await tx.notificationSetting.create({ data: { venueId: venue.id, ...launchNotifications } });
  const now = new Date();
  const user = await tx.user.create({ data: { name: 'Platform Admin', onboardingCompletedAt: now } });
  await tx.adminCredential.create({
    data: { userId: user.id, email, passwordHash, status: 'active', forcePasswordChange: true, passwordChangedAt: now },
  });
  await tx.venueUserRole.create({ data: { userId: user.id, venueId: venue.id, roleId: roles.get('super_admin').id } });
}

async function validateInitialized(tx, bootstrapEmail) {
  const discrepancies = [];
  const compare = (label, row, expected) => {
    if (!row) {
      discrepancies.push(`${label}: missing`);
      return;
    }
    for (const [key, value] of Object.entries(expected)) {
      const actual = typeof value === 'number' && row[key] != null ? Number(row[key]) : row[key];
      if (!isDeepStrictEqual(actual, value)) discrepancies.push(`${label}: ${key} differs`);
    }
  };
  const roles = await tx.role.findMany();
  const actualPermissions = await tx.permission.findMany();
  const grants = await tx.rolePermission.findMany();
  const permissionKeys = new Map(actualPermissions.map(({ id, key }) => [id, key]));
  for (const [key, description] of permissions) {
    compare(`Permission ${key}`, actualPermissions.find((row) => row.key === key), { description });
  }
  for (const { key } of actualPermissions) {
    if (!permissions.some(([expected]) => expected === key)) discrepancies.push('Unexpected permission definition');
  }
  for (const [name, keys] of Object.entries(rolePermissions)) {
    const role = roles.find((row) => row.name === name);
    compare(`Role ${name}`, role, { description: roleDescription(name) });
    const actual = role ? grants.filter(({ roleId }) => roleId === role.id).map(({ permissionId }) => permissionKeys.get(permissionId)) : [];
    for (const key of keys) if (!actual.includes(key)) discrepancies.push(`Role ${name}: missing grant ${key}`);
    for (const key of actual) if (!keys.includes(key)) discrepancies.push(`Role ${name}: unexpected grant ${key}`);
  }
  if (roles.some(({ name }) => !Object.hasOwn(rolePermissions, name))) discrepancies.push('Unexpected role definition');

  const venue = await tx.venue.findUnique({ where: { slug: launchVenue.slug } });
  compare('Launch venue', venue, launchVenue);
  if (venue) {
    const courts = await tx.court.findMany({ where: { venueId: venue.id } });
    const prices = await tx.basePrice.findMany({ where: { courtId: { in: courts.map(({ id }) => id) } } });
    const venueSchedules = await tx.schedule.findMany({ where: { venueId: venue.id } });
    for (const { amount, ...expected } of launchCourts) {
      const matches = courts.filter(({ displayOrder }) => displayOrder === expected.displayOrder);
      const label = `Court position ${expected.displayOrder}`;
      if (matches.length !== 1) {
        discrepancies.push(`${label}: expected exactly one court, found ${matches.length}`);
        continue;
      }
      const [court] = matches;
      compare(label, court, { ...expected, deletedAt: null });
      compare(`${label} base price`, prices.find(({ courtId }) => courtId === court.id), { amount });
      const schedules = venueSchedules.filter(({ courtId, isActive }) => courtId === court.id && isActive);
      if (schedules.length !== 1) discrepancies.push(`${label}: launch schedule differs`);
      else compare(`${label} schedule`, schedules[0], launchSchedule);
    }
    if (courts.length !== launchCourts.length) discrepancies.push('Launch venue: court inventory differs');
    const rewards = await tx.rewardMechanism.findMany({ where: { venueId: venue.id, type: launchReward.type, deletedAt: null } });
    if (rewards.length !== 1) discrepancies.push('Launch reward: expected one mechanism');
    else compare('Launch reward', rewards[0], launchReward);
    compare('Notification settings', await tx.notificationSetting.findUnique({ where: { venueId: venue.id } }), launchNotifications);
    const superAdmin = roles.find(({ name }) => name === 'super_admin');
    const assignments = superAdmin ? await tx.venueUserRole.findMany({ where: { venueId: venue.id, roleId: superAdmin.id }, select: { userId: true } }) : [];
    const admins = await tx.adminCredential.findMany({
      where: { userId: { in: assignments.map(({ userId }) => userId) }, deletedAt: null },
      select: { email: true, status: true },
    });
    if (!admins.some(({ status }) => status === 'active')) discrepancies.push('Launch venue: no active super admin');
    if (bootstrapEmail && !admins.some(({ email }) => email === bootstrapEmail)) discrepancies.push('Designated bootstrap admin is absent');
  }
  return discrepancies;
}

export async function initializeDatabase(db, { email, password } = {}) {
  // Serialize concurrent initializations. All application models must be empty.
  const initialized = await db.$transaction(async (tx) => {
    await tx.$queryRaw`SELECT 1::int AS locked FROM pg_advisory_xact_lock(hashtextextended(current_schema() || ':app-initialization', 0))`;
    if (!(await isEmpty(tx))) return false;
    const bootstrapEmail = validateBootstrap(email, password);
    await initialize(tx, bootstrapEmail, await createPasswordHash(password));
    return true;
  }, { timeout: 30000 });
  if (initialized) return { initialized: true, discrepancies: [] };
  // Initialized or partially initialized state is examined in a read-only transaction.
  return db.$transaction(async (tx) => {
    await tx.$executeRaw`SET TRANSACTION READ ONLY`;
    return { initialized: false, discrepancies: await validateInitialized(tx, email?.trim().toLowerCase()) };
  }, { timeout: 30000 });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const args = process.argv.slice(2);
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    console.log('Usage: npm run prisma:seed. Initializes an empty application schema or validates existing data. Configuration is supplied through the environment.');
  } else if (args.length) {
    console.error('The database seed accepts no options. Run with --help for usage.');
    process.exitCode = 1;
  } else {
    try {
      const result = await initializeDatabase(getPrisma(), {
        email: process.env.ADMIN_BOOTSTRAP_EMAIL,
        password: process.env.ADMIN_BOOTSTRAP_PASSWORD,
      });
      console.log(result.initialized ? 'Application initialized. Initial admin must change their password.' : 'Existing application data validated; no changes made.');
      for (const discrepancy of result.discrepancies) console.log(discrepancy);
      if (result.discrepancies.length) process.exitCode = 1;
    } catch {
      console.error('Initialization failed. Check schema and approved bootstrap configuration.');
      process.exitCode = 1;
    } finally {
      await disconnectPrisma();
    }
  }
}
