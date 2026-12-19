/**
 * dal/venues.js — Venue reads.
 *
 * Public venue metadata can use `getVenue`, a cached read with `"use cache"`
 * + `cacheTag('venue:'+slug)` + `cacheLife('hours')` (ADR-W004). Operational
 * screens use `getLiveVenue`; successful court edits invalidate the venue tag.
 * `react.cache()` additionally dedupes repeated reads of the same kind within a single render (HI-6).
 */

import "server-only";
import { cache } from "react";
import { cacheLife, cacheTag } from "next/cache";

import { apiRequest } from "@/lib/dal/httpClient";
import { normalizeVenueResponse } from "@/lib/normalizers";

/** Cache tag for a venue by slug — used by reads and `revalidateTag`. */
export function venueTag(slug) {
  return `venue:${slug}`;
}

async function readVenue(slug, cacheMode) {
  if (!slug) throw new Error("Venue slug is required");
  const { payload } = await apiRequest(`/api/v1/venues/slug/${slug}`, { cache: cacheMode });
  return normalizeVenueResponse(payload.data);
}

export const getLiveVenue = cache((slug) => readVenue(slug, "no-store"));

/**
 * Fetches and normalizes a venue by slug. Cached (public, slow-changing).
 * @param {string} slug
 * @returns {Promise<object>}
 */
export const getVenue = cache(async function getVenue(slug) {
  "use cache";
  cacheLife("hours");
  cacheTag(venueTag(slug));

  return readVenue(slug, "force-cache");
});
