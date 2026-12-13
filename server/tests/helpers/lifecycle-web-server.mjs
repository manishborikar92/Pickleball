import { URL } from 'node:url';

const databaseUrl = new URL(process.env.LIFECYCLE_TEST_DATABASE_URL || '');
if (!['localhost', '127.0.0.1'].includes(databaseUrl.hostname) || !/[_-](test|lifecycle)$/.test(databaseUrl.pathname)) {
  throw new Error('Use a disposable loopback PostgreSQL database with a test or lifecycle suffix');
}
process.env.DATABASE_URL = databaseUrl.href;
process.env.DATABASE_ENABLED = 'false';
process.env.NODE_ENV = 'test';
process.env.OTP_MODE = 'test';
process.env.OTP_TEST_CODE = '123456';
process.env.ADMIN_AUTH_EMAIL_MODE = 'disabled';
process.env.NOTIFICATIONS_TRANSPORT_MODE = 'dry_run';
process.env.BOOKING_TAX_RATE = '0';
process.env.LOG_LEVEL = 'error';

const { createAdminLifecycleFixture, emailLink } = await import('./admin-lifecycle-fixture.js');
const { createAdminOperationsFixture, dateOffset } = await import('./admin-operations-fixture.js');
const operations = await createAdminOperationsFixture({ primaryVenue: true });
const operationsAdmin = await operations.person('manager');
const operationsCourt = await operations.court('Browser Operations Court', { withSchedule: false });
const fixture = await createAdminLifecycleFixture({
  origin: 'http://127.0.0.1:5500',
  configureRoutes(router, { root, email, prisma, deliveries, lifecycle }) {
    const browserEmail = email('browser');
    router.get('/__test/fixture', (_req, res) => res.json({ root, browserEmail }));
    router.get('/__test/operations', (_req, res) => res.json({
      email: operationsAdmin.email, password: operationsAdmin.password, venueId: operations.venue.id,
      courtId: operationsCourt.id, courtName: operationsCourt.name, today: operations.today,
      tomorrow: dateOffset(operations.today, 1), playerPhone: operations.newPhone(),
    }));
    router.post('/__test/operations/cleanup', async (_req, res) => {
      await operations.cleanUp();
      res.sendStatus(204);
    });
    router.get('/__test/link/:purpose', async (req, res) => {
      await lifecycle.dispatch();
      const message = deliveries.findLast(({ payload }) => payload.to[0] === browserEmail
        && emailLink(payload).pathname === `/admin/${req.params.purpose}`);
      if (!message) return res.sendStatus(404);
      return res.json({ link: emailLink(message.payload).href });
    });
    router.post('/__test/force', async (_req, res) => {
      await prisma.adminCredential.update({ where: { email: browserEmail }, data: { forcePasswordChange: true } });
      res.sendStatus(204);
    });
    router.post('/__test/cleanup', async (_req, res) => {
      await fixture.cleanUp();
      res.sendStatus(204);
    });
  },
});
fixture.app.listen(5501, '127.0.0.1');
