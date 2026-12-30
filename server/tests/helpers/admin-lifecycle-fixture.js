import { randomUUID } from 'node:crypto';
import createApp from '../../src/app.js';
import { buildConfig } from '../../src/config/env.js';
import { getPrisma } from '../../src/lib/prisma.js';
import { createAdminLifecycleService } from '../../src/modules/auth/admin-lifecycle.service.js';
import { createAdminLoginLimiter, createAuthRouter, createOtpLimiter } from '../../src/modules/auth/auth.routes.js';
import { createPasswordHash } from '../../src/modules/auth/auth.utils.js';
import { createDefaultAuthService } from '../../src/modules/auth/index.js';
import { createAdminAccountsRouter } from '../../src/modules/auth/admin-accounts.routes.js';
import { createAdminAccountsService } from '../../src/modules/auth/admin-accounts.service.js';

export const testPassword = 'Local-Test-Password!';

export const createAdminLifecycleFixture = async ({
  origin = 'https://frontend.example.com', readClock, send, configureRoutes, paymentsService,
} = {}) => {
  const prisma = getPrisma();
  const suffix = randomUUID();
  const email = (name) => `${name}-${suffix}@example.com`;
  const venue = await prisma.venue.create({
    data: {
      name: 'Lifecycle test venue', slug: `lifecycle-${suffix}`, address: 'Test address',
      city: 'Nagpur', timezone: 'Asia/Kolkata', rolloverTime: new Date('1970-01-01T08:00:00Z'),
    },
  });

  const createAdmin = async (name, role, other = {}) => {
    const venueRole = await prisma.role.upsert({ where: { name: role }, create: { name: role }, update: {} });
    const passwordHash = await createPasswordHash(testPassword);
    const user = await prisma.user.create({
      data: {
        name, onboardingCompletedAt: new Date(),
        adminCredential: { create: { email: email(name), status: 'active', passwordHash, ...other } },
        venueRoles: { create: { venueId: venue.id, roleId: venueRole.id } },
      },
    });
    return { userId: user.id, email: email(name), password: testPassword };
  };

  const root = await createAdmin('root', 'super_admin');
  const deliveries = [];
  const configOverrides = {
    database: { enabled: true },
    auth: { accessTokenSecret: 'local-lifecycle-tests-only-not-a-real-signing-key' },
    otp: { mode: 'test', testCode: '123456' },
    adminEmail: { origin, from: 'test@example.com', outboxKey: '12'.repeat(32) },
  };
  const config = buildConfig(configOverrides);
  const lifecycle = createAdminLifecycleService({
    prisma, config, clock: readClock,
    transport: {
      async send(payload, id) {
        deliveries.push({ payload, id });
        await send?.(payload, id);
      },
    },
  });
  const authService = createDefaultAuthService({ config });
  const loginLimiter = createAdminLoginLimiter();
  const otpLimiter = createOtpLimiter();
  const app = createApp({
    configOverrides,
    paymentsService,
    configureRoutes(router) {
      router.use('/auth', createAuthRouter({ authService, adminLifecycle: lifecycle, adminLoginLimiter: loginLimiter, otpLimiter }));
      router.use('/admin/venues/:venueId', createAdminAccountsRouter({ service: createAdminAccountsService({ prisma, adminLifecycle: lifecycle, clock: readClock }) }));
      configureRoutes?.(router, { prisma, lifecycle, deliveries, email, venue, root, loginLimiter, otpLimiter });
    },
  });
  const cleanUp = async () => {
    await lifecycle.dispatch();
    const users = await prisma.adminCredential.findMany({
      where: { email: { endsWith: `-${suffix}@example.com` } }, select: { userId: true },
    });
    const ids = users.map(({ userId }) => userId);
    await prisma.adminAuditEvent.deleteMany({ where: { OR: [
      { venueId: venue.id }, { actorId: { in: ids } }, { subjectUserId: { in: ids } },
    ] } });
    await prisma.adminAuthEmail.deleteMany({ where: { id: { in: deliveries.map(({ id }) => id) } } });
    await prisma.user.deleteMany({ where: { id: { in: ids } } });
    await prisma.venue.delete({ where: { id: venue.id } });
  };
  return { app, prisma, root, venue, email, deliveries, lifecycle, createAdmin, cleanUp };
};

export function emailLink(payload) {
  return new URL(payload.text.split('\n').find((line) => /^https?:\/\//.test(line)));
}
