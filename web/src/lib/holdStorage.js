function getHoldStorageKey(venueId) {
  return `pb:hold:${venueId}`;
}

export function readPersistedHold(venueId) {
  if (typeof window === "undefined" || !venueId) return null;
  try {
    const raw = window.sessionStorage.getItem(getHoldStorageKey(venueId));
    if (!raw) return null;
    const saved = JSON.parse(raw);
    const validShape =
      saved && saved.venueId === venueId && saved.bookingId && saved.expiresAt && saved.snapshot;
    // Don't bother restoring a hold that's about to lapse.
    if (!validShape || new Date(saved.expiresAt).getTime() - Date.now() < 15_000) {
      window.sessionStorage.removeItem(getHoldStorageKey(venueId));
      return null;
    }
    return saved;
  } catch {
    clearPersistedHold(venueId);
    return null;
  }
}

export function persistHold(venueId, data) {
  if (typeof window === "undefined" || !venueId) return;
  try {
    window.sessionStorage.setItem(
      getHoldStorageKey(venueId),
      JSON.stringify({ ...data, venueId }),
    );
  } catch {
    // Storage unavailable (private mode/quota) — checkout still works in-memory.
  }
}

export function clearPersistedHold(venueId) {
  if (typeof window === "undefined" || !venueId) return;
  try {
    window.sessionStorage.removeItem(getHoldStorageKey(venueId));
  } catch {
    // Ignore — nothing to clear or storage unavailable.
  }
}
