import { VENUE } from "../config/venue.config.js";
import { isConsecutiveSlotRange, MAX_SESSION_COURTS, MAX_SESSION_SLOTS } from "./bookingEngine.js";
import { formatTime12Hour } from "./formatters.js";
import { BOOKING_HISTORY_STATUSES } from "./schemas/my-bookings.js";

function enrichVenueConfiguration(venue) {
  const isLaunchVenue = venue.slug === VENUE.slug;
  return {
    ...venue,
    brandName: isLaunchVenue ? VENUE.brandName : venue.name,
    googleMapsLink: isLaunchVenue ? VENUE.googleMapsLink : "",
    hours: isLaunchVenue ? VENUE.hours : "",
    location: isLaunchVenue ? VENUE.location : null,
  };
}

export function normalizeCourt(court) {
  return {
    id: court.id,
    name: court.name,
    environment: court.environment,
    surfaceType: court.surface_type ?? "",
    description: court.description || "",
    coverImageUrl: court.cover_image_url ?? "",
    status: court.status,
    displayOrder: court.display_order ?? 0,
    ...(court.updated_at && { updatedAt: court.updated_at }),
  };
}

export function normalizeVenueResponse(venue = {}) {
  const normalized = {
    id: venue.id,
    name: venue.name,
    slug: venue.slug,
    address: venue.address || "",
    city: venue.city || "",
    timezone: venue.timezone,
    currency: venue.currency,
    advanceBookingDays: venue.advance_booking_days,
    rolloverTime: venue.rollover_time,
    phone: venue.phone || "",
    secondaryPhone: venue.secondary_phone ?? "",
    email: venue.email || "",
    courts: (venue.courts || []).map(normalizeCourt),
  };

  return enrichVenueConfiguration(normalized);
}

export function normalizeAvailabilityResponse(payload) {
  return {
    date: payload.date,
    bookingWindow: payload.booking_window,
    venueClosed: payload.venue_closed,
    courts: payload.courts.map((court) => ({
      courtId: court.court_id,
      courtName: court.court_name,
      environment: court.environment,
      slotDurationMins: court.slot_duration_mins,
      schedule: {
        status: court.schedule.status,
        effectiveHours: court.schedule.effective_hours && {
          openTime: court.schedule.effective_hours.open_time,
          closeTime: court.schedule.effective_hours.close_time,
        },
        unavailableReason: court.schedule.unavailable_reason,
      },
      slots: court.slots.map((slot) => ({
        startTime: slot.start_time,
        endTime: slot.end_time,
        status: slot.status,
        // `??` not `||` so a genuinely free slot priced 0 isn't treated as missing (LO-1).
        price: Number(slot.unit_price ?? 0),
      })),
    })),
  };
}

export function normalizePricePreviewResponse(payload = {}) {
  const breakdown = payload.price_breakdown;
  if (!breakdown || !Array.isArray(breakdown.units) ||
      ![breakdown.subtotal, breakdown.coupon_discount, breakdown.tax, breakdown.total].every((value) => typeof value === "number" && Number.isFinite(value) && value >= 0)) {
    throw new Error("Invalid price preview data");
  }
  const grouped = new Map();

  for (const unit of breakdown.units) {
    if (typeof unit.court_id !== "string" || !unit.court_id || typeof unit.court_name !== "string" || !unit.court_name
      || !unit.slot_start_time || !unit.slot_end_time || typeof unit.unit_price !== "number" || !Number.isFinite(unit.unit_price) || unit.unit_price < 0) {
      throw new Error("Invalid price unit data");
    }
    const key = unit.court_id;
    const current = grouped.get(key) || {
      label: unit.court_name,
      amount: 0,
      slotCount: 0,
    };
    current.amount += unit.unit_price;
    current.slotCount += 1;
    grouped.set(key, current);
  }

  return {
    subtotal: breakdown.subtotal,
    discountAmount: breakdown.coupon_discount,
    ...(payload.coupon_check_pending !== undefined ? { couponCheckPending: payload.coupon_check_pending } : {}),
    taxAmount: breakdown.tax,
    totalAmount: breakdown.total,
    units: breakdown.units.map((unit) => ({
      courtId: unit.court_id,
      courtName: unit.court_name,
      slotStartTime: unit.slot_start_time,
      slotEndTime: unit.slot_end_time,
      unitPrice: unit.unit_price,
    })),
    breakdown: [...grouped.values()].map((item) => ({
      ...item,
      amount: Number(item.amount.toFixed(2)),
    })),
  };
}

export function normalizeBooking(booking = {}, { isDetail = false } = {}) {
  if (!booking) return null;

  if (!Array.isArray(booking.court_names) || !booking.session_start_time || !booking.session_end_time
    || booking.total_amount == null || !Number.isFinite(Number(booking.total_amount)) || Number(booking.total_amount) < 0) {
    throw new Error("Invalid booking data");
  }
  const courtNames = booking.court_names;
  const startTime = booking.session_start_time;
  const endTime = booking.session_end_time;
  const time = startTime && endTime ? `${formatTime12Hour(startTime)} - ${formatTime12Hour(endTime)}` : "";

  const base = {
    id: booking.id,
    userId: booking.user_id,
    status: booking.status,
    courtNames,
    venueName: booking.venue?.name || "Venue",
    venueSlug: booking.venue?.slug || "",
    slotDate: booking.slot_date,
    sessionStartTime: startTime,
    sessionEndTime: endTime,
    time,
    totalAmount: Number(booking.total_amount),
    hasReview: Boolean(booking.has_review),
    ...(booking.pending_reward_id && { pendingRewardId: booking.pending_reward_id }),
  };

  if (!isDetail) {
    return base;
  }

  return {
    ...base,
    sessionDurationMins: Number(booking.session_duration_mins ?? 0),
    courtCount: Number(booking.court_count ?? 0),
    slotUnitCount: Number(booking.slot_unit_count ?? 0),
    taxAmount: Number(booking.tax_amount ?? 0),
    discountAmount: Number(booking.discount_amount ?? 0),
    creditsApplied: Number(booking.credits_applied ?? 0),
    expiresAt: booking.expires_at,
    ...(booking.coupon_rejection_code ? { couponRejectionCode: booking.coupon_rejection_code } : {}),
    waiverAccepted: Boolean(booking.waiver_accepted),
    waiverAcceptedAt: booking.waiver_accepted_at,
    accessPin: booking.access_pin,
    venue: booking.venue ? normalizeVenueResponse(booking.venue) : null,
    slots: (booking.slots || []).map((slot) => ({
      id: slot.id,
      court: slot.court ? {
        id: slot.court.id,
        name: slot.court.name,
      } : null,
      slotDate: slot.slot_date,
      startTime: slot.slot_start_time,
      endTime: slot.slot_end_time,
      status: slot.status,
      unitPrice: Number(slot.unit_price ?? 0),
    })),
    payments: (booking.payments || []).map((payment) => ({
      id: payment.id,
      gateway: payment.gateway,
      lastAttemptFailed: Boolean(payment.last_attempt_failed),
      amountRefunded: Number(payment.amount_refunded || 0),
      refunds: payment.refunds || [],
      amount: Number(payment.amount || 0),
      status: payment.status,
      createdAt: payment.created_at,
    })),
  };
}

export function normalizeUserBookingsResponse(payload, { page, limit }) {
  const pagination = payload?.meta?.pagination;
  if (payload?.success !== true || !Array.isArray(payload.data) || !pagination ||
      ![pagination.page, pagination.limit, pagination.total].every(Number.isSafeInteger) ||
      pagination.page < 1 || pagination.limit < 1 || pagination.limit > 100 || pagination.total < 0 ||
      pagination.page !== page || pagination.limit !== limit) {
    throw new Error("Invalid booking pagination data");
  }
  const expectedRows = Math.min(limit, Math.max(0, pagination.total - (page - 1) * limit));
  if (payload.data.length !== expectedRows && (payload.data.length > 0 || page === 1)) {
    throw new Error("Invalid booking pagination data");
  }
  const bookings = payload.data.map((booking) => {
    if (!booking || typeof booking.id !== "string" || !booking.id ||
        !BOOKING_HISTORY_STATUSES.includes(booking.status) ||
        typeof booking.slot_date !== "string" || !booking.slot_date ||
        typeof booking.session_start_time !== "string" || typeof booking.session_end_time !== "string" ||
        !Array.isArray(booking.court_names) || !booking.court_names.every((name) => typeof name === "string") ||
        typeof booking.has_review !== "boolean" ||
        (booking.venue !== null && (typeof booking.venue?.name !== "string" || typeof booking.venue?.slug !== "string"))) {
      throw new Error("Invalid booking summary data");
    }
    return normalizeBooking(booking, { isDetail: false });
  });
  return {
    bookings,
    pagination: { page: pagination.page, limit: pagination.limit, total: pagination.total },
  };
}

export function normalizeBookingDetailResponse(booking = {}) {
  return normalizeBooking(booking, { isDetail: true });
}

/**
 * Normalizes a booking-hold response (`POST /bookings/hold`) into camelCase (ME-2).
 * @param {object} payload
 */
export function normalizeHoldResponse(payload = {}) {
  return {
    bookingId: payload.booking_id,
    status: payload.status,
    expiresAt: payload.expires_at,
    courtCount: Number(payload.court_count ?? 0),
    slotUnitCount: Number(payload.slot_unit_count ?? 0),
    sessionStartTime: payload.session_start_time,
    sessionEndTime: payload.session_end_time,
    sessionDurationMins: Number(payload.session_duration_mins ?? 0),
  };
}

export function normalizePaymentInitiationResponse(payload = {}) {
  const base = { bookingId: payload.booking_id, expiresAt: payload.expires_at };
  if (["wallet_only", "already_confirmed"].includes(payload.type)) return { ...base, kind: "confirmed" };
  if (payload.type === "order_pending") return { ...base, kind: "order_pending", paymentId: payload.payment_id };
  if (payload.type === "payment_pending") return { ...base, kind: "payment_pending" };
  if (payload.type === "razorpay" && payload.key_id && payload.razorpay_order_id && payload.payment_id
      && Number.isSafeInteger(payload.amount_minor) && payload.amount_minor >= 100 && payload.currency === "INR") {
    return {
      ...base, kind: "checkout", paymentId: payload.payment_id, keyId: payload.key_id,
      orderId: payload.razorpay_order_id, amountMinor: payload.amount_minor, currency: payload.currency,
    };
  }
  return { ...base, kind: "error" };
}

/**
 * Normalizes a review response (`POST /reviews`, `GET /reviews/me`) into
 * camelCase (ME-2). Returns null for an empty payload. Photo fields are
 * deferred along with the upload feature.
 * @param {object} review
 */
export function normalizeReviewResponse(review) {
  if (!review) return null;
  return {
    id: review.id,
    bookingId: review.booking_id,
    venueId: review.venue_id,
    rating: Number(review.rating ?? 0),
    comment: review.comment || "",
    createdAt: review.created_at || "",
  };
}

/**
 * Normalizes a reward instance (`GET /rewards/instances[/:id]`) into camelCase
 * (ME-2). The backend omits `outcome`/`voucher` while the instance is pending —
 * those stay undefined here so views can branch on their presence.
 * @param {object} instance
 */
export function normalizeRewardInstance(instance) {
  if (!instance) return null;
  return {
    id: instance.id,
    mechanismType: instance.mechanism_type,
    mechanismName: instance.mechanism_name || "",
    status: instance.status,
    bookingId: instance.booking_id,
    bookingSlotDate: instance.booking_slot_date || "",
    cardTheme: instance.card_theme || "",
    expiresAt: instance.expires_at || "",
    createdAt: instance.created_at || "",
    revealedAt: instance.revealed_at || "",
    outcome: instance.outcome
      ? {
          prizeId: instance.outcome.prize_id,
          label: instance.outcome.label,
          type: instance.outcome.type,
          terms: instance.outcome.terms || "",
        }
      : undefined,
    voucher: instance.voucher
      ? {
          code: instance.voucher.code,
          validUntil: instance.voucher.valid_until || "",
          redeemed: Boolean(instance.voucher.redeemed),
          redeemedAt: instance.voucher.redeemed_at || "",
        }
      : undefined,
  };
}

export function normalizeMyRewardsResponse(payload) {
  if (!Array.isArray(payload) || payload.some((instance) => !instance || typeof instance.id !== "string" || typeof instance.status !== "string")) {
    throw new Error("Invalid reward instances data");
  }
  return payload.map(normalizeRewardInstance);
}

/**
 * Normalizes a reward mechanism (`GET/POST/PATCH /admin/venues/:venueId/reward-mechanisms`) into
 * camelCase (ME-2). The prize pool keeps its backend snake_case field names
 * (`validity_days`) — it is a JSONB config passed back verbatim on save.
 * @param {object} mechanism
 */
export function normalizeRewardMechanism(mechanism) {
  if (!mechanism) return null;
  return {
    id: mechanism.id,
    venueId: mechanism.venue_id,
    name: mechanism.name,
    type: mechanism.type,
    triggerEvent: mechanism.trigger_event,
    config: mechanism.config || { prizes: [] },
    instanceExpiryDays: Number(mechanism.instance_expiry_days ?? 7),
    isActive: Boolean(mechanism.is_active),
    validFrom: mechanism.valid_from || "",
    validUntil: mechanism.valid_until || "",
    createdAt: mechanism.created_at || "",
    updatedAt: mechanism.updated_at || "",
  };
}

/**
 * Normalizes a moderation-view instance (`GET /admin/venues/:venueId/reward-instances`).
 * Staff surface: outcome/voucher are present regardless of status, plus the
 * owning user and any redemption note for lookup at the stall.
 * @param {object} instance
 */
export function normalizeModerationInstance(instance) {
  if (!instance) return null;
  return {
    ...normalizeRewardInstance(instance),
    redemptionNote: instance.redemption_note || "",
    user: instance.user
      ? { id: instance.user.id, name: instance.user.name || "", phone: instance.user.phone || "" }
      : null,
  };
}

/**
 * Normalizes the reveal response (`POST /rewards/instances/:id/reveal`). The
 * shape intentionally matches `normalizeRewardInstance` where fields overlap so
 * the reveal screen can settle on the same view a revisit renders (ADR-W004 —
 * identical success views server/client).
 * @param {object} payload
 */
export function normalizeRevealResponse(payload = {}) {
  return normalizeRewardInstance({
    id: payload.instance_id,
    mechanism_type: payload.mechanism_type,
    status: payload.status,
    revealed_at: payload.revealed_at,
    outcome: payload.outcome,
    voucher: payload.voucher,
  });
}

/**
 * Normalizes venue notification settings (`GET/PATCH /admin/venues/:venueId/notification-settings`)
 * into camelCase (ME-2). Both toggles default to false when absent.
 * @param {object} settings
 */
export function normalizeNotificationSettings(settings) {
  if (!settings) return null;
  return {
    id: settings.id ?? null,
    venueId: settings.venue_id,
    remindersEnabled: Boolean(settings.reminders_enabled),
    reviewRequestsEnabled: Boolean(settings.review_requests_enabled),
    updatedAt: settings.updated_at || null,
    ...(settings.transport_mode && { mode: settings.transport_mode }),
  };
}

/**
 * Normalizes a notification dispatch-log row (`GET /admin/venues/:venueId/notifications`) into
 * camelCase (ME-2). The embedded booking/user give the row human context.
 * @param {object} row
 */
export function normalizeNotificationLogRow(row) {
  if (!row) return null;
  return {
    id: row.id,
    bookingId: row.booking_id,
    walletTransactionId: row.wallet_transaction_id,
    type: row.type,
    status: row.status,
    scheduledFor: row.scheduled_for || null,
    attempts: Number(row.attempts ?? 0),
    sentAt: row.sent_at || null,
    provider: row.provider || null,
    lastError: row.last_error || null,
    createdAt: row.created_at || null,
    customerName: row.user?.name || "",
    customerPhone: row.user?.phone || "",
  };
}

export function buildBookingSelectionPayload({
  venueId,
  selectedDate,
  selectedCourtsData = [],
  couponCode = "",
}) {
  if (!venueId || !selectedDate || selectedCourtsData.length === 0) {
    return { ok: false, message: "Select at least one court and time slot." };
  }

  if (selectedCourtsData.some(({ slots }) => !isConsecutiveSlotRange(slots || []))) {
    return { ok: false, message: "Select a valid consecutive slot range." };
  }
  const slotRanges = selectedCourtsData.map(({ slots }) => (
    slots.map((slot) => [slot.startTime, slot.endTime])
  ));

  const reference = JSON.stringify(slotRanges[0]);
  const allMatch = slotRanges.every((range) => JSON.stringify(range) === reference);
  if (!allMatch) {
    return { ok: false, message: "Select the same time range for each selected court." };
  }
  if (new Set(selectedCourtsData.map(({ courtId }) => courtId)).size !== selectedCourtsData.length) {
    return { ok: false, message: "Select each court only once." };
  }

  // Backend session limits (Joi caps in bookings.validators.js). The selection
  // reducer refuses over-limit clicks up front; this is the checkout-time
  // safeguard so an oversized selection never reads as a pricing failure.
  if (selectedCourtsData.length > MAX_SESSION_COURTS) {
    return { ok: false, message: `You can book up to ${MAX_SESSION_COURTS} courts in one session.` };
  }
  if (slotRanges[0].length > MAX_SESSION_SLOTS) {
    return { ok: false, message: `You can book up to ${MAX_SESSION_SLOTS} consecutive slots in one session.` };
  }

  const normalizedCoupon = String(couponCode || "").trim().toUpperCase();
  return {
    ok: true,
    value: {
      venue_id: venueId,
      court_ids: selectedCourtsData.map((court) => court.courtId),
      slot_date: selectedDate,
      slot_start_times: slotRanges[0].map(([startTime]) => startTime),
      ...(normalizedCoupon ? { coupon_code: normalizedCoupon } : {}),
    },
  };
}
