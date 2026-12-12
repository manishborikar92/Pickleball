import { BadRequestError } from '../utils/api-error.js';
import { storeValidatedRequestData } from '../utils/request-validation.js';

export const validate = (schema, source = 'body', classifyError) => (req, _res, next) => {
  const { error, value } = schema.validate(req[source], {
    abortEarly: false,
    allowUnknown: false,
    stripUnknown: true,
  });

  if (error) {
    const errors = error.details.map((detail) => ({
      path: detail.path.join('.'),
      message: detail.message,
      type: detail.type,
    }));

    const code = classifyError?.(error.details);
    return next(new BadRequestError('Validation failed', { errors, ...(code ? { code } : {}) }));
  }

  storeValidatedRequestData(req, source, value);
  return next();
};
