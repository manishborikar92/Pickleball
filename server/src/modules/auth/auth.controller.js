import { ApiResponse } from '../../utils/api-response.js';
import { asyncHandler } from '../../utils/api-error.js';
import {
  createExpiredRefreshCookieOptions,
  createRefreshCookieOptions,
  getRefreshCookieName,
} from './auth.utils.js';

const serializeOtpSend = (result) => ({
  phone: result.phone,
  expires_in_seconds: result.expiresInSeconds,
  resend_after_seconds: result.resendAfterSeconds,
  ...(result.sandboxOtp ? { sandbox_otp: result.sandboxOtp } : {}),
});

const setRefreshCookie = (res, config, rawRefreshToken) => {
  res.cookie(
    getRefreshCookieName(config),
    rawRefreshToken,
    createRefreshCookieOptions({
      apiPrefix: config.app.apiPrefix,
      domain: config.auth.refreshCookieDomain,
      isProduction: config.isProduction || config.env === 'staging',
      refreshTokenTtlSeconds: config.auth.refreshTokenTtlSeconds,
    }),
  );
};

const clearRefreshCookie = (res, config) => {
  res.cookie(
    getRefreshCookieName(config),
    '',
    createExpiredRefreshCookieOptions({
      apiPrefix: config.app.apiPrefix,
      domain: config.auth.refreshCookieDomain,
      isProduction: config.isProduction || config.env === 'staging',
    }),
  );
};

const authPayload = (result) => ({
  access_token: result.access_token,
  expires_in: result.expires_in,
  user: result.user,
  ...(result.next_step ? { next_step: result.next_step } : {}),
});

export const createAuthController = ({ authService, adminLifecycle }) => ({
  sendOtp: asyncHandler(async (req, res) => {
    const result = await authService.sendCustomerOtp({
      phone: req.validated.body.phone,
      ipAddress: req.ip,
    });

    res.json(ApiResponse.success(serializeOtpSend(result), 'OTP sent'));
  }),

  verifyOtp: asyncHandler(async (req, res) => {
    const config = req.app.get('config');
    const result = await authService.verifyCustomerOtp({
      phone: req.validated.body.phone,
      otp: req.validated.body.otp,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || null,
    });

    setRefreshCookie(res, config, result.refreshToken.raw);
    res.json(ApiResponse.success(authPayload(result), 'OTP verified'));
  }),

  loginAdmin: asyncHandler(async (req, res) => {
    const config = req.app.get('config');
    const result = await authService.loginAdmin({
      email: req.validated.body.email,
      password: req.validated.body.password,
      ipAddress: req.ip,
      userAgent: req.get('user-agent') || null,
    });

    setRefreshCookie(res, config, result.refreshToken.raw);
    res.json(ApiResponse.success(authPayload(result), 'Admin login successful'));
  }),

  inviteAdmin: asyncHandler(async (req, res) => {
    const { email, name, venue_id: venueId, role, resend } = req.validated.body;
    const result = await adminLifecycle.invite({
      principal: req.auth, email, name, venueId, role, resend, requestId: req.id,
    });
    const status = result.created ? 201 : result.queued ? 202 : 200;
    res.status(status).json(ApiResponse.success({
      user_id: result.userId, status: 'invited', delivery: result.delivery, expires_at: result.expiresAt,
    }, result.queued ? 'Invitation queued' : 'Invitation already exists'));
  }),

  activateAdmin: asyncHandler(async (req, res) => {
    const { token, password } = req.validated.body;
    const result = await adminLifecycle.activate({ token, password, requestId: req.id });
    res.json(ApiResponse.success(result, 'Admin account activated'));
  }),

  forgotAdminPassword: asyncHandler(async (req, res) => {
    await adminLifecycle.forgotPassword({ email: req.validated.body.email });
    res.json(ApiResponse.success({}, 'If that email belongs to an eligible admin account, a reset link will be sent.'));
  }),

  resetAdminPassword: asyncHandler(async (req, res) => {
    const { token, password } = req.validated.body;
    const result = await adminLifecycle.resetPassword({ token, password, requestId: req.id });
    res.json(ApiResponse.success(result, 'Password reset'));
  }),

  changeAdminPassword: asyncHandler(async (req, res) => {
    const { current_password: currentPassword, new_password: password } = req.validated.body;
    const result = await adminLifecycle.changePassword({
      principal: req.auth, currentPassword, password, requestId: req.id,
      ipAddress: req.ip, userAgent: req.get('user-agent') || null,
    });
    setRefreshCookie(res, req.app.get('config'), result.refreshToken.raw);
    res.json(ApiResponse.success(authPayload(result), 'Password changed'));
  }),

  refresh: asyncHandler(async (req, res) => {
    const config = req.app.get('config');
    const result = await authService.refreshSession({
      refreshToken: req.cookies?.[getRefreshCookieName(config)],
    });

    if (!result.skipCookieUpdate) {
      setRefreshCookie(res, config, result.refreshToken.raw);
    }
    res.json(ApiResponse.success(authPayload(result), 'Session refreshed'));
  }),

  logout: asyncHandler(async (req, res) => {
    const config = req.app.get('config');
    await authService.logoutCurrent({
      refreshToken: req.cookies?.[getRefreshCookieName(config)],
    });

    clearRefreshCookie(res, config);
    res.json(ApiResponse.success({ logged_out: true }, 'Logged out'));
  }),

  logoutAll: asyncHandler(async (req, res) => {
    const config = req.app.get('config');
    await authService.logoutAll({ userId: req.auth.subject });
    clearRefreshCookie(res, config);
    res.json(ApiResponse.success({ logged_out_all: true }, 'All sessions logged out'));
  }),
});
