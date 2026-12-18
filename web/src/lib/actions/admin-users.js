"use server";

import { z } from "zod";
import { adminVenueRequest } from "@/lib/dal/adminOperations";
import { fail, ok } from "@/lib/actions/result";
import { phoneSchema } from "@/lib/schemas/phone";
import { accountEditSchema, accountRole, accountStatus, creditSchema, idSchema, pageSchema, phoneChallengeSchema, phoneUpdateSchema } from "@/lib/schemas/admin-users";

const invalid = (error) => fail(null, { code: "validation_error", message: error?.issues?.[0]?.message || "Check the supplied fields." });

async function request(venueId, permission, path, options) {
  if (!idSchema.safeParse(venueId).success) return invalid();
  try {
    return ok(await adminVenueRequest(venueId, permission, path, options));
  } catch (error) {
    return fail(error, !error.status || error.status >= 500 ? { message: "The request could not be completed. Please retry." } : {});
  }
}

export async function listAdminAccounts(venueId, filters) {
  const result = z.object({ page: pageSchema, role: accountRole.optional(), status: accountStatus.optional() }).safeParse(filters);
  if (!result.success) return invalid(result.error);
  return request(venueId, "manage_courts", `/accounts?${new URLSearchParams(result.data)}`);
}

export async function manageAdminAccount(venueId, id, operation, input) {
  if (!idSchema.safeParse(id).success) return invalid();
  const paths = { update: ["PATCH", ""], suspend: ["POST", "/suspend"], activate: ["POST", "/activate"], unlock: ["POST", "/unlock"], "force-password-reset": ["POST", "/force-password-reset"], "revoke-invitation": ["DELETE", "/invitation/link"], "withdraw-invitation": ["DELETE", "/invitation"] };
  if (!Object.hasOwn(paths, operation)) return invalid();
  const [method, suffix] = paths[operation];
  const schema = operation === "update" ? accountEditSchema : operation === "suspend" ? z.object({ reason: z.string().trim().min(1).max(500) }) : null;
  const parsed = schema?.safeParse(input);
  if (parsed && !parsed.success) return invalid(parsed.error);
  return request(venueId, "manage_courts", `/accounts/${id}${suffix}`, { method, body: parsed?.data });
}

export async function searchCustomers(venueId, phone) {
  const parsed = phoneSchema.safeParse(phone);
  if (!parsed.success) return invalid(parsed.error);
  return request(venueId, "manage_bookings", `/users?${new URLSearchParams({ phone: parsed.data })}`);
}

export async function getCustomerHistory(venueId, id, kind, page) {
  if (!idSchema.safeParse(id).success || !pageSchema.safeParse(page).success || !["bookings", "wallet", "rewards"].includes(kind)) return invalid();
  return request(venueId, kind === "wallet" ? "issue_credits" : "manage_bookings", `/users/${id}/${kind}?page=${page}`);
}

export async function issueCustomerCredit(venueId, id, key, input) {
  if (!idSchema.safeParse(id).success || !idSchema.safeParse(key).success) return invalid();
  const parsed = creditSchema.safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return request(venueId, "issue_credits", `/users/${id}/credits`, { method: "POST", body: parsed.data, idempotencyKey: key });
}

export async function updateCustomerPhone(venueId, id, input, confirm = false) {
  if (!idSchema.safeParse(id).success) return invalid();
  const parsed = (confirm ? phoneUpdateSchema : phoneChallengeSchema).safeParse(input);
  if (!parsed.success) return invalid(parsed.error);
  return request(venueId, "manage_courts", `/users/${id}/${confirm ? "phone" : "phone-verification"}`, { method: confirm ? "PATCH" : "POST", body: parsed.data });
}
