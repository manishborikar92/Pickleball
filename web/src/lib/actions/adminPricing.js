"use server";

import { adminVenueRequest, getAdminPricingList } from "@/lib/dal/adminOperations";
import { venueIdSchema } from "@/lib/schemas/admin-operations";
import { adminCouponCreateSchema, adminCouponPatchSchema, adminRuleCreateSchema, adminRulePatchSchema } from "@/lib/schemas/admin-pricing";
import { fail, ok } from "./result";

const validPage = (page) => Number.isInteger(page) && page >= 1 && page <= 999999;

async function save(venueId, id, input, page, path, schema) {
  if (!venueIdSchema.safeParse(venueId).success || !validPage(page) || (id !== null && !venueIdSchema.safeParse(id).success)) {
    return fail(null, { message: "Invalid pricing reference.", status: 400 });
  }
  const parsed = (id ? schema.refine(value => Boolean(value.expected_updated_at)) : schema).safeParse(input);
  if (!parsed.success) return fail(null, { status: 400, message: "Check the highlighted fields.",
    fieldErrors: collectErrors(parsed.error.issues),
  });
  try {
    await adminVenueRequest(venueId, "edit_pricing", id ? `${path}/${id}` : path, {
      method: id ? "PATCH" : "POST", body: parsed.data,
    });
    return ok(await getAdminPricingList(venueId, path, page));
  } catch (error) {
    const fieldErrors = collectErrors(error.status === 400 ? error.details?.errors : []);
    if (error.code === "DUPLICATE_COUPON") fieldErrors.code = [error.message];
    return fail(error, {
      ...(Object.keys(fieldErrors).length ? { fieldErrors } : {}),
      ...(!error.status || error.status >= 500 ? { message: "Could not save pricing. Please retry." } : {}),
    });
  }
}

function collectErrors(issues = []) {
  const fields = {};
  for (const issue of issues) {
    const path = Array.isArray(issue.path) ? issue.path.join(".") : issue.path;
    if (path) (fields[path] ||= []).push(issue.message);
  }
  return fields;
}

export async function saveCoupon(venueId, id, input, page) {
  return save(venueId, id, input, page, "/coupons", id ? adminCouponPatchSchema : adminCouponCreateSchema);
}

export async function savePricingRule(venueId, id, input, page) {
  return save(venueId, id, input, page, "/pricing-rules", id ? adminRulePatchSchema : adminRuleCreateSchema);
}

export async function reloadPricingList(venueId, kind, page) {
  if (!venueIdSchema.safeParse(venueId).success || !validPage(page) || !["coupons", "rules"].includes(kind)) {
    return { error: "Invalid pricing reference." };
  }
  return getAdminPricingList(venueId, kind === "coupons" ? "/coupons" : "/pricing-rules", page);
}
