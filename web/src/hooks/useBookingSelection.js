"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { useRouter, usePathname, useSearchParams } from "next/navigation";

import {
  buildDateWindow,
  getSharedAvailableSlotTimes,
  getSlotRange,
  reduceSlotClick,
} from "@/lib/bookingEngine";
import { couponSchema } from "@/lib/schemas";
import { getAvailabilityAction, previewBookingPriceAction } from "@/lib/actions/booking";
import { buildBookingSelectionPayload } from "@/lib/normalizers";
import { couponErrorMessage, couponQuoteFeedback, isCouponError } from "@/lib/couponFeedback";

const EMPTY_QUOTE = {
  subtotal: 0,
  discountAmount: 0,
  taxAmount: 0,
  totalAmount: 0,
  units: [],
  breakdown: [],
};
const EMPTY_COURTS = [];
const SELECTION_UNAVAILABLE = "A selected court or time range is no longer available. Please reselect your courts and times.";

const CURRENT_DRAFT_VERSION = 1;
const DRAFT_TTL_MS = 2 * 60 * 60 * 1000; // 2 hours
const subscribeToHydration = () => () => {};
const browserIsReady = () => true;
const serverIsReady = () => false;

function getDraftStorageKey(venueId) {
  return `pb:draft:${venueId}`;
}

function readPersistedDraft(venueId, initialDate) {
  if (typeof window === "undefined" || !venueId) return null;
  try {
    const raw = window.sessionStorage.getItem(getDraftStorageKey(venueId));
    if (!raw) return null;
    const saved = JSON.parse(raw);
    if (!saved || typeof saved !== "object") return null;

    // Schema versioning & venue isolation check
    if (saved.version !== CURRENT_DRAFT_VERSION || saved.venueId !== venueId) {
      return null;
    }

    // Expiration TTL check (2 hours)
    if (!saved.updatedAt || Date.now() - saved.updatedAt > DRAFT_TTL_MS) {
      return null;
    }

    // Past date check
    if (saved.date && saved.date < initialDate) {
      return null;
    }

    return saved;
  } catch {
    return null;
  }
}

function persistDraft(venueId, data) {
  if (typeof window === "undefined" || !venueId) return;
  try {
    const payload = {
      version: CURRENT_DRAFT_VERSION,
      venueId,
      updatedAt: Date.now(),
      ...data,
    };
    window.sessionStorage.setItem(getDraftStorageKey(venueId), JSON.stringify(payload));
  } catch {
    // Ignore storage quota/SecurityError gracefully
  }
}

function clearPersistedDraft(venueId) {
  if (typeof window === "undefined" || !venueId) return;
  try {
    window.sessionStorage.removeItem(getDraftStorageKey(venueId));
  } catch {
    // Ignore
  }
}

/**
 * useBookingSelection — encapsulates the booking wizard's selection, availability,
 * coupon, and server-priced quote state (HI-12).
 *
 * @param {object} params
 * @param {object} params.venue
 * @param {object} params.initialAvailability - Server-rendered availability snapshot.
 * @param {string} [params.todayDate] - Current date string for venue's timezone to anchor date window.
 */
export function useBookingSelection({ venue, initialAvailability, todayDate, lastBookableDate }) {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const [isNavigating, startTransition] = useTransition();

  const venueId = venue?.id;
  const initialDate = initialAvailability.date;
  const urlDate = searchParams ? searchParams.get("date") : null;

  // Anchor date window to venue's todayDate so window remains stable across date selections
  const baseDate = todayDate || initialDate;

  const dates = useMemo(
    () => buildDateWindow({
      startDate: baseDate,
      advanceBookingDays: venue.advanceBookingDays,
      lastBookableDate,
    }),
    [baseDate, venue.advanceBookingDays, lastBookableDate],
  );

  // Single source of truth: selectedDate derived cleanly from URL search parameter
  const selectedDate = useMemo(() => {
    if (urlDate && typeof urlDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(urlDate)) {
      if (dates.some((d) => d.iso === urlDate)) {
        return urlDate;
      }
    }
    return dates[0]?.iso ?? initialDate;
  }, [urlDate, dates, initialDate]);

  const [availability, setAvailability] = useState({
    date: initialDate, snapshot: initialAvailability, error: "", pending: false,
  });
  const matchesDate = availability.date === selectedDate;
  const currentSnapshot = matchesDate ? availability.snapshot : null;
  const availabilityData = currentSnapshot?.courts ?? EMPTY_COURTS;
  const availabilityError = matchesDate ? availability.error : "";
  const isFetchingAvailability = !matchesDate || availability.pending;

  const [courtSelections, setCourtSelections] = useState(() => new Map());
  const [selectionNotice, setSelectionNotice] = useState(null);
  const [couponCode, setCouponCode] = useState("");
  const [appliedCouponCode, setAppliedCouponCode] = useState("");
  const [draftRestored, setDraftRestored] = useState(false);
  const browserReady = useSyncExternalStore(subscribeToHydration, browserIsReady, serverIsReady);

  if (browserReady && !draftRestored) {
    setDraftRestored(true);
    const draft = readPersistedDraft(venueId, initialDate);
    if (draft?.date === selectedDate) {
      const restored = new Map();
      const selections = Array.isArray(draft.courtSelections) ? draft.courtSelections : [];
      for (const item of selections) {
        if (!item?.courtId || !item.startTime || !item.endTime) continue;
        const court = initialAvailability.courts.find(({ courtId }) => courtId === item.courtId);
        if (!court) continue;
        const range = getSlotRange(court.slots, item.startTime, item.endTime);
        if (range.length && range.every(slot => slot.status === "available")) {
          restored.set(item.courtId, { startTime: item.startTime, endTime: item.endTime });
        }
      }
      if (restored.size === selections.length) setCourtSelections(restored);
      else setSelectionNotice("Some previously selected slots are no longer available.");
      if (typeof draft.appliedCouponCode === "string") {
        setCouponCode(draft.appliedCouponCode);
        setAppliedCouponCode(draft.appliedCouponCode);
      }
    }
  }

  const [couponNotice, setCouponNotice] = useState("");
  const [quoteRevision, setQuoteRevision] = useState(0);
  const [quoteResult, setQuoteResult] = useState(null);

  const initialFetchSkippedRef = useRef(false);
  const fetchTokenRef = useRef(0);

  // Synchronize selection state when selectedDate changes (via date click or browser navigation)
  const prevDateRef = useRef(selectedDate);
  if (prevDateRef.current !== selectedDate) {
    prevDateRef.current = selectedDate;
    setCourtSelections(new Map());
    setSelectionNotice(null);
    if (venueId) clearPersistedDraft(venueId);
  }

  const [previousAvailability, setPreviousAvailability] = useState(availabilityData);
  if (previousAvailability !== availabilityData) {
    setPreviousAvailability(availabilityData);
    if (!availabilityError && [...courtSelections].some(([id, selection]) => {
      const court = availabilityData.find(({ courtId }) => courtId === id);
      if (!court) return true;
      const range = getSlotRange(court.slots, selection.startTime, selection.endTime);
      return !range.length || range.some((slot) => slot.status !== "available");
    })) {
      setCourtSelections(new Map());
      setSelectionNotice(SELECTION_UNAVAILABLE);
    }
  }

  const fetchAvailability = useCallback((date) => {
    const token = ++fetchTokenRef.current;
    setAvailability(current => ({
      date, snapshot: current.date === date ? current.snapshot : null, error: "", pending: true,
    }));
    return getAvailabilityAction(venueId, date)
      .then((res) => {
        if (token !== fetchTokenRef.current) return;
        const snapshot = res.ok && res.data.date === date ? res.data : null;
        setAvailability({ date, snapshot, error: snapshot ? "" : res.error?.message || "Could not load availability.", pending: false });
      })
      .catch((error) => {
        if (token !== fetchTokenRef.current) return;
        setAvailability({ date, snapshot: null, error: error.message || "Could not load availability.", pending: false });
      });
  }, [venueId]);

  useEffect(() => {
    if (!initialFetchSkippedRef.current && selectedDate === initialDate) {
      initialFetchSkippedRef.current = true;
      return;
    }
    initialFetchSkippedRef.current = true;
    fetchAvailability(selectedDate);
  }, [selectedDate, initialDate, fetchAvailability]);

  const refreshAvailability = useCallback(
    () => fetchAvailability(selectedDate),
    [fetchAvailability, selectedDate],
  );

  const sharedSlotTimes = useMemo(
    () => getSharedAvailableSlotTimes(availabilityData, availabilityData.map((c) => c.courtId)),
    [availabilityData],
  );

  const selectedCourtsData = useMemo(() => {
    const result = [];

    for (const { courtId, courtName, slots } of availabilityData) {
      const selection = courtSelections.get(courtId);
      if (!selection) continue;

      const slotsRange = getSlotRange(slots, selection.startTime, selection.endTime);
      if (!slotsRange.length || slotsRange.some((slot) => slot.status !== "available")) continue;

      result.push({
        courtId,
        courtName,
        slots: slotsRange,
      });
    }

    // A refreshed grid must never silently turn a multi-court selection into a partial booking.
    return result.length === courtSelections.size ? result : [];
  }, [availabilityData, courtSelections]);

  const selectionPayload = useMemo(
    () => buildBookingSelectionPayload({
      venueId,
      selectedDate,
      selectedCourtsData,
      couponCode: appliedCouponCode,
    }),
    [appliedCouponCode, selectedCourtsData, selectedDate, venueId],
  );

  const hasSelection = selectedCourtsData.length > 0;
  const request = useMemo(() => ({ selectionPayload, quoteRevision }), [selectionPayload, quoteRevision]);
  const currentResult = quoteResult?.request === request ? quoteResult.result : null;
  const quotePending = hasSelection && selectionPayload.ok && !currentResult;
  const responseCoupon = appliedCouponCode && currentResult?.ok ? couponQuoteFeedback(appliedCouponCode, currentResult.data) : null;
  const couponRejected = isCouponError(currentResult?.error?.code) || responseCoupon?.kind === "error";
  const couponFeedback = couponNotice ? { kind: "error", message: couponNotice }
    : couponRejected ? (responseCoupon || { kind: "error", message: couponErrorMessage(currentResult.error.code) })
    : responseCoupon || (appliedCouponCode && quotePending ? { kind: "pending", message: "Checking promo code…" } : null);
  const quote = currentResult?.ok && !couponRejected ? currentResult.data : EMPTY_QUOTE;
  const quoteError = !hasSelection || couponRejected ? "" : (
    !selectionPayload.ok ? selectionPayload.message : currentResult?.error?.message || ""
  );
  const canCheckout = Boolean(!isFetchingAvailability && !isNavigating && currentResult?.ok && !couponRejected);
  const draftCoupon = couponRejected ? "" : appliedCouponCode;

  useEffect(() => {
    if (!draftRestored || !venueId) return;
    const serialized = Array.from(courtSelections, ([courtId, range]) => ({ courtId, ...range }));
    if (serialized.length || draftCoupon) {
      persistDraft(venueId, { date: selectedDate, courtSelections: serialized, appliedCouponCode: draftCoupon });
    } else {
      clearPersistedDraft(venueId);
    }
  }, [draftRestored, venueId, selectedDate, courtSelections, draftCoupon]);

  useEffect(() => {
    if (!hasSelection || !selectionPayload.ok) {
      return;
    }

    let active = true;

    previewBookingPriceAction(selectionPayload.value)
      .then((result) => {
        if (!active) return;
        if (["INVALID_COURT", "SLOT_NOT_AVAILABLE"].includes(result.error?.code)) {
          setCourtSelections(new Map());
          setSelectionNotice(SELECTION_UNAVAILABLE);
          fetchAvailability(selectedDate);
        } else setQuoteResult({ request, result });
      })
      .catch((error) => {
        if (active) setQuoteResult({ request, result: { ok: false, error: { message: error.message || "Could not calculate price." } } });
      });

    return () => {
      active = false;
    };
  }, [hasSelection, request, selectionPayload, fetchAvailability, selectedDate]);

  const selectSlot = useCallback((courtId, slot) => {
    if (isFetchingAvailability || isNavigating) return;
    const { selections, notice } = reduceSlotClick({
      selections: courtSelections,
      availabilityData,
      courtId,
      slot,
    });
    setSelectionNotice(notice);
    if (selections !== courtSelections) setCourtSelections(selections);
  }, [availabilityData, courtSelections, isFetchingAvailability, isNavigating]);

  const clearSelections = useCallback(() => {
    setCourtSelections(new Map());
    setSelectionNotice(null);
    if (venueId) clearPersistedDraft(venueId);
  }, [venueId]);

  const applyCoupon = useCallback(() => {
    const parsed = couponSchema.safeParse(couponCode);
    if (!parsed.success) {
      setAppliedCouponCode("");
      setCouponNotice(parsed.error.issues[0]?.message || "Enter a valid promo code.");
      return;
    }

    setAppliedCouponCode(parsed.data);
    setCouponNotice("");
    setQuoteRevision((value) => value + 1);
  }, [couponCode]);

  const removeCoupon = useCallback((message = "") => {
    setCouponCode("");
    setAppliedCouponCode("");
    setCouponNotice(message);
  }, []);

  const changeCouponCode = useCallback((value) => {
    setCouponCode(value);
    setCouponNotice("");
    if (value.trim().toUpperCase() !== appliedCouponCode) setAppliedCouponCode("");
  }, [appliedCouponCode]);

  const selectDate = useCallback((date) => {
    setCourtSelections(new Map());
    setSelectionNotice(null);
    if (venueId) clearPersistedDraft(venueId);

    // Synchronize selected date to URL search param using React 19 startTransition to prevent layout flashes
    if (router && pathname && typeof window !== "undefined") {
      const params = new URLSearchParams(window.location.search);
      if (params.get("date") !== date) {
        params.set("date", date);
        startTransition(() => {
          router.replace(`${pathname}?${params.toString()}`, { scroll: false });
        });
      }
    }
  }, [venueId, router, pathname, startTransition]);

  return {
    // Data
    dates,
    selectedDate,
    availabilityData,
    venueClosed: currentSnapshot?.venueClosed ?? false,
    availabilityError,
    isFetchingAvailability,
    isNavigating,
    courtSelections,
    selectedCourtsData,
    selectionPayload,
    selectionNotice,
    sharedSlotTimes,
    // Coupon
    couponCode,
    changeCouponCode,
    couponFeedback,
    quotePending,
    // Quote
    quote,
    quoteError,
    hasSelection,
    canCheckout,
    // Actions
    selectDate,
    selectSlot,
    clearSelections,
    refreshAvailability,
    applyCoupon,
    removeCoupon,
  };
}
