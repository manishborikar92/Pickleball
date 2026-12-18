import { z } from "zod";
import { phoneSchema } from "./phone.js";
import { adminEmailSchema } from "./admin-auth.js";

export const idSchema = z.uuid();
export const accountRole = z.enum(["super_admin", "manager", "staff"]);
export const accountStatus = z.enum(["active", "locked", "suspended", "invited", "invitation_expired", "invitation_revoked", "withdrawn"]);
export const accountEditSchema = z.object({ name: z.string().trim().min(2).max(255).optional(), email: adminEmailSchema.optional(), role: accountRole.optional() }).refine((value) => Object.keys(value).length > 0, "Change at least one field.");
export const creditSchema = z.object({ amount: z.coerce.number().min(0.01).max(99999999.99).refine((value) => Math.round(value * 100) / 100 === value, "Use at most two decimal places."), reason: z.string().trim().min(1).max(500), booking_id: idSchema.optional() });
export const phoneChallengeSchema = z.object({ phone: phoneSchema });
export const phoneUpdateSchema = phoneChallengeSchema.extend({ challenge_id: idSchema, otp: z.string().regex(/^\d{6}$/, "Enter the six-digit code.") });
export const pageSchema = z.coerce.number().int().min(1).max(100000);
