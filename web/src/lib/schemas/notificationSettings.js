/**
 * schemas/notificationSettings.js — Admin notification toggles (ADR-W003).
 *
 * Mirrors the backend contract (notifications.validators.js): one or both
 * toggles may be provided. The same schema powers instant client feedback and
 * the authoritative server-action validation (HI-2).
 */
import { z } from "zod";

export const notificationSettingsSchema = z
  .strictObject({
    reminders_enabled: z.boolean().optional(),
    review_requests_enabled: z.boolean().optional(),
  })
  .refine((value) => value.reminders_enabled !== undefined || value.review_requests_enabled !== undefined, {
    message: "Change at least one notification setting.",
  });
