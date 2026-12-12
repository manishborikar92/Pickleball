import { z } from "zod";

export const adminEmailSchema = z.string().trim().toLowerCase().max(255).email("Enter a valid email address.");
export const adminTokenSchema = z.string().regex(/^[A-Za-z0-9_-]{43}$/);

const passwordPair = {
  password: z.string().min(8, "Use at least 8 characters.").refine(
    (value) => new TextEncoder().encode(value).byteLength <= 72,
    "Use a password of 72 bytes or fewer.",
  ),
  confirmation: z.string(),
};
const matchesPassword = ({ password, confirmation }) => password === confirmation;
const passwordMismatch = { message: "The passwords do not match.", path: ["confirmation"] };

export const adminNewPasswordSchema = z.object(passwordPair).refine(matchesPassword, passwordMismatch);
export const adminChangePasswordSchema = z.object({
  currentPassword: z.string().min(8, "Enter your current password."),
  ...passwordPair,
}).refine(matchesPassword, passwordMismatch);

export const adminInvitationSchema = z.object({
  email: adminEmailSchema,
  name: z.string().trim().min(2, "Enter the administrator’s name.").max(255),
  venue_id: z.uuid("Choose a venue."),
  role: z.enum(["super_admin", "manager", "staff"]),
  resend: z.boolean(),
});
