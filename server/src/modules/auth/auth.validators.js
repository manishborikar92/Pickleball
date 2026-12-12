import Joi from 'joi';
import { ADMIN_ROLES } from '../../shared/auth-constants.js';

export const sendOtpSchema = Joi.object({
  phone: Joi.string().min(10).max(20).required(),
});

export const verifyOtpSchema = Joi.object({
  phone: Joi.string().min(10).max(20).required(),
  otp: Joi.string().pattern(/^\d{6}$/).required(),
});

export const adminLoginSchema = Joi.object({
  email: Joi.string().email().required(),
  password: Joi.string().min(8).required(),
});

const adminEmail = Joi.string().trim().lowercase().max(255).email().required();
export const adminInvitationSchema = Joi.object({
  email: adminEmail,
  name: Joi.string().trim().min(2).max(255).required(),
  venue_id: Joi.string().guid().required(),
  role: Joi.string().valid(...ADMIN_ROLES).required(),
  resend: Joi.boolean().default(false),
}).required();

export const adminForgotPasswordSchema = Joi.object({ email: adminEmail }).required();

const newPassword = Joi.string().min(8).max(72, 'utf8').required();
const passwordConfirmation = (field) => Joi.string().valid(Joi.ref(field)).required();

export const adminTokenPasswordSchema = Joi.object({
  token: Joi.any(),
  password: newPassword,
  password_confirm: passwordConfirmation('password'),
}).required();

export const adminChangePasswordSchema = Joi.object({
  current_password: Joi.string().min(8).required(),
  new_password: newPassword,
  new_password_confirm: passwordConfirmation('new_password'),
}).required();

export const classifyPasswordValidation = (details) => {
  if (details.some(({ path }) => ['password', 'new_password'].includes(path[0]))) return 'PASSWORD_TOO_WEAK';
  if (details.some(({ path }) => ['password_confirm', 'new_password_confirm'].includes(path[0]))) return 'PASSWORD_MISMATCH';
  return undefined;
};
