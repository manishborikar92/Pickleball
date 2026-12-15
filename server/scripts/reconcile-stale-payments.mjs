#!/usr/bin/env node

import config from '../src/config/env.js';
import { disconnectPrisma } from '../src/lib/prisma.js';
import logger from '../src/utils/logger.js';
import { createDefaultPaymentsService } from '../src/modules/payments/index.js';

try {
  await createDefaultPaymentsService({ config }).run();
  logger.info('Razorpay reconciliation batch finished');
} catch (error) {
  logger.error('Razorpay reconciliation batch failed', { error });
  process.exitCode = 1;
} finally {
  await disconnectPrisma();
}
