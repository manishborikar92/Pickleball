import { Router } from 'express';
import rateLimit from 'express-rate-limit';

import { validate } from '../../middleware/validate.middleware.js';
import { authenticate, requireAdminSession } from '../../middleware/authenticate.middleware.js';
import { createAuthController } from './auth.controller.js';
import {
  sendOtpSchema, adminLoginSchema, verifyOtpSchema, adminInvitationSchema, adminTokenPasswordSchema,
  adminForgotPasswordSchema, adminChangePasswordSchema, classifyPasswordValidation,
} from './auth.validators.js';
import { createOnboardingRouter } from '../users/users.routes.js';
import { ApiResponse } from '../../utils/api-response.js';

const authLimiter = rateLimit({
  windowMs: 60000, // 1 minute
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
});

export const createOtpLimiter = () => rateLimit({
  windowMs: 60000, // 1 minute
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: (req, res) => {
    const retryAfter = Math.max(1, Math.ceil((req.rateLimit.resetTime.getTime() - Date.now()) / 1000));
    res.status(429).json(ApiResponse.error('Too many OTP requests. Please try again later.', {
      code: 'OTP_RATE_LIMITED', retry_after_seconds: retryAfter,
    }));
  },
});

const adminLimiter = (max, windowMs = 15 * 60000) => rateLimit({
  windowMs, max, standardHeaders: true, legacyHeaders: false,
  handler: (_req, res) => res.status(429).json(ApiResponse.error('Too many requests', { code: 'RATE_LIMITED' })),
});

export const createAdminLoginLimiter = () => adminLimiter(10, 60000);

export const createAuthRouter = ({
  authService, adminLifecycle, userService,
  adminLoginLimiter = createAdminLoginLimiter(), otpLimiter = createOtpLimiter(),
} = {}) => {
  if (!authService) {
    throw new Error('authService is required');
  }

  const router = Router();
  const controller = createAuthController({ authService, adminLifecycle });

  router.post('/otp/send', otpLimiter, validate(sendOtpSchema), controller.sendOtp);
  router.post('/otp/verify', otpLimiter, validate(verifyOtpSchema), controller.verifyOtp);
  router.use('/admin', (_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });
  router.post('/admin/login', adminLoginLimiter, validate(adminLoginSchema), controller.loginAdmin);
  if (adminLifecycle) {
    const validateTokenPassword = validate(adminTokenPasswordSchema, 'body', classifyPasswordValidation);
    router.post('/admin/invitations', adminLimiter(30), authenticate(), requireAdminSession,
      validate(adminInvitationSchema), controller.inviteAdmin);
    router.post('/admin/activate', adminLimiter(20), validateTokenPassword, controller.activateAdmin);
    router.post('/admin/forgot-password', adminLimiter(10), validate(adminForgotPasswordSchema), controller.forgotAdminPassword);
    router.post('/admin/reset-password', adminLimiter(20), validateTokenPassword, controller.resetAdminPassword);
    router.post('/admin/change-password', adminLimiter(15), authenticate({ allowForcedPasswordChange: true }), requireAdminSession,
      validate(adminChangePasswordSchema, 'body', classifyPasswordValidation), controller.changeAdminPassword);
  }
  router.post('/refresh', authLimiter, controller.refresh);
  router.post('/logout', controller.logout);
  router.post('/logout-all', authenticate({ allowForcedPasswordChange: true }), controller.logoutAll);
  if (userService) {
    router.use(createOnboardingRouter({ userService }));
  }

  return router;
};
