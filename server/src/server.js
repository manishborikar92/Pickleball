import { pathToFileURL } from 'url';
import createApp from './app.js';
import config from './config/env.js';
import { connectDatabase, disconnectDatabase } from './config/database.js';
import { createShutdownManager } from './core/lifecycle.js';
import { createScheduler } from './core/scheduler.js';
import logger from './utils/logger.js';

// Module factories for the scheduler service graph.
import { createDefaultAuthService } from './modules/auth/index.js';
import { createAdminLifecycleService } from './modules/auth/admin-lifecycle.service.js';
import { createDefaultBookingsService } from './modules/bookings/index.js';
import { createDefaultPaymentsService } from './modules/payments/index.js';
import { createDefaultVenuesService } from './modules/venues/index.js';
import { createDefaultRewardsService } from './modules/rewards/index.js';
import { createDefaultNotificationsService } from './modules/notifications/index.js';

const startServer = async () => {
  let shutdownManager;

  const handleFatalError = (type, error) => {
    logger.error(`Fatal ${type}`, { error });
    if (shutdownManager) {
      shutdownManager.shutdown(type);
    } else {
      process.exit(1);
    }
  };

  const handleSignal = (signal) => {
    logger.info(`Received ${signal}`);
    if (shutdownManager) {
      shutdownManager.shutdown(signal);
    } else {
      process.exit(0);
    }
  };

  process.once('uncaughtException', (error) => handleFatalError('uncaughtException', error));
  process.once('unhandledRejection', (reason) => handleFatalError('unhandledRejection', reason));
  process.once('SIGTERM', () => handleSignal('SIGTERM'));
  process.once('SIGINT', () => handleSignal('SIGINT'));

  await connectDatabase(config);

  const authService = createDefaultAuthService({ config });
  const paymentsService = createDefaultPaymentsService({ config, authService });
  const app = createApp({ paymentsService });
  const server = app.listen(config.app.port, config.app.host);

  await new Promise((resolve, reject) => {
    server.once('listening', resolve);
    server.once('error', reject);
  });

  const address = server.address();
  logger.info('HTTP server started', {
    service: config.app.name,
    env: config.env,
    host: typeof address === 'object' ? address.address : config.app.host,
    port: typeof address === 'object' ? address.port : config.app.port,
    apiPrefix: config.app.apiPrefix,
  });

  // ── Background Scheduler ──────────────────────────────────────────────
  // Isolated service graph — independent from the HTTP router's graph.
  // The Prisma client is a process-wide singleton, so the connection pool
  // is shared. Services are stateless factories, so duplication is safe.
  const venueService = createDefaultVenuesService();
  const adminLifecycle = createAdminLifecycleService({ config });
  const bookingsService = createDefaultBookingsService({ config, venueService });
  const rewardsService = createDefaultRewardsService();
  const notificationsService = createDefaultNotificationsService({ config });
  const scheduler = createScheduler({
    jobs: [
      { name: 'purge-expired-records', execute: () => authService.purgeExpiredRecords() },
      { name: 'dispatch-admin-auth-email', execute: () => adminLifecycle.dispatch() },
      { name: 'purge-admin-auth-records', execute: () => adminLifecycle.purge() },
      { name: 'expire-pending-holds', execute: () => bookingsService.expirePendingHolds() },
      { name: 'sweep-completed-bookings', execute: () => bookingsService.sweepCompletedBookings() },
      { name: 'sweep-expired-reward-instances', execute: () => rewardsService.sweepExpiredInstances() },
      { name: 'dispatch-due-notifications', execute: () => notificationsService.dispatchDueNotifications() },
    ],
    intervalMs: config.scheduler.intervalMs,
    disabled: config.isTest || config.scheduler.disabled,
    logger,
  });
  const paymentsScheduler = createScheduler({
    jobs: [{ name: 'reconcile-razorpay', execute: paymentsService.run }],
    intervalMs: 3000,
    disabled: config.isTest || config.scheduler.disabled,
    logger: { ...logger, info() {} },
  });

  scheduler.start();
  paymentsScheduler.start();

  shutdownManager = createShutdownManager({
    server,
    config,
    cleanup: [() => Promise.all([scheduler.stop(), paymentsScheduler.stop()]), disconnectDatabase],
  });

  return { app, server, shutdownManager, scheduler };
};

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const args = process.argv.slice(2);
  if (args.length === 1 && ['--help', '-h'].includes(args[0])) {
    process.stdout.write('Usage: npm start. Configure the API through environment variables such as HOST and PORT.\n');
  } else if (args.length) {
    process.stderr.write('The API server accepts no command-line options. Run with --help for usage.\n');
    process.exitCode = 1;
  } else {
    startServer().catch((error) => {
      logger.error('Failed to start server', { error });
      process.exit(1);
    });
  }
}
