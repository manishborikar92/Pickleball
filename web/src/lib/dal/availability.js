/**
 * dal/availability.js — Court availability reads.
 *
 * Availability is time-sensitive and changes as slots are held/booked, so it is
 * deliberately UNCACHED (ADR-W004). The booking page combines it with live
 * venue court metadata to render the current grid.
 */

import "server-only";

import { apiRequest } from "@/lib/dal/httpClient";
import { normalizeAvailabilityResponse } from "@/lib/normalizers";

export async function getAvailabilitySnapshot({ venueId, date }) {
  const { payload } = await apiRequest(
    `/api/v1/venues/${venueId}/availability?date=${date}`,
    { cache: "no-store" },
  );
  return normalizeAvailabilityResponse(payload.data);
}
