export const BOOKING_FILTER_STATUSES = ["confirmed", "walk_in", "completed", "cancelled"];
export const BOOKING_HISTORY_STATUSES = [...BOOKING_FILTER_STATUSES, "pending_payment", "expired"];
export const BOOKING_PAGE_SIZES = [5, 10, 20, 50];
export const DEFAULT_BOOKING_PAGE_SIZE = 5;

function positiveInteger(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  if (typeof value !== "string" || !/^[1-9]\d*$/.test(value)) return fallback;
  const number = Number(value);
  return Number.isSafeInteger(number) && number <= max ? number : fallback;
}

export function parseMyBookingsQuery(params = {}) {
  const query = {
    page: positiveInteger(params.page, 1),
    limit: positiveInteger(params.limit, DEFAULT_BOOKING_PAGE_SIZE, 100),
    status: BOOKING_FILTER_STATUSES.includes(params.status) ? params.status : "",
  };
  const invalid = ["page", "limit", "status"].some((key) =>
    params[key] !== undefined && params[key] !== String(query[key])
  );
  return { query, invalid };
}

export function bookingApiQuery({ page, limit, status }) {
  return new URLSearchParams({ page: String(page), limit: String(limit), ...(status && { status }) });
}

export function myBookingsHref({ page, limit, status }) {
  const params = new URLSearchParams();
  if (page !== 1) params.set("page", String(page));
  if (limit !== DEFAULT_BOOKING_PAGE_SIZE) params.set("limit", String(limit));
  if (status) params.set("status", status);
  const query = params.toString();
  return `/dashboard/bookings${query ? `?${query}` : ""}`;
}

export function lastBookingPage({ total, limit }) {
  return Math.max(1, Math.ceil(total / limit));
}
