import dotenv from 'dotenv';
import Joi from 'joi';

dotenv.config({ quiet: true });

const envSchema = Joi.object({
  NODE_ENV: Joi.string().valid('development', 'test', 'staging', 'production').default('development'),
  PORT: Joi.number().port().default(5000),
  HOST: Joi.string().default('0.0.0.0'),
  API_PREFIX: Joi.string().pattern(/^\/[a-z0-9/-]*$/i).default('/api/v1'),
  APP_NAME: Joi.string().default('Enterprise Express API'),
  LOG_LEVEL: Joi.string().valid('debug', 'info', 'warn', 'error').default('info'),
  TRUST_PROXY: Joi.alternatives().try(Joi.boolean(), Joi.number()).default(1),
  ALLOWED_ORIGINS: Joi.string().allow('').default('http://localhost:3000,http://localhost:5173,http://127.0.0.1:3000,http://127.0.0.1:5173'),
  CORS_CREDENTIALS: Joi.boolean().truthy('true').falsy('false').default(false),
  JSON_BODY_LIMIT: Joi.string().default('1mb'),
  URLENCODED_BODY_LIMIT: Joi.string().default('1mb'),
  RATE_LIMIT_WINDOW_MS: Joi.number().integer().positive().default(15 * 60 * 1000),
  RATE_LIMIT_MAX: Joi.number().integer().positive().default(500),
  JWT_ACCESS_SECRET: Joi.string().min(24).default('development-access-secret-change-before-production'),
  JWT_ACCESS_TTL_SECONDS: Joi.number().integer().positive().default(15 * 60),
  REFRESH_TOKEN_TTL_SECONDS: Joi.number().integer().positive().default(30 * 24 * 60 * 60),
  JWT_ISSUER: Joi.string().allow('').default('baseline-api'),
  JWT_AUDIENCE: Joi.string().allow('').default('baseline-web'),
  REFRESH_COOKIE_NAME: Joi.string().pattern(/^[A-Za-z0-9_-]+$/).default('pb_refresh_token'),
  REFRESH_COOKIE_DOMAIN: Joi.string().hostname().allow('').default(''),
  DATABASE_URL: Joi.string().uri({ scheme: ['postgresql', 'postgres'] }).allow('').default(''),
  DATABASE_ENABLED: Joi.boolean().truthy('true').falsy('false').default(false),
  OTP_MODE: Joi.string().valid('sandbox', 'test', 'production').default('sandbox'),
  OTP_TEST_CODE: Joi.string().pattern(/^\d{6}$/).default('123456'),
  OTP_TTL_SECONDS: Joi.number().integer().positive().default(5 * 60),
  OTP_MAX_ATTEMPTS: Joi.number().integer().positive().default(5),
  WHATSAPP_API_BASE_URL: Joi.string().uri().default('https://graph.facebook.com'),
  WHATSAPP_API_VERSION: Joi.string().pattern(/^v\d+\.\d+$/).default('v20.0'),
  WHATSAPP_ACCESS_TOKEN: Joi.string().allow('').default(''),
  WHATSAPP_PHONE_NUMBER_ID: Joi.string().allow('').default(''),
  WHATSAPP_OTP_TEMPLATE_NAME: Joi.string().allow('').default(''),
  WHATSAPP_OTP_TEMPLATE_LANGUAGE: Joi.string().allow('').default('en_US'),
  WHATSAPP_REMINDER_T24_TEMPLATE_NAME: Joi.string().allow('').default(''),
  WHATSAPP_REMINDER_T2H_TEMPLATE_NAME: Joi.string().allow('').default(''),
  WHATSAPP_REVIEW_TEMPLATE_NAME: Joi.string().allow('').default(''),
  WHATSAPP_WALLET_CREDIT_TEMPLATE_NAME: Joi.string().allow('').default(''),
  WHATSAPP_WALLET_CREDIT_TEMPLATE_LANGUAGE: Joi.string().allow('').default('en_US'),
  WHATSAPP_REMINDER_T24_TEMPLATE_LANGUAGE: Joi.string().allow('').default('en_US'),
  WHATSAPP_REMINDER_T2H_TEMPLATE_LANGUAGE: Joi.string().allow('').default('en_US'),
  WHATSAPP_REVIEW_TEMPLATE_LANGUAGE: Joi.string().allow('').default('en_US'),
  NOTIFICATIONS_TRANSPORT_MODE: Joi.string().valid('dry_run', 'live').default('dry_run'),
  NOTIFICATIONS_MAX_ATTEMPTS: Joi.number().integer().min(1).default(5),
  NOTIFICATIONS_DISPATCH_LIMIT: Joi.number().integer().min(1).default(100),
  SHUTDOWN_TIMEOUT_MS: Joi.number().integer().positive().default(10000),

  RAZORPAY_KEY_ID: Joi.string().pattern(/^rzp_(test|live)_[A-Za-z0-9]+$/).allow('').default(''),
  RAZORPAY_KEY_SECRET: Joi.string().trim().allow('').default(''),
  RAZORPAY_WEBHOOK_SECRET: Joi.string().trim().allow('').default(''),

  // Trusted browser origin for admin authentication emails.
  FRONTEND_BASE_URL: Joi.string().uri().default('http://localhost:3000'),
  ADMIN_AUTH_EMAIL_MODE: Joi.string().valid('disabled', 'resend').default('disabled'),
  RESEND_API_KEY: Joi.string().allow('').default(''),
  ADMIN_AUTH_EMAIL_FROM: Joi.string().email({ tlds: { allow: false } }).allow('').default(''),
  ADMIN_AUTH_OUTBOX_KEY: Joi.string().hex().length(64).allow('').default(''),
  BOOKING_TAX_RATE: Joi.number().min(0).default(0.00),

  // Background scheduler — in-process periodic job runner.
  SCHEDULER_INTERVAL_MS: Joi.number().integer().min(30000).default(5 * 60 * 1000),
  DISABLE_INTERNAL_SCHEDULER: Joi.boolean().truthy('true').falsy('false').default(false),
}).unknown(true);

const parseCsv = (value) => String(value || '')
  .split(',')
  .map((item) => item.trim())
  .filter(Boolean);

const deepMerge = (base, overrides = {}) => {
  const output = { ...base };

  for (const [key, value] of Object.entries(overrides || {})) {
    if (
      value
      && typeof value === 'object'
      && !Array.isArray(value)
      && base[key]
      && typeof base[key] === 'object'
      && !Array.isArray(base[key])
    ) {
      output[key] = deepMerge(base[key], value);
    } else if (value !== undefined) {
      output[key] = value;
    }
  }

  return output;
};

export const buildConfig = (overrides = {}) => {
  const { value, error } = envSchema.validate(process.env, {
    abortEarly: false,
    convert: true,
  });

  if (error) {
    const message = error.details.map((detail) => detail.path[0]?.startsWith('RAZORPAY_')
      ? `${detail.path[0]} is invalid` : detail.message).join('; ');
    throw new Error(`Invalid environment configuration: ${message}`);
  }

  if (value.NODE_ENV === 'production' || value.NODE_ENV === 'staging') {
    if (value.JWT_ACCESS_SECRET === 'development-access-secret-change-before-production') {
      throw new Error('JWT_ACCESS_SECRET must be set in production/staging');
    }

    if (value.DATABASE_ENABLED && !value.DATABASE_URL) {
      throw new Error('DATABASE_URL must be set when DATABASE_ENABLED=true in production/staging');
    }

    if (value.NODE_ENV === 'production' && !value.CORS_CREDENTIALS) {
      throw new Error('CORS_CREDENTIALS must be true when using cookie-based auth in production');
    }



    if (value.OTP_MODE === 'production' && (!value.WHATSAPP_ACCESS_TOKEN || !value.WHATSAPP_PHONE_NUMBER_ID)) {
      throw new Error('WhatsApp credentials must be set when OTP_MODE=production');
    }

    if (value.OTP_MODE === 'production' && (!value.WHATSAPP_OTP_TEMPLATE_NAME || !value.WHATSAPP_OTP_TEMPLATE_LANGUAGE)) {
      throw new Error('WhatsApp OTP template settings must be set when OTP_MODE=production');
    }

    // Scheduled notifications are dry-run by default; live delivery requires the
    // WhatsApp credentials AND the three approved notification templates.
    if (value.NOTIFICATIONS_TRANSPORT_MODE === 'live') {
      if (!value.WHATSAPP_ACCESS_TOKEN || !value.WHATSAPP_PHONE_NUMBER_ID) {
        throw new Error('WhatsApp credentials must be set when NOTIFICATIONS_TRANSPORT_MODE=live');
      }
      const notificationTemplates = ['WHATSAPP_REMINDER_T24_TEMPLATE_NAME', 'WHATSAPP_REMINDER_T2H_TEMPLATE_NAME', 'WHATSAPP_REVIEW_TEMPLATE_NAME', 'WHATSAPP_WALLET_CREDIT_TEMPLATE_NAME'];
      const missingTemplates = notificationTemplates.filter((key) => !value[key]);
      if (missingTemplates.length > 0) {
        throw new Error(`WhatsApp notification templates must be set when NOTIFICATIONS_TRANSPORT_MODE=live: ${missingTemplates.join(', ')}`);
      }
    }

    if (parseCsv(value.ALLOWED_ORIGINS).length === 0) {
      throw new Error('ALLOWED_ORIGINS must contain at least one origin in production');
    }

  }

  if (value.NODE_ENV !== 'test') {
    const required = ['RAZORPAY_KEY_ID', 'RAZORPAY_KEY_SECRET', 'RAZORPAY_WEBHOOK_SECRET'];
    const missing = required.filter((key) => !value[key]);
    if (missing.length) throw new Error(`Missing Razorpay configuration: ${missing.join(', ')}`);
    if (value.RAZORPAY_KEY_SECRET === value.RAZORPAY_WEBHOOK_SECRET) {
      throw new Error('Razorpay API and webhook secrets must be distinct');
    }
    if (value.NODE_ENV !== 'production' && value.RAZORPAY_KEY_ID.startsWith('rzp_live_')) {
      throw new Error('Use Razorpay Test Mode outside production');
    }
  }

  let adminEmailOrigin;
  if (value.ADMIN_AUTH_EMAIL_MODE === 'resend') {
    const url = new URL(value.FRONTEND_BASE_URL);
    if (url.protocol !== 'https:' || url.href !== `${url.origin}/`
      || !parseCsv(value.ALLOWED_ORIGINS).includes(url.origin)) {
      throw new Error('Admin email requires FRONTEND_BASE_URL to be a trusted HTTPS origin');
    }
    if (!value.DATABASE_ENABLED || !value.RESEND_API_KEY || !value.ADMIN_AUTH_EMAIL_FROM
      || !value.ADMIN_AUTH_OUTBOX_KEY || value.NODE_ENV === 'test') {
      throw new Error('Resend mode requires database, sender, API key and outbox key configuration outside test');
    }
    adminEmailOrigin = url.origin;
  }

  const config = {
    env: value.NODE_ENV,
    isProduction: value.NODE_ENV === 'production',
    isTest: value.NODE_ENV === 'test',
    app: {
      name: value.APP_NAME,
      port: value.PORT,
      host: value.HOST,
      apiPrefix: value.API_PREFIX,
      trustProxy: value.TRUST_PROXY,
      shutdownTimeoutMs: value.SHUTDOWN_TIMEOUT_MS,
    },
    logger: {
      level: value.LOG_LEVEL,
    },
    security: {
      allowedOrigins: parseCsv(value.ALLOWED_ORIGINS),
      corsCredentials: value.CORS_CREDENTIALS,
      jsonBodyLimit: value.JSON_BODY_LIMIT,
      urlencodedBodyLimit: value.URLENCODED_BODY_LIMIT,
      rateLimitWindowMs: value.RATE_LIMIT_WINDOW_MS,
      rateLimitMax: value.RATE_LIMIT_MAX,
    },
    auth: {
      accessTokenSecret: value.JWT_ACCESS_SECRET,
      accessTokenTtlSeconds: value.JWT_ACCESS_TTL_SECONDS,
      refreshTokenTtlSeconds: value.REFRESH_TOKEN_TTL_SECONDS,
      issuer: value.JWT_ISSUER || undefined,
      audience: value.JWT_AUDIENCE || undefined,
      refreshCookieName: value.REFRESH_COOKIE_NAME,
      refreshCookieDomain: value.REFRESH_COOKIE_DOMAIN || undefined,
    },
    adminEmail: {
      mode: value.ADMIN_AUTH_EMAIL_MODE,
      origin: adminEmailOrigin,
      apiKey: value.RESEND_API_KEY,
      from: value.ADMIN_AUTH_EMAIL_FROM,
      outboxKey: value.ADMIN_AUTH_OUTBOX_KEY,
    },
    database: {
      enabled: value.DATABASE_ENABLED,
      url: value.DATABASE_URL || undefined,
      provider: 'postgresql',
    },
    otp: {
      mode: value.OTP_MODE,
      testCode: value.OTP_TEST_CODE,
      ttlSeconds: value.OTP_TTL_SECONDS,
      maxAttempts: value.OTP_MAX_ATTEMPTS,
    },
    whatsapp: {
      apiBaseUrl: value.WHATSAPP_API_BASE_URL,
      apiVersion: value.WHATSAPP_API_VERSION,
      accessToken: value.WHATSAPP_ACCESS_TOKEN || undefined,
      phoneNumberId: value.WHATSAPP_PHONE_NUMBER_ID || undefined,
      otpTemplateName: value.WHATSAPP_OTP_TEMPLATE_NAME || undefined,
      otpTemplateLanguage: value.WHATSAPP_OTP_TEMPLATE_LANGUAGE || undefined,
    },
    razorpay: {
      keyId: value.RAZORPAY_KEY_ID,
      keySecret: value.RAZORPAY_KEY_SECRET,
      webhookSecret: value.RAZORPAY_WEBHOOK_SECRET,
    },
    bookings: {
      taxRate: value.BOOKING_TAX_RATE,
    },
    scheduler: {
      intervalMs: value.SCHEDULER_INTERVAL_MS,
      disabled: value.DISABLE_INTERNAL_SCHEDULER,
    },
    notifications: {
      transportMode: value.NOTIFICATIONS_TRANSPORT_MODE,
      maxAttempts: value.NOTIFICATIONS_MAX_ATTEMPTS,
      dispatchLimit: value.NOTIFICATIONS_DISPATCH_LIMIT,
      reminderT24Template: { name: value.WHATSAPP_REMINDER_T24_TEMPLATE_NAME, language: value.WHATSAPP_REMINDER_T24_TEMPLATE_LANGUAGE },
      reminderT2hTemplate: { name: value.WHATSAPP_REMINDER_T2H_TEMPLATE_NAME, language: value.WHATSAPP_REMINDER_T2H_TEMPLATE_LANGUAGE },
      reviewTemplate: { name: value.WHATSAPP_REVIEW_TEMPLATE_NAME, language: value.WHATSAPP_REVIEW_TEMPLATE_LANGUAGE },
      walletCreditTemplate: { name: value.WHATSAPP_WALLET_CREDIT_TEMPLATE_NAME, language: value.WHATSAPP_WALLET_CREDIT_TEMPLATE_LANGUAGE },
    },
    frontendBaseUrl: value.FRONTEND_BASE_URL,
  };

  return deepMerge(config, overrides);
};

export default buildConfig();
