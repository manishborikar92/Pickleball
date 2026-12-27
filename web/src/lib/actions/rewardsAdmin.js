"use server";

/**
 * lib/actions/rewardsAdmin.js — Admin reward mutations (route-independent,
 * ADR-W009).
 *
 * Every action gates on a real session + frontend permission (CR-3) before
 * calling the backend, which independently re-authorizes per route
 * (`edit_pricing` for mechanisms, `manage_bookings` for instances) — a stale
 * client role can never over-write. Mechanism input is validated
 * authoritatively with the shared `rewardMechanismSchema` (HI-2). All reads
 * these actions affect are uncached DAL reads. A successful mutation
 * revalidates the Rewards page.
 */

import { getRewardInstancesForModeration } from "@/lib/dal/rewardsAdmin";
import { z } from "zod";
import { revalidatePath } from "next/cache";
import { adminVenueRequest } from "@/lib/dal/adminOperations";
import { venueIdSchema } from "@/lib/schemas/admin-operations";
import { normalizeRewardMechanism } from "@/lib/normalizers";
import { rewardMechanismSchema, redemptionNoteSchema } from "@/lib/schemas";
import { ok, fail } from "@/lib/actions/result";

/** Builds the backend mechanism payload from validated form input. */
function toMechanismBody(parsed) {
  return {
    name: parsed.name,
    instance_expiry_days: parsed.instance_expiry_days,
    is_active: parsed.is_active,
    config: {
      ...(parsed.card_theme !== undefined && { card_theme: parsed.card_theme }),
      ...(parsed.segment_count !== undefined && { segment_count: parsed.segment_count }),
      prizes: parsed.prizes.map((prize) => ({
        id: prize.id,
        label: prize.label,
        type: prize.type,
        probability: prize.probability,
        ...(prize.type === "voucher" && prize.terms ? { terms: prize.terms } : {}),
        ...(prize.type === "voucher" && prize.validity_days !== undefined
          ? { validity_days: prize.validity_days }
          : {}),
      })),
    },
  };
}

async function mutate(venueId, permission, path, method, body) {
  if (!venueIdSchema.safeParse(venueId).success) return fail(null, { message: "Invalid venue reference." });
  try {
    const payload = await adminVenueRequest(venueId, permission, path, { method, body });
    revalidatePath("/admin/rewards");
    return ok(payload.data);
  } catch (error) {
    return fail(error, error.status >= 400 && error.status < 500 ? {} : { message: "Could not confirm the result. Refresh before retrying." });
  }
}

export async function saveRewardMechanism(venueId, mechanismId, input, revision) {
  if (mechanismId && !venueIdSchema.safeParse(mechanismId).success) return fail(null, { message: "Invalid configuration." });
  const parsed = rewardMechanismSchema.safeParse(input);
  if (!parsed.success) return fail(null, { message: parsed.error.issues[0].message });
  const body = {
    ...toMechanismBody(parsed.data),
    ...(mechanismId
      ? { expected_updated_at: revision, valid_from: input.valid_from, valid_until: input.valid_until }
      : { type: parsed.data.type, trigger_event: "booking_confirmed",
        ...(input.valid_from && { valid_from: input.valid_from }),
        ...(input.valid_until && { valid_until: input.valid_until }) }),
  };
  const result = await mutate(venueId, "edit_pricing", "/reward-mechanisms" + (mechanismId ? "/" + mechanismId : ""),
    mechanismId ? "PATCH" : "POST", body);
  return result.ok ? ok(normalizeRewardMechanism(result.data)) : result;
}

export async function setRewardMechanismActiveAction(venueId, id, isActive, revision) {
  if (!venueIdSchema.safeParse(id).success || typeof isActive !== "boolean") return fail(null, { message: "Invalid configuration." });
  const result = await mutate(venueId, "edit_pricing", "/reward-mechanisms/" + id, "PATCH", {
    is_active: isActive, expected_updated_at: revision,
  });
  return result.ok ? ok(normalizeRewardMechanism(result.data)) : result;
}

export async function redeemVoucherAction(venueId, id, note = "") {
  if (!venueIdSchema.safeParse(id).success) return fail(null, { message: "Invalid reward." });
  const parsed = redemptionNoteSchema.safeParse(note);
  if (!parsed.success) return fail(null, { message: "Check the redemption note." });
  return mutate(venueId, "manage_bookings", "/reward-instances/" + id + "/redemption", "POST", { note: parsed.data });
}

export async function expireRewardInstanceAction(venueId, id) {
  if (!venueIdSchema.safeParse(id).success) return fail(null, { message: "Invalid reward." });
  return mutate(venueId, "manage_bookings", "/reward-instances/" + id + "/expiration", "POST");
}

export async function lookupVoucherAction(venueId, voucherCode) {
  const code = String(voucherCode || "").trim().toUpperCase();
  if (!code || code.length > 20 || !venueIdSchema.safeParse(venueId).success) return fail(null, { message: "Enter a valid voucher code." });
  try {
    const result = await getRewardInstancesForModeration(venueId, { voucherCode: code, limit: 5 });
    return ok(result.instances);
  } catch (error) {
    return fail(error, { message: "Could not look up that voucher. Please retry." });
  }
}

const issuedQuery = z.object({
  search: z.string().trim().max(80),
  status: z.enum(["", "pending", "revealed", "expired", "redeemed"]),
  page: z.number().int().min(1).max(10000000),
  limit: z.number().int().min(1).max(100),
  sort: z.enum(["expiresAt", "userName"]),
  direction: z.enum(["asc", "desc"]),
});

export async function readIssuedRewards(venueId, input) {
  return getRewardInstancesForModeration(venueId, issuedQuery.parse(input));
}
