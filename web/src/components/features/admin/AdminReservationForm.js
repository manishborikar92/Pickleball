"use client";

import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Button, Card, FormAlert } from "@/components/shared";
import { createAdminReservation, getAdminSlots, previewWalkIn } from "@/lib/actions/adminOperations";
import { getOperationalRange, getOperationalSlots } from "@/lib/adminSlotSelection";
import { OperationsField } from "./OperationsFields";
import { isCouponError } from "@/lib/couponFeedback";

const slotLabel = (slot) => {
  if (slot.status !== "available") return `${slot.start_time} · ${slot.status}`;
  return slot.compatible ? slot.start_time : `${slot.start_time} · unavailable on selected courts`;
};
const refreshSlotErrors = new Set(["SLOT_NOT_AVAILABLE", "SLOTS_UNAVAILABLE", "INCOMPATIBLE_SLOT_GRIDS", "SLOT_IN_PAST", "INVALID_COURT"]);

export function AdminReservationForm({ venueId, timezone, today, kind, onSuccess, onClose, pending, run, availabilityRevision }) {
  const walkIn = kind === "walk_in";
  const headingId = useId();
  const heading = useRef(null);
  useEffect(() => { if (!walkIn) heading.current?.focus(); }, [walkIn]);
  const request = useRef(null);
  const slotRequest = useRef(0);
  const busy = useRef(false);
  const [date, setDate] = useState(today);
  const [loaded, setLoaded] = useState(null);
  const availability = loaded?.revision === availabilityRevision ? loaded.data : null;
  const [selected, setSelected] = useState([]);
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [quote, setQuote] = useState(null);
  const [error, setError] = useState(null);

  const courts = availability?.courts || [];
  const slots = getOperationalSlots(courts, selected);
  const range = getOperationalRange(slots, start);
  const rangeEnd = range.findIndex((slot) => slot.end_time === end);
  const selection = rangeEnd < 0 ? null : {
    court_ids: selected, slot_date: date, slot_start_times: range.slice(0, rangeEnd + 1).map((slot) => slot.start_time),
  };
  const fieldError = (name) => error?.fieldErrors?.[name]?.[0];
  const currency = (amount) => new Intl.NumberFormat("en-IN", { style: "currency", currency: quote?.currency || "INR" }).format(amount);

  const execute = (work) => {
    if (busy.current) return;
    busy.current = true;
    setError(null);
    run(async () => {
      try {
        await work();
      } catch {
        setError({ message: "The request could not be completed. Please retry." });
      } finally {
        busy.current = false;
      }
    });
  };

  const applyAvailability = useCallback((data) => {
    setLoaded({ data, revision: availabilityRevision });
    setSelected(previous => previous.filter(id => data.courts.some(court => court.court_id === id)));
  }, [availabilityRevision]);

  const loadSlots = async () => {
    setLoaded(null);
    setStart("");
    setEnd("");
    setQuote(null);
    const revision = ++slotRequest.current;
    const result = await getAdminSlots(venueId, kind, date);
    if (revision !== slotRequest.current) return false;
    if (!result.ok) {
      setError(result.error);
      return false;
    }
    applyAvailability(result.data);
    return true;
  };

  useEffect(() => {
    if (!date || date < today) return;
    const revision = ++slotRequest.current;
    let active = true;
    const timer = setTimeout(async () => {
      if (revision !== slotRequest.current) return;
      const result = await getAdminSlots(venueId, kind, date).catch(() => ({ ok: false, error: { message: "Could not load slots. Retry." } }));
      if (!active || revision !== slotRequest.current) return;
      if (result.ok) {
        applyAvailability(result.data);
        setStart("");
        setEnd("");
        setQuote(null);
        setError(null);
      } else {
        setLoaded(null);
        setError(result.error);
      }
    }, 100);
    return () => { active = false; clearTimeout(timer); };
  }, [venueId, kind, date, today, applyAvailability]);

  const handleReservationError = async (failure) => {
    if (isCouponError(failure.code)) setQuote(null);
    if (refreshSlotErrors.has(failure.code) && !await loadSlots()) return;
    setError(failure);
  };

  const toggleCourt = (courtId) => {
    setSelected((previous) => previous.includes(courtId) ? previous.filter((id) => id !== courtId) : [...previous, courtId]);
    setStart("");
    setEnd("");
    setQuote(null);
  };

  const submit = (event) => {
    event.preventDefault();
    if (!selection) return;
    const form = new FormData(event.currentTarget);
    const coupon = form.get("coupon_code")?.trim();
    const walkInSelection = walkIn ? {
      ...selection, player_phone: form.get("player_phone"), ...(coupon ? { coupon_code: coupon } : {}),
    } : null;
    const amountPaid = Number(form.get("amount_paid"));
    if (walkIn && quote && amountPaid !== Number(quote.price_breakdown.total)) {
      const message = "Cash received must match the amount due.";
      setError({ fieldErrors: { amount_paid: [message] } });
      return;
    }
    execute(async () => {
      if (walkIn && !quote) {
        const result = await previewWalkIn(venueId, walkInSelection);
        if (result.ok) setQuote(result.data);
        else await handleReservationError(result.error);
        return;
      }
      const notes = form.get("notes")?.trim();
      const data = walkIn ? {
        ...walkInSelection, player_name: form.get("player_name"),
        payment_method: "cash", amount_paid: amountPaid,
        ...(notes ? { notes } : {}),
      } : { ...selection, reason: form.get("reason") };
      const payload = JSON.stringify(data);
      if (request.current?.payload !== payload) request.current = { payload, key: crypto.randomUUID() };
      const result = await createAdminReservation(venueId, kind, request.current.key, data);
      if (result.ok) {
        onSuccess(walkIn ? "Walk-in and cash payment recorded." : "Court slots blocked.", result.data);
      } else if (result.error.code === "CASH_QUOTE_CHANGED") {
        const refreshed = await previewWalkIn(venueId, walkInSelection);
        if (refreshed.ok) {
          setQuote(refreshed.data);
          setError({ ...result.error, message: "The price changed. Review the new total and confirm the cash received." });
        } else {
          setQuote(null);
          await handleReservationError(refreshed.error);
        }
      } else {
        await handleReservationError(result.error);
      }
    });
  };

  return (
    <Card className="grid gap-4 p-5 sm:p-6">
      <h2 id={headingId} ref={heading} tabIndex={-1} className="text-lg font-bold">{walkIn ? "Record walk-in" : "Block court slots"}</h2>
      <FormAlert message={error?.message} />
      <form onSubmit={submit} aria-labelledby={headingId} onChange={event => { event.currentTarget.dataset.adminDirty = "true"; }}>
        <fieldset disabled={pending} className="grid gap-4">
          <div className="flex flex-wrap items-end gap-3">
            <OperationsField label={`Date · ${timezone}`} type="date" value={date} min={today} max={walkIn ? today : undefined} readOnly={walkIn} required
              onChange={(event) => {
                slotRequest.current++;
                setDate(event.target.value); setError(null); setLoaded(null); setStart(""); setEnd(""); setQuote(null);
              }}
            />
            <Button type="button" variant="secondary" disabled={!date || date < today} onClick={() => execute(loadSlots)}>
              Refresh slots
            </Button>
          </div>
          {!availability && !error && date && date >= today && <p role="status">Loading slots…</p>}
          {date && date < today && <p role="alert" className="text-danger">Choose today or a later date.</p>}
          {availability && !courts.length && <p className="text-sm text-muted" role="status">No active courts are available.</p>}
          {courts.length > 0 && (
            <fieldset>
              <legend className="mb-2 text-sm font-bold text-muted">Courts</legend>
              <div className="flex flex-wrap gap-3">
                {courts.map((court) => (
                  <label key={court.court_id} className="flex min-h-10 min-w-0 items-center gap-2 text-sm [overflow-wrap:anywhere]">
                    <input type="checkbox" checked={selected.includes(court.court_id)}
                      disabled={selected.length >= 8 && !selected.includes(court.court_id)} onChange={() => toggleCourt(court.court_id)} />
                    {court.court_name}
                  </label>
                ))}
              </div>
            </fieldset>
          )}
          {availability && selected.length > 0 && !slots.some((slot) => slot.status === "available" && slot.compatible) && (
            <p className="text-sm text-muted" role="status">No shared slots are available for the selected courts.</p>
          )}
          {slots.length > 0 && (
            <div className="grid gap-4 sm:grid-cols-2">
              <OperationsField as="select" label="Start time" value={start} required onChange={(event) => {
                const value = event.target.value;
                setStart(value); setEnd(getOperationalRange(slots, value)[0]?.end_time || ""); setQuote(null);
              }}>
                <option value="">Select start</option>
                {slots.map((slot) => <option key={slot.start_time} value={slot.start_time} disabled={!slot.compatible || slot.status !== "available"}>{slotLabel(slot)}</option>)}
              </OperationsField>
              <OperationsField as="select" label="End time" value={end} required onChange={(event) => { setEnd(event.target.value); setQuote(null); }}>
                <option value="">Select end</option>
                {range.map((slot) => <option key={slot.end_time} value={slot.end_time}>{slot.end_time}</option>)}
              </OperationsField>
            </div>
          )}
          {selection && <p className="text-sm font-medium">{date} · {start}–{end} · {courts.filter(court => selected.includes(court.court_id)).map(court => court.court_name).join(", ")}</p>}
          {walkIn ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2">
                <OperationsField label="Player name" name="player_name" autoComplete="off" required maxLength={100} error={fieldError("player_name")} />
                <OperationsField label="Player mobile number" name="player_phone" type="tel" autoComplete="off" required maxLength={20} error={fieldError("player_phone")} onChange={() => { setQuote(null); setError(null); }} />
              </div>
              <OperationsField label="Promo code" name="coupon_code" autoComplete="off" maxLength={50} error={fieldError("coupon_code")} onChange={() => { setQuote(null); setError(null); }} />
              <OperationsField as="textarea" label="Booking notes" name="notes" maxLength={500} rows={2} error={fieldError("notes")} />
              {quote && (
                <div className="grid gap-2">
                  <p role="status" className="font-semibold">Cash due {currency(quote.price_breakdown.total)}</p>
                  {quote.price_breakdown.coupon_discount > 0 && <p className="text-sm text-muted">Promo discount {currency(quote.price_breakdown.coupon_discount)}</p>}
                  <OperationsField label="Cash received" name="amount_paid" type="number" min="0" max="99999999.99" step="0.01" required error={fieldError("amount_paid")} />
                </div>
              )}
            </>
          ) : <OperationsField as="textarea" label="Reason" name="reason" maxLength={500} rows={2} required error={fieldError("reason")} />}
          <div className="flex flex-wrap gap-2">
            <Button type="submit" disabled={!selection || pending}>
              {pending ? "Working…" : walkIn && !quote ? "Review cash total" : walkIn ? "Record walk-in and cash" : "Confirm block"}
            </Button>
            <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
          </div>
        </fieldset>
      </form>
    </Card>
  );
}
