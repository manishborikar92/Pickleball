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

/**
 * Fetches normalized availability for a venue on a given date.
 * @param {{ venueId: string, date: string }} params
 * @returns {Promise<object[]>}
 */
export async function getAvailability({ venueId, date }) {
  return (await getAvailabilitySnapshot({ venueId, date })).courts;
}

export async function getAvailabilitySnapshot({ venueId, date }) {
  const { payload } = await apiRequest(
    `/api/v1/venues/${venueId}/availability?date=${date}`,
    { cache: "no-store" },
  );
  return {
    courts: normalizeAvailabilityResponse(payload.data),
    bookingWindow: payload.data.booking_window,
    date: payload.data.date || date,
  };
}
