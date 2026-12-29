import { PrismaClient } from '@prisma/client';

import config from '../config/env.js';
import logger from '../utils/logger.js';
import { TransactionPg } from './transaction-pg.js';

let prismaInstance;

export const getPrisma = () => {
  if (prismaInstance) {
    return prismaInstance;
  }

  const dbUrl = config.database.url;
  if (!dbUrl) {
    throw new Error('DATABASE_URL is required to initialize Prisma');
  }

  const adapter = new TransactionPg({
    connectionString: dbUrl,
  });

  prismaInstance = new PrismaClient({ adapter });
  return prismaInstance;
};

export const readSnapshot = (db, work) => db.$transaction(work, { isolationLevel: 'RepeatableRead' });

export const disconnectPrisma = async () => {
  if (prismaInstance) {
    await prismaInstance.$disconnect();
    prismaInstance = undefined;
  }
};

export const getDatabaseHealth = async ({ enabled = false } = {}) => {
  if (!enabled) {
    return {
      provider: 'postgresql',
      state: 'disabled',
      ready: true,
    };
  }

  try {
    const prisma = getPrisma();
    await prisma.$queryRaw`SELECT 1`;
    return {
      provider: 'postgresql',
      state: 'connected',
      ready: true,
    };
  } catch (error) {
    logger.error('Database health check failed', { error });
    return {
      provider: 'postgresql',
      state: 'unavailable',
      ready: false,
      error: 'Database connection failed',
    };
  }
};
