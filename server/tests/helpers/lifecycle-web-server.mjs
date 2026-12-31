import { randomUUID } from 'node:crypto';
import { createHmac } from 'node:crypto';

process.env.NODE_ENV = 'test';
process.env.LOG_LEVEL = 'error';

const databaseName = process.env.DATABASE_URL && new URL(process.env.DATABASE_URL).pathname.slice(1);
if (!/^pickleball_e2e_[a-f0-9]{32}$/.test(databaseName || '')) {
  throw new Error('Run npm run test:e2e to provision the browser fixture database');
}

const { createAdminLifecycleFixture, emailLink } = await import('./admin-lifecycle-fixture.js');
const { createAdminOperationsFixture, dateOffset, timeValue } = await import('./admin-operations-fixture.js');
const { createBookingHistoryFixture } = await import('./booking-history-fixture.js');
const { createDefaultBookingsRepository } = await import('../../src/modules/bookings/index.js');
const { createPaymentsRepository } = await import('../../src/modules/payments/payments.repository.js');
const { createPaymentsService } = await import('../../src/modules/payments/payments.service.js');
const { RazorpayError } = await import('../../src/modules/payments/razorpay.js');
const operations = await createAdminOperationsFixture({ primaryVenue: true });
const operationsAdmin = await operations.person('manager');
const operationsCourt = await operations.court(`Browser Operations Court ${randomUUID().slice(0, 8)}`, { withSchedule: false });
const auditRoot = process.env.ADMIN_DESKTOP_AUDIT === '1' ? await operations.person('super_admin') : null;
const originalNotificationSettings = auditRoot && await operations.prisma.notificationSetting.findUnique({
  where: { venueId: operations.venue.id },
  select: { remindersEnabled: true, reviewRequestsEnabled: true, updatedBy: true, updatedAt: true },
});
let lifecycleClockOffset = 0;
let pricing;
let courtManagement;
let overview;
let failOverview = false;
let failCourtAvailability = false;
let managementCustomer;
const customerAuthFixtures = new Map();
const orders = [];
const orderAttempts = new Map();
const checkoutSecret = 'local-browser-test-only';
const payments = createPaymentsRepository();
const paymentsService = createPaymentsService({
  repository: payments,
  bookingRepository: createDefaultBookingsRepository(),
  checkoutSecret,
  razorpay: {
    keyId: 'rzp_test_fixture',
    findOrders: async () => ({ items: [] }),
    async createOrder(input) {
      // Simulate an accepted order whose response and first lookup were lost.
      orders.push({ ...input, id: 'order_' + randomUUID().replaceAll('-', '') });
      throw new RazorpayError('create_order', 503, { retryable: true });
    },
    fetchOrderPayments: async (id) => ({ items: orderAttempts.get(id) || [] }),
    async fetchPayment(id) {
      const order = orders.find(item => id === 'pay_' + item.id.slice(6));
      return { id, order_id: order.id, amount: order.amount, currency: order.currency,
        captured: true, status: 'captured', method: 'upi' };
    },
  },
});
let bookingHistory;
let nextHistoryRead;
const fixture = await createAdminLifecycleFixture({
  origin: 'http://127.0.0.1:5500',
  paymentsService,
  readClock: () => new Date(Date.now() + lifecycleClockOffset),
  configureRoutes(router, { root, email, prisma, deliveries, lifecycle, venue, loginLimiter, otpLimiter }) {
    const browserEmails = Object.fromEntries(['staff', 'manager', 'super_admin'].map((role) => [role, email(`browser-${role}`)]));
    router.get('/__test/fixture', (_req, res) => res.json({ root, browserEmails }));
    // Independent scenarios share the loopback IP. Reset only the fixture's
    // real login limiter between them, so each exercises the normal quota.
    router.post('/__test/reset-login-limit', (req, res) => {
      loginLimiter.resetKey(req.ip);
      res.sendStatus(204);
    });
    router.post('/__test/overview/launch-venue-unavailable', async (req, res) => {
      loginLimiter.resetKey(req.ip);
      overview = await createAdminOperationsFixture({ app: fixture.app });
      const admin = await overview.person('manager');
      const manager = await prisma.role.findUniqueOrThrow({ where: { name: 'manager' } });
      await overview.court('Overview fallback court', { withSchedule: false });
      await prisma.venueUserRole.create({
        data: { venueId: operations.venue.id, userId: admin.user.id, roleId: manager.id },
      });
      await prisma.venue.update({ where: { id: operations.venue.id }, data: { isActive: false } });
      res.json({ email: admin.email, password: admin.password });
    });
    router.delete('/__test/overview/launch-venue-unavailable', async (_req, res) => {
      failOverview = false;
      if (overview) {
        await prisma.venue.update({ where: { id: operations.venue.id }, data: { isActive: operations.venue.isActive } });
        await overview.cleanUp();
        overview = null;
      }
      res.sendStatus(204);
    });
    router.post('/__test/overview/failure', (_req, res) => {
      failOverview = true;
      res.sendStatus(204);
    });
    router.get('/admin/venues/:venueId/overview', (req, res, next) => {
      if (!failOverview || overview?.venue.id !== req.params.venueId) return next();
      failOverview = false;
      return res.status(503).json({ success: false, message: 'Test overview failure', data: {} });
    });
    router.get('/__test/customer-auth', async (req, res) => {
      otpLimiter.resetKey(req.ip);
      const scope = await createAdminOperationsFixture({ app: fixture.app });
      const court = await scope.court('Customer authentication test court');
      const returning = await scope.person(null, 'customer_otp');
      const phones = [scope.newPhone(), returning.user.phone];
      const id = randomUUID();
      customerAuthFixtures.set(id, { scope, phones });
      res.json({
        id, phones: phones.map((phone) => phone.slice(3)), slug: scope.venue.slug,
        date: dateOffset(scope.today, 1), court: court.name, courtId: court.id, venueId: scope.venue.id,
      });
    });
    router.post('/__test/customer-auth/:id/next-court', (req, res) => {
      const entry = customerAuthFixtures.get(req.params.id);
      if (!entry) return res.sendStatus(404);
      entry.addCourtOnAvailability = true;
      res.sendStatus(204);
    });
    router.use('/venues/:venueId/availability', async (req, _res, next) => {
      const entry = [...customerAuthFixtures.values()].find(({ scope, addCourtOnAvailability }) =>
        addCourtOnAvailability && scope.venue.id === req.params.venueId);
      if (req.method === 'GET' && entry) {
        entry.addCourtOnAvailability = false;
        await entry.scope.court('Newly available court');
      }
      next();
    });
    router.post('/__test/customer-auth/:id/order', async (req, res) => {
      const entry = customerAuthFixtures.get(req.params.id);
      if (!entry) return res.sendStatus(404);
      const bookings = await prisma.booking.findMany({
        where: { venueId: entry.scope.venue.id }, include: { payments: true },
      });
      const ledger = bookings.flatMap(booking => booking.payments);
      const matching = orders.filter(order => ledger.some(payment => payment.receipt === order.receipt));
      const [order] = matching;
      const [payment] = ledger;
      if (!order || !payment) return res.sendStatus(404);
      if (req.body?.expire && bookings[0].status === 'pending_payment') {
        await prisma.booking.update({ where: { id: bookings[0].id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      }
      // Release the delayed response only for this test venue's payment.
      if (req.body?.ready && payment.status === 'order_pending') {
        await payments.attachOrder(payment.id, order, new Date());
      }
      const providerId = 'pay_' + order.id.slice(6);
      if (req.body?.attempt === 'authorized') {
        orderAttempts.set(order.id, [{
          id: providerId, order_id: order.id, amount: order.amount, currency: order.currency,
          status: 'authorized', captured: false, method: 'upi',
        }]);
      }
      if (req.body?.attempt === 'failed') await payments.recordFailedAttempt(payment.id, new Date());
      if (req.body?.attempt === 'clear') orderAttempts.delete(order.id);
      res.json({
        bookings: bookings.length, payments: ledger.length, orders: matching.length,
        bookingId: bookings[0].id, bookingStatus: bookings[0].status, paymentStatus: payment.status,
        expiresAt: bookings[0].expiresAt,
        orderId: order.id, amount: order.amount,
        proof: {
          razorpay_order_id: order.id, razorpay_payment_id: providerId,
          razorpay_signature: createHmac('sha256', checkoutSecret).update(order.id + '|' + providerId).digest('hex'),
        },
      });
    });
    router.get('/__test/customer-auth/:id/otp-count/:index', async (req, res) => {
      const phone = customerAuthFixtures.get(req.params.id)?.phones[Number(req.params.index)];
      if (!phone) return res.sendStatus(404);
      res.json({ count: await prisma.otpRequest.count({ where: { phone } }) });
    });
    router.post('/__test/customer-auth/:id/age/:index', async (req, res) => {
      const phone = customerAuthFixtures.get(req.params.id)?.phones[Number(req.params.index)];
      if (!phone) return res.sendStatus(404);
      const latest = await prisma.otpRequest.findFirst({ where: { phone }, orderBy: { createdAt: 'desc' } });
      if (!latest) return res.sendStatus(404);
      await prisma.otpRequest.update({ where: { id: latest.id }, data: { createdAt: new Date(Date.now() - 31000) } });
      res.sendStatus(204);
    });
    router.post('/__test/customer-auth/:id/cleanup', async (req, res) => {
      const entry = customerAuthFixtures.get(req.params.id);
      if (!entry) return res.sendStatus(404);
      await entry.scope.cleanUp();
      customerAuthFixtures.delete(req.params.id);
      res.sendStatus(204);
    });
    router.post('/__test/booking-history', async (req, res) => {
      otpLimiter.resetKey(req.ip);
      if (bookingHistory) {
        await prisma.walletTransaction.deleteMany({ where: { userId: bookingHistory.customer.user.id } });
        await bookingHistory.cleanUp();
      }
      nextHistoryRead = null;
      bookingHistory = await createBookingHistoryFixture(fixture.app);
      res.json({
        phone: bookingHistory.customer.user.phone.slice(3),
        emptyPhone: bookingHistory.empty.user.phone.slice(3),
        ids: bookingHistory.sorted.map(({ id }) => id),
        otherId: bookingHistory.otherBooking.id,
        rewardId: bookingHistory.rewardBooking.id,
        reviewedId: bookingHistory.reviewedBooking.id,
      });
    });
    router.post('/__test/booking-history/ledger', async (_req, res) => {
      const userId = bookingHistory.customer.user.id;
      await prisma.$transaction([
        prisma.walletTransaction.createMany({ data: Array.from({ length: 55 }, (_, index) => ({
          userId, amount: 1, balanceAfter: index + 1, type: 'credit_issued',
          reason: 'Booking credit ' + (index + 1), createdAt: new Date(Date.now() - (55 - index) * 60000),
        })) }),
        prisma.user.update({ where: { id: userId }, data: { walletCredits: 55 } }),
      ]);
      res.sendStatus(204);
    });
    router.post('/__test/booking-history/next-read/:mode', (req, res) => {
      const { mode } = req.params;
      if (!['delay', 'failure', 'malformed'].includes(mode)) return res.sendStatus(400);
      nextHistoryRead = { mode, page: req.query.page, limit: req.query.limit, status: req.query.status };
      res.sendStatus(204);
    });
    router.get('/users/me/bookings', async (req, res, next) => {
      if (!nextHistoryRead || ['page', 'limit', 'status'].some((key) => nextHistoryRead[key] !== req.query[key])) return next();
      const { mode } = nextHistoryRead;
      nextHistoryRead = null;
      if (mode === 'failure') return res.status(503).json({ success: false, message: 'Test history failure', data: {} });
      if (mode === 'malformed') return res.json({ success: true, data: [null], meta: { pagination: { page: Number(req.query.page), limit: Number(req.query.limit), total: 1 } } });
      if (mode === 'delay') await new Promise((resolve) => setTimeout(resolve, 1500));
      next();
    });
    router.delete('/__test/booking-history', async (req, res) => {
      nextHistoryRead = null;
      otpLimiter.resetKey(req.ip);
      if (bookingHistory) {
        await prisma.walletTransaction.deleteMany({ where: { userId: bookingHistory.customer.user.id } });
        await bookingHistory.cleanUp();
      }
      bookingHistory = null;
      res.sendStatus(204);
    });
    router.get('/__test/management', async (_req, res) => {
      const lockedEmail = email('browser-locked');
      const staff = await prisma.role.findUniqueOrThrow({ where: { name: 'staff' } });
      const credential = await prisma.adminCredential.findUniqueOrThrow({ where: { userId: root.userId } });
      await prisma.user.create({ data: { name: 'Locked Browser Admin', onboardingCompletedAt: new Date(), adminCredential: { create: { email: lockedEmail, passwordHash: credential.passwordHash, status: 'locked', lockedUntil: new Date(Date.now() + 20 * 60000), failedLoginAttempts: 10 } }, venueRoles: { create: { venueId: venue.id, roleId: staff.id } } } });
      const phone = operations.newPhone();
      const newPhone = operations.newPhone();
      managementCustomer = await prisma.user.create({ data: { name: 'Browser Customer', phone, isPhoneVerified: true, onboardingCompletedAt: new Date() } });
      await prisma.booking.create({ data: { venueId: venue.id, userId: managementCustomer.id, slotDate: new Date('2026-12-01'), sessionStartTime: timeValue('09:00'), sessionEndTime: timeValue('10:00'), sessionDurationMins: 60, courtCount: 1, slotUnitCount: 1, status: 'completed', baseAmount: 500, totalAmount: 500 } });
      res.json({ root, lockedEmail, phone, newPhone });
    });
    router.get('/__test/operations', (_req, res) => res.json({
      email: operationsAdmin.email, password: operationsAdmin.password, venueId: operations.venue.id,
      courtId: operationsCourt.id, courtName: operationsCourt.name, today: operations.today,
      tomorrow: dateOffset(operations.today, 1), playerPhone: operations.newPhone(),
    }));
    router.get('/__test/courts', async (_req, res) => {
      const scope = await createAdminOperationsFixture({ app: fixture.app, primaryVenue: true });
      courtManagement = scope;
      const admin = await scope.person('super_admin');
      const manager = await scope.person('manager');
      const customer = await scope.person(null, 'customer_otp');
      const first = await scope.court(`Browser Managed Court ${randomUUID().slice(0, 8)}`);
      const second = await scope.court(`Browser Filter Court ${randomUUID().slice(0, 8)}`);
      const tomorrow = dateOffset(scope.today, 1);
      await scope.prisma.scheduleException.createMany({ data: [
        { courtId: first.id, exceptionDate: new Date(`${scope.today}T00:00:00.000Z`), reason: 'Managed court first exception' },
        { courtId: first.id, exceptionDate: new Date(`${tomorrow}T00:00:00.000Z`), reason: 'Managed court second exception' },
        { courtId: second.id, exceptionDate: new Date(`${tomorrow}T00:00:00.000Z`), reason: 'Other court exception' },
      ].map((row) => ({ ...row, venueId: scope.venue.id, createdBy: admin.user.id,
        exceptionType: 'blocked', openTime: timeValue('08:00'), closeTime: timeValue('09:00'),
      })) });
      res.json({
        admin: { email: admin.email, password: admin.password, token: admin.token },
        manager: { email: manager.email, password: manager.password }, customerToken: customer.token,
        first: { id: first.id, name: first.name }, second: { id: second.id, name: second.name },
        venueId: scope.venue.id, today: scope.today, tomorrow, playerPhone: scope.newPhone(),
      });
    });
    router.post('/__test/courts/inventory', async (_req, res) => {
      if (!courtManagement) return res.sendStatus(404);
      for (let index = 1; index <= 21; index += 1) {
        await courtManagement.court(`Browser pagination court ${index}`, { withSchedule: false });
      }
      return res.sendStatus(204);
    });
    router.post('/__test/courts/fail-availability', (_req, res) => {
      failCourtAvailability = true;
      res.sendStatus(204);
    });
    router.get('/admin/venues/:venueId/bookings/availability', (req, res, next) => {
      if (!failCourtAvailability || courtManagement?.venue.id !== req.params.venueId) return next();
      failCourtAvailability = false;
      return res.status(503).json({ success: false, message: 'Test availability failure', data: {} });
    });
    router.post('/__test/courts/cleanup', async (_req, res) => {
      if (courtManagement) await courtManagement.cleanUp();
      courtManagement = null;
      failCourtAvailability = false;
      res.sendStatus(204);
    });
    router.get('/__test/pricing', async (_req, res) => {
      const operationsFixture = await createAdminOperationsFixture({ app: fixture.app, primaryVenue: true });
      const manager = await operationsFixture.person('manager');
      const staff = await operationsFixture.person('staff');
      const customer = await operationsFixture.person(null, 'customer_otp');
      const court = await operationsFixture.court('Browser Pricing Court');
      const repair = await operationsFixture.court('Offline court needing a rate', { withSchedule: false });
      await operationsFixture.prisma.court.update({ where: { id: repair.id }, data: { status: 'offline' } });
      await operationsFixture.prisma.basePrice.delete({ where: { courtId: repair.id } });
      const prefix = `UI-${randomUUID().slice(0, 8).toUpperCase()}`;
      pricing = { operationsFixture, prefix };
      return res.json({ manager: { token: manager.token, role: 'manager' }, staff: { token: staff.token, role: 'staff' },
        customerPhone: customer.user.phone.slice(3), walkInPhone: operationsFixture.newPhone(),
        venueId: operationsFixture.venue.id, slug: operationsFixture.venue.slug, courtName: court.name,
        tomorrow: dateOffset(operationsFixture.today, 1), prefix,
      });
    });
    router.post('/__test/pricing/cleanup', async (_req, res) => {
      if (pricing) {
        const { operationsFixture: scope, prefix } = pricing;
        await scope.prisma.pricingRule.deleteMany({ where: { venueId: scope.venue.id, name: { startsWith: prefix } } });
        await scope.cleanUp();
        await scope.prisma.coupon.deleteMany({ where: { venueId: scope.venue.id, code: { startsWith: prefix } } });
        pricing = null;
      }
      return res.sendStatus(204);
    });
    if (auditRoot) {
      let responsive;
      router.post('/__test/responsive-admin', async (req, res) => {
        loginLimiter.resetKey(req.ip);
        responsive = await createAdminOperationsFixture({ app: fixture.app, primaryVenue: true });
        const { email, password } = await responsive.person('super_admin');
        res.json({ email, password });
      });
      router.delete('/__test/responsive-admin', async (_req, res) => {
        await responsive?.cleanUp();
        responsive = null;
        res.sendStatus(204);
      });
      const roles = ['manager', 'staff'];
      const auditEmails = Object.fromEntries(roles.map((role) => [role, email(`desktop-audit-${role}`)]));
      router.get('/__test/admin-audit', (_req, res) => res.json({
        root: { email: auditRoot.email, password: auditRoot.password },
        emails: auditEmails, venueId: operations.venue.id, today: operations.today,
        tomorrow: dateOffset(operations.today, 1), phone: operations.newPhone(),
      }));
      router.get('/__test/admin-audit/activation/:role', async (req, res) => {
        if (!roles.includes(req.params.role)) return res.sendStatus(404);
        await lifecycle.dispatch();
        const message = deliveries.findLast(({ payload }) => payload.to[0] === auditEmails[req.params.role]
          && emailLink(payload).pathname === '/admin/activate');
        if (!message) return res.sendStatus(404);
        return res.json({ link: emailLink(message.payload).href });
      });
      router.post('/__test/admin-audit/cleanup', async (_req, res) => {
        const accounts = await prisma.adminCredential.findMany({
          where: { email: { in: Object.values(auditEmails) } }, select: { userId: true },
        });
        const actors = [auditRoot.user.id, ...accounts.map(({ userId }) => userId)];
        const editedSettings = { venueId: operations.venue.id, updatedBy: auditRoot.user.id };
        if (originalNotificationSettings) {
          await prisma.notificationSetting.updateMany({ where: editedSettings, data: originalNotificationSettings });
        } else {
          await prisma.notificationSetting.deleteMany({ where: editedSettings });
        }
        await prisma.booking.deleteMany({ where: { venueId: operations.venue.id, createdBy: { in: actors } } });
        await prisma.scheduleException.deleteMany({ where: { venueId: operations.venue.id, createdBy: { in: actors } } });
        await prisma.rewardMechanism.deleteMany({
          where: { venueId: operations.venue.id, name: { in: ['Desktop audit scratch card', 'Desktop audit scratch card revised'] } },
        });
        res.sendStatus(204);
      });
      router.post('/__test/admin-audit/exception-pages', async (_req, res) => {
        const manager = await prisma.adminCredential.findUniqueOrThrow({ where: { email: auditEmails.manager } });
        await prisma.scheduleException.createMany({ data: Array.from({ length: 21 }, (_, index) => ({
          venueId: operations.venue.id, courtId: operationsCourt.id, createdBy: manager.userId,
          exceptionDate: new Date(`${dateOffset(operations.today, index + 3)}T00:00:00.000Z`),
          exceptionType: 'closed', reason: `Desktop date filter test ${index + 1}`,
        })) });
        res.sendStatus(204);
      });
      router.post('/__test/admin-audit/booking-pages', async (_req, res) => {
        const staff = await prisma.adminCredential.findUniqueOrThrow({ where: { email: auditEmails.staff } });
        const walkIn = await prisma.booking.findFirstOrThrow({
          where: { venueId: operations.venue.id, createdBy: staff.userId, bookingType: 'walk_in' },
          include: { slots: true },
        });
        await prisma.$transaction(Array.from({ length: 21 }, (_, index) => {
          const slotDate = new Date(`${dateOffset(operations.today, index + 1)}T00:00:00.000Z`);
          const slotStartTime = timeValue('17:00');
          const slotEndTime = timeValue('18:00');
          return prisma.booking.create({ data: {
            venueId: walkIn.venueId, userId: walkIn.userId, createdBy: staff.userId, slotDate,
            sessionStartTime: slotStartTime, sessionEndTime: slotEndTime, sessionDurationMins: 60,
            courtCount: 1, slotUnitCount: 1, status: 'cancelled', bookingType: 'walk_in',
            baseAmount: 500, totalAmount: 500, notes: `Desktop test page row ${index + 1}`,
            slots: { create: {
              courtId: walkIn.slots[0].courtId, slotDate, slotStartTime, slotEndTime, status: 'cancelled', unitPrice: 500,
            } },
          } });
        }));
        res.sendStatus(204);
      });
      router.post('/__test/admin-audit/activity', async (_req, res) => {
        const slotDate = new Date(`${dateOffset(operations.today, -14)}T00:00:00.000Z`);
        const slotStartTime = timeValue('09:00');
        const slotEndTime = timeValue('10:00');
        await prisma.booking.create({ data: {
          venueId: operations.venue.id, userId: auditRoot.user.id, createdBy: auditRoot.user.id, slotDate,
          sessionStartTime: slotStartTime, sessionEndTime: slotEndTime, sessionDurationMins: 60,
          courtCount: 1, slotUnitCount: 1, status: 'completed', bookingType: 'walk_in',
          baseAmount: 500, totalAmount: 500,
          slots: { create: {
            courtId: operationsCourt.id, slotDate, slotStartTime, slotEndTime, status: 'completed', unitPrice: 500,
          } },
          notifications: { create: {
            venueId: operations.venue.id, userId: auditRoot.user.id, type: 'review_request',
            status: 'sent', scheduledFor: new Date(), sentAt: new Date(), provider: 'dry_run',
          } },
        } });
        res.sendStatus(204);
      });
      router.post('/__test/admin-audit/voucher', async (_req, res) => {
        const staff = await prisma.adminCredential.findUniqueOrThrow({ where: { email: auditEmails.staff } });
        const booking = await prisma.booking.findFirstOrThrow({
          where: { venueId: operations.venue.id, createdBy: staff.userId, bookingType: 'walk_in' },
          orderBy: { createdAt: 'desc' },
        });
        const mechanism = await prisma.rewardMechanism.findFirstOrThrow({
          where: { venueId: operations.venue.id, name: 'Desktop audit scratch card revised' },
          orderBy: { createdAt: 'desc' },
        });
        const code = `RWD-${randomUUID().slice(0, 8).toUpperCase()}`;
        const validUntil = new Date(Date.now() + 86400000);
        await prisma.rewardInstance.create({ data: {
          mechanismId: mechanism.id, mechanismType: mechanism.type, userId: booking.userId, bookingId: booking.id,
          status: 'revealed', prizeType: 'voucher', configSnapshot: mechanism.config, expiresAt: validUntil,
          outcome: { prize_id: 'audit', label: 'Desktop Counter Voucher', type: 'voucher' },
          revealedAt: new Date(), voucherCode: code, voucherValidUntil: validUntil,
        } });
        res.json({ code });
      });
      router.post('/__test/admin-audit/reward-pages', async (_req, res) => {
        const staff = await prisma.adminCredential.findUniqueOrThrow({ where: { email: auditEmails.staff } });
        const booking = await prisma.booking.findFirstOrThrow({
          where: { venueId: operations.venue.id, createdBy: staff.userId, bookingType: 'walk_in' },
        });
        const mechanism = await prisma.rewardMechanism.findFirstOrThrow({
          where: { venueId: operations.venue.id, name: 'Desktop audit scratch card revised' },
        });
        await prisma.$transaction(Array.from({ length: 11 }, (_, index) => {
          const slotDate = new Date(`${dateOffset(operations.today, -index - 1)}T00:00:00.000Z`);
          const slotStartTime = timeValue('11:00');
          const slotEndTime = timeValue('12:00');
          return prisma.booking.create({ data: {
            venueId: booking.venueId, userId: booking.userId, createdBy: staff.userId, slotDate,
            sessionStartTime: slotStartTime, sessionEndTime: slotEndTime, sessionDurationMins: 60,
            courtCount: 1, slotUnitCount: 1, status: 'completed', bookingType: 'walk_in',
            baseAmount: 500, totalAmount: 500,
            slots: { create: {
              courtId: operationsCourt.id, slotDate, slotStartTime, slotEndTime, status: 'completed', unitPrice: 500,
            } },
            rewardInstances: { create: {
              mechanismId: mechanism.id, mechanismType: mechanism.type, userId: booking.userId,
              status: 'pending', configSnapshot: mechanism.config,
              prizeType: 'no_prize', outcome: { prize_id: 'p1', type: 'no_prize', label: 'Desktop audit prize' },
              expiresAt: new Date(Date.now() + (index + 1) * 86400000),
            } },
          } });
        }));
        res.sendStatus(204);
      });
    }
    router.post('/__test/operations/cleanup', async (_req, res) => {
      await operations.cleanUp();
      res.sendStatus(204);
    });
    router.get('/__test/link/:purpose', async (req, res) => {
      await lifecycle.dispatch();
      const recipient = browserEmails[req.query.role];
      const message = deliveries.findLast(({ payload }) => payload.to[0] === recipient
        && emailLink(payload).pathname === `/admin/${req.params.purpose}`);
      if (!message) return res.sendStatus(404);
      return res.json({ link: emailLink(message.payload).href });
    });
    router.post('/__test/force', async (req, res) => {
      const recipient = browserEmails[req.query.role];
      if (!recipient) return res.sendStatus(404);
      await prisma.adminCredential.update({ where: { email: recipient }, data: { forcePasswordChange: true } });
      res.sendStatus(204);
    });
    router.post('/__test/invitation-cooldown', (_req, res) => {
      lifecycleClockOffset += 6 * 60 * 1000;
      res.sendStatus(204);
    });
    router.post('/__test/cleanup', async (_req, res) => {
      if (managementCustomer) {
        await prisma.notification.deleteMany({ where: { userId: managementCustomer.id } });
        await prisma.booking.deleteMany({ where: { userId: managementCustomer.id } });
        await prisma.phoneChangeChallenge.deleteMany({ where: { userId: managementCustomer.id } });
        await prisma.user.delete({ where: { id: managementCustomer.id } });
        managementCustomer = null;
      }
      await fixture.cleanUp();
      res.sendStatus(204);
    });
  },
});
fixture.app.listen(5501, '127.0.0.1');
