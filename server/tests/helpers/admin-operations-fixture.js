import { randomInt, randomUUID } from 'node:crypto';
import createApp from '../../src/app.js';
import { getPrisma } from '../../src/lib/prisma.js';
import { createAccessToken, createPasswordHash } from '../../src/modules/auth/auth.utils.js';
import { toDateOnly, toDateValue, venueLocalDateTime } from '../../src/modules/bookings/booking-time.js';

export const timeValue = (time) => new Date(`1970-01-01T${time}:00.000Z`);
export const dateOffset = (date, days) => {
  const target = toDateValue(date);
  target.setUTCDate(target.getUTCDate() + days);
  return toDateOnly(target);
};

const testTimezone = () => {
  const offset = 9 - new Date().getUTCHours();
  const normalized = offset < -12 ? offset + 24 : offset;
  return normalized === 0 ? 'UTC' : `Etc/GMT${normalized > 0 ? '-' : '+'}${Math.abs(normalized)}`;
};

export const createAdminOperationsFixture = async ({ app, primaryVenue = false } = {}) => {
  const url = new URL(process.env.DATABASE_URL);
  if (!['127.0.0.1', 'localhost'].includes(url.hostname) || !/[_-](test|lifecycle)$/.test(url.pathname)) {
    throw new Error('Admin operations tests require a disposable loopback database with a test or lifecycle suffix');
  }
  const prisma = getPrisma();
  const suffix = randomUUID();
  const timezone = testTimezone();
  const today = venueLocalDateTime(new Date(), timezone).date;
  const original = primaryVenue ? await prisma.venue.findUniqueOrThrow({ where: { slug: 'besa-nagpur' } }) : null;
  const venue = original
    ? await prisma.venue.update({ where: { id: original.id }, data: { timezone } })
    : await prisma.venue.create({ data: {
      slug: `operations-${suffix}`, name: 'Operations Venue', timezone,
      address: 'Test address', city: 'Nagpur', rolloverTime: timeValue('08:00'),
    } });
  const testApp = app || createApp({
    configOverrides: { database: { enabled: true }, bookings: { taxRate: 0 } },
  });
  const userIds = [];
  const courtIds = [];
  const phones = [];
  const password = 'Local-Operations-Test!';
  const newPhone = () => {
    const phone = `+919${randomInt(100000000, 999999999)}`;
    phones.push(phone);
    return phone;
  };

  const person = async (role, authMethod = 'admin_password') => {
    const email = `${role}-${randomUUID()}@example.com`;
    const assignment = role && await prisma.role.findUniqueOrThrow({ where: { name: role } });
    const user = await prisma.user.create({ data: {
      name: role || 'Test Customer', onboardingCompletedAt: new Date(),
      ...(role ? {
        adminCredential: { create: { email, passwordHash: await createPasswordHash(password), status: 'active' } },
        venueRoles: { create: { venueId: venue.id, roleId: assignment.id } },
      } : { phone: newPhone(), isPhoneVerified: true }),
    } });
    userIds.push(user.id);
    const session = await prisma.authSession.create({ data: {
      userId: user.id, authMethod, expiresAt: new Date(Date.now() + 3600000),
    } });
    const token = createAccessToken({
      userId: user.id, sessionId: session.id, config: testApp.get('config').auth,
    });
    return { user, email, password, token, sessionId: session.id };
  };

  const court = async (name, { withSchedule = true } = {}) => {
    const row = await prisma.court.create({ data: {
      name, venueId: venue.id, environment: 'outdoor', basePrice: { create: { amount: 500 } },
    } });
    courtIds.push(row.id);
    if (withSchedule) {
      await prisma.schedule.create({ data: {
        courtId: row.id, venueId: venue.id, dayOfWeek: [0, 1, 2, 3, 4, 5, 6],
        openTime: timeValue('00:00'), closeTime: timeValue('23:59'), slotDurationMins: 60,
      } });
    }
    return row;
  };

  const cleanUp = async () => {
    const where = original
      ? { venueId: venue.id, slots: { some: { courtId: { in: courtIds } } } }
      : { venueId: venue.id };
    await prisma.refund.deleteMany({ where: { payment: { booking: where } } });
    await prisma.booking.deleteMany({ where });
    await prisma.scheduleException.deleteMany({ where: original ? { courtId: { in: courtIds } } : { venueId: venue.id } });
    await prisma.court.deleteMany({ where: original ? { id: { in: courtIds } } : { venueId: venue.id } });
    await prisma.otpRequest.deleteMany({ where: { phone: { in: phones } } });
    await prisma.user.deleteMany({ where: { OR: [{ id: { in: userIds } }, { phone: { in: phones } }] } });
    if (original) await prisma.venue.update({ where: { id: original.id }, data: { timezone: original.timezone } });
    else await prisma.venue.delete({ where: { id: venue.id } });
  };

  return { app: testApp, prisma, venue, today, person, court, newPhone, cleanUp };
};
