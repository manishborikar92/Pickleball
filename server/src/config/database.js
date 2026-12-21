import { getPrisma, disconnectPrisma } from '../lib/prisma.js';
import logger from '../utils/logger.js';

export const connectDatabase = async (config) => {
  if (config.isTest && !config.database.enabled) {
    logger.info('Database connection disabled');
    return null;
  }

  if (!config.isTest && !config.database.url) {
    throw new Error('DATABASE_URL is required for application startup');
  }

  const prisma = getPrisma();
  await prisma.$connect();
  logger.info('PostgreSQL connected');
  return prisma;
};

export const disconnectDatabase = async () => {
  await disconnectPrisma();
  logger.info('PostgreSQL disconnected');
};
