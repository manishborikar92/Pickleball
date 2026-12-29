"use server";

import { adminVenueRequest, getAdminPricingList, getBaseRates } from "@/lib/dal/adminOperations";
import { venueIdSchema } from "@/lib/schemas/admin-operations";
import { adminCouponCreateSchema, adminCouponPatchSchema, adminRuleCreateSchema, adminRulePatchSchema, baseRateSchema, pricingPreviewSchema, ruleDeletionSchema } from "@/lib/schemas/admin-pricing";
import { fail, ok } from "./result";

const validPage = (page) => Number.isInteger(page) && page >= 1 && page <= 999999;

async function save(venueId, id, input, page, path, schema) {
  if (!venueIdSchema.safeParse(venueId).success || !validPage(page) || (id !== null && !venueIdSchema.safeParse(id).success)) {
    return fail(null, { message: "Invalid pricing reference.", status: 400 });
  }
  const parsed = schema.safeParse(input);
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

export async function saveBaseRate(venueId, courtId, input) {
  if (!venueIdSchema.safeParse(venueId).success || !venueIdSchema.safeParse(courtId).success) {
    return fail(null, { status: 400, message: "Invalid court reference." });
  }
  const parsed = baseRateSchema.safeParse(input);
  if (!parsed.success) return fail(null, { status: 400, message: "Enter a valid rate and revision.", fieldErrors: collectErrors(parsed.error.issues) });
  try {
    const { data } = await adminVenueRequest(venueId, "edit_pricing", `/base-rates/${courtId}`, {
      method: "PUT", body: parsed.data,
    });
    return ok(data);
  } catch (error) {
    return fail(error, {
      ...(error.status === 400 && { fieldErrors: collectErrors(error.details?.errors) }),
      ...(!error.status || error.status >= 500 ? { message: "Could not save the rate. Please retry." } : {}),
    });
  }
}

export async function previewPrice(venueId, input) {
  const parsed = pricingPreviewSchema.safeParse(input);
  if (!venueIdSchema.safeParse(venueId).success || !parsed.success) {
    return fail(null, { status: 400, message: "Choose a court, a valid date and a start time." });
  }
  try {
    const query = new URLSearchParams(parsed.data);
    const { data } = await adminVenueRequest(venueId, "edit_pricing", `/pricing-preview?${query}`);
    return ok(data);
  } catch (error) {
    return fail(error, !error.status || error.status >= 500 ? { message: "Could not preview this price. Please retry." } : {});
  }
}

export async function reloadBaseRates(venueId) {
  if (!venueIdSchema.safeParse(venueId).success) return { error: "Invalid venue reference." };
  return getBaseRates(venueId);
}

export async function saveCoupon(venueId, id, input, page) {
  return save(venueId, id, input, page, "/coupons", id ? adminCouponPatchSchema : adminCouponCreateSchema);
}

export async function savePricingRule(venueId, id, input, page) {
  return save(venueId, id, input, page, "/pricing-rules", id ? adminRulePatchSchema : adminRuleCreateSchema);
}

export async function deletePricingRule(venueId, id, expected_updated_at) {
  if (!venueIdSchema.safeParse(venueId).success || !venueIdSchema.safeParse(id).success ||
      !ruleDeletionSchema.safeParse({ expected_updated_at }).success) {
    return fail(null, { status: 400, message: "Reload the adjustment before deleting it." });
  }
  try {
    const query = new URLSearchParams({ expected_updated_at });
    await adminVenueRequest(venueId, "edit_pricing", `/pricing-rules/${id}?${query}`, { method: "DELETE" });
    return ok(null);
  } catch (error) {
    return fail(error, !error.status || error.status >= 500
      ? { message: "Could not confirm deletion. Review the latest list before trying again." } : {});
  }
}

export async function reloadPricingList(venueId, kind, page) {
  if (!venueIdSchema.safeParse(venueId).success || !validPage(page) || !["coupons", "rules"].includes(kind)) {
    return { error: "Invalid pricing reference." };
  }
  return getAdminPricingList(venueId, kind === "coupons" ? "/coupons" : "/pricing-rules", page);
}
