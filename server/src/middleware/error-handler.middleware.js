import { Prisma } from '@prisma/client';
import { AppError, BadRequestError, ConflictError, NotFoundError, InternalServerError } from '../utils/api-error.js';
import { ApiResponse } from '../utils/api-response.js';
import logger from '../utils/logger.js';

const normalizeDatabaseError = (error, includeDetails) => {
  if (error instanceof Prisma.PrismaClientKnownRequestError) {
    if (error.code === 'P2002') {
      return new ConflictError('Duplicate value', {
        ...(includeDetails ? { fields: error.meta?.target || [] } : {}),
      });
    }
    if (error.code === 'P2025') {
      return new NotFoundError((includeDetails && error.meta?.cause) || 'Record not found');
    }
    if (error.code === 'P2003' || error.code === 'P2004') {
      return new BadRequestError('Database constraint failed', {
        code: error.code,
        ...(includeDetails ? { meta: error.meta } : {}),
      });
    }
  }

  if (error instanceof Prisma.PrismaClientValidationError) {
    return new BadRequestError('Database validation failed');
  }

  return error;
};

export const errorHandler = (err, req, res, _next) => {
  const config = req.app.get('config');
  const isProd = config?.isProduction;
  const path = req.originalUrl.split('?')[0];
  const privateRequest = ['/auth/', '/admin/venues/', '/payments/'].some((prefix) => path.startsWith(`${config?.app?.apiPrefix}${prefix}`));
  let normalized;
  if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
    normalized = new BadRequestError('Invalid JSON payload');
  } else if (err.status === 413 || err.type === 'entity.too.large') {
    normalized = new AppError('Payload too large', 413);
  } else {
    normalized = normalizeDatabaseError(err, !privateRequest);
  }


  const error = normalized instanceof AppError
    ? normalized
    : new InternalServerError(
        isProd || privateRequest ? 'Internal server error' : (normalized.message || 'Internal server error'),
        isProd || privateRequest ? {} : { stack: normalized.stack }
      );

  if (!error.isOperational || error.statusCode >= 500) {
    logger.error('Unhandled application error', {
      requestId: req.id,
      method: req.method,
      path: req.route?.path ? `${req.baseUrl}${req.route.path}` : req.path.split('?')[0],
      statusCode: error.statusCode,
      error: privateRequest ? { name: err.name, code: err.code } : err,
    });
  }

  const details = error.statusCode >= 500 && isProd ? {} : error.details;

  res.status(error.statusCode).json(ApiResponse.error(error.message, details));
};
