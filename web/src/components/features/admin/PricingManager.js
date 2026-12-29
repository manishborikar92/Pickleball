"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Card, FormAlert, useToast } from "@/components/shared";
import { deletePricingRule, reloadPricingList, saveCoupon, savePricingRule } from "@/lib/actions/adminPricing";
import { adjustmentInput, isTimedDiscount, pricingWeekdays } from "@/lib/schemas/admin-pricing";
import { pricingDateTimeToIso, pricingLocalDateTime } from "@/lib/pricingDates";
import { BaseRatesPanel } from "./BaseRatesPanel";
import { AdminConfirmDialog } from "./AdminConfirmDialog";
import { AdminTabs } from "./AdminTabs";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField } from "./OperationsFields";
import { useInlineEditor } from "./useInlineEditor";

const panels = {
  coupons: { heading: "Coupons", noun: "coupon", action: saveCoupon },
  rules: { heading: "Price adjustments", noun: "adjustment", action: savePricingRule },
};

export function PricingManager({ venue, tabs, activeTab, data, page }) {
  return (
    <ManagerSurface title="Pricing" description={venue.name + " · " + venue.timezone}>
      <AdminTabs {...{ tabs, activeTab }} label="Pricing sections">
        {activeTab === "rates"
          ? <BaseRatesPanel key={venue.id} initialData={data} venue={venue} />
          : <PricingPanel key={activeTab + page} kind={activeTab} initialData={data} venue={venue} page={page} />}
      </AdminTabs>
    </ManagerSurface>
  );
}

function PricingPanel({ kind, initialData, venue, page }) {
  const beginConfirmation = useToast();
  const { heading, noun, action } = panels[kind];
  const [updated, setUpdated] = useState(null);
  const [now] = useState(() => Date.now());
  const data = updated?.source === initialData ? updated.data : initialData;
  const [notice, setNotice] = useState(null);
  const [deleting, setDeleting] = useState(null);
  const [pending, run] = useTransition();
  const { editor, editorId, fallbackFocus, closeEditor, toggleEditor, disclosure, canLeaveEditor } = useInlineEditor(pending);
  const busy = useRef(false);
  const open = (event, row) => {
    if (toggleEditor(event, { key: row?.id ?? "new", row })) setNotice(null);
  };
  const guardNavigation = (event) => {
    if (!canLeaveEditor()) event.preventDefault();
  };
  const save = (row, input, editing) => {
    if (busy.current) return;
    busy.current = true;
    const showSuccess = beginConfirmation();
    setNotice(null);
    run(async () => {
      try {
        const result = await action(venue.id, row?.id ?? null, row ? { ...input, expected_updated_at: row.updated_at } : input, page);
        if (result.ok) {
          const subject = kind === "coupons" ? "Coupon" : "Adjustment";
          const change = !row ? "created" : editing ? "saved" : input.is_active ? "activated" : "deactivated";
          const message = `${subject} ${change}.`;
          setUpdated({ source: initialData, data: result.data });
          if (result.data.error) setNotice({ message: message + " Reload the list to see the latest changes." });
          else showSuccess(message);
          if (editing) closeEditor();
        } else {
          setNotice({ ...result.error, editing });
        }
      } catch {
        setNotice({ message: "Could not save pricing. Please retry.", editing });
      } finally {
        busy.current = false;
      }
    });
  };

  const refresh = async () => {
    const latest = await reloadPricingList(venue.id, kind, page)
      .catch(() => ({ error: "Could not load this list. Please retry." }));
    setUpdated({ source: initialData, data: latest });
    return latest;
  };

  const remove = () => {
    if (busy.current) return;
    busy.current = true;
    const showSuccess = beginConfirmation();
    const row = deleting;
    setDeleting(null);
    setNotice(null);
    run(async () => {
      try {
        const result = await deletePricingRule(venue.id, row.id, row.updated_at)
          .catch(() => ({ error: { message: "Could not confirm deletion. Review the latest list before trying again." } }));
        const latest = await refresh();
        if (!result.ok) setNotice({ ...result.error, deletion: true });
        else if (latest.error) setNotice({ message: "Adjustment deleted. Reload the list to see the latest changes." });
        else showSuccess("Adjustment deleted.");
        if (latest.pagination && latest.pagination.page !== page) {
          window.history.replaceState(null, "", `/admin/pricing?tab=rules&page=${latest.pagination.page}`);
        }
        fallbackFocus.current?.focus();
      } finally {
        busy.current = false;
      }
    });
  };

  const pageHref = (step) => {
    const query = new URLSearchParams({ tab: kind, page: (data.pagination?.page ?? page) + step });
    return `/admin/pricing?${query}`;
  };
  const form = editor && <div id={editorId}>
    <PricingEditor key={editor.key} {...{ kind, noun, venue, pending }} row={editor.row}
      error={notice?.editing ? notice : null} onSave={(input) => save(editor.row, input, true)} onClose={() => closeEditor()} />
  </div>;
  return (
    <Card className="grid gap-4 p-5 sm:p-6">
      <section aria-labelledby={`pricing-${kind}`} className="grid gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 id={`pricing-${kind}`} ref={fallbackFocus} tabIndex={-1} className="text-lg font-bold">{heading}</h2>
          <Button type="button" disabled={pending || Boolean(data.error)} {...disclosure("new")} onClick={(event) => open(event, null)}>Add {noun}</Button>
        </div>
        <p className="text-sm text-muted">{kind === "rules" ? "Higher priority runs first. Each adjustment uses the price after the preceding adjustment." : "Coupon limits and validity are checked again at confirmation."} Changes apply to new quotes.</p>
        {!notice?.editing && <FormAlert message={notice?.message} />}
        {!notice?.editing && notice?.code === "STALE_ADMIN_EDIT" && !notice.deletion && <Button type="button" variant="secondary"
          onClick={() => window.location.reload()}>Reload latest pricing</Button>}
        {data.error && <div className="flex flex-wrap items-center gap-3">
          {!notice && <FormAlert message={data.error} />}
          <Button type="button" variant="secondary" disabled={pending} onClick={() => { setNotice(null); run(refresh); }}>Retry {heading.toLowerCase()}</Button>
        </div>}
        {editor?.key === "new" && form}
        {!data.error && !data.rows?.length && <p className="text-sm text-muted">No {heading.toLowerCase()} on this page.</p>}
        <ul className="divide-y divide-line">
          {data.rows?.map((row) => {
            const label = row.code ?? row.name;
            const toggle = row.is_active ? "Deactivate" : "Activate";
            return <li key={row.id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 break-words">
                  <p className="font-semibold">{label} <span className="text-sm font-normal text-muted">· {!row.is_active ? "Inactive" : row.valid_from && Date.parse(row.valid_from) > now ? "Scheduled" : row.valid_until && Date.parse(row.valid_until) < now ? "Expired" : "Active"}</span></p>
                  <PricingItemDetail kind={kind} row={row} venue={venue} />
                </div>
                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" type="button" disabled={pending} {...disclosure(row.id)} aria-label={`Edit ${label}`} onClick={(event) => open(event, row)}>Edit</Button>
                  <Button variant="ghost" type="button" disabled={pending || Boolean(editor)} aria-label={`${toggle} ${label}`} onClick={() => save(row, { is_active: !row.is_active }, false)}>{toggle}</Button>
                  {kind === "rules" && <Button variant="ghost" type="button" className="text-danger" disabled={pending || Boolean(editor)}
                    aria-label={`Delete rule ${label}`} onClick={() => setDeleting(row)}>Delete rule</Button>}
                </div>
              </div>
              {editor?.key === row.id && <div className="mt-3">{form}</div>}
            </li>;
          })}
        </ul>
        {data.pagination?.totalPages > 1 && <nav aria-label={`${heading} pages`} className="horizontal-nav items-center gap-3">
          {data.pagination.hasPreviousPage && <Button variant="secondary" href={pageHref(-1)} onNavigate={guardNavigation}>Previous</Button>}
          <span className="text-sm text-muted">Page {data.pagination.page} of {data.pagination.totalPages}</span>
          {data.pagination.hasNextPage && <Button variant="secondary" href={pageHref(1)} onNavigate={guardNavigation}>Next</Button>}
        </nav>}
      </section>
      {deleting && <AdminConfirmDialog title="Delete rule" onClose={() => setDeleting(null)}>
        <div className="my-4 grid gap-2 wrap-anywhere">
          <p className="font-semibold">{deleting.name}</p>
          <PricingItemDetail kind="rules" row={deleting} venue={venue} />
          <p className="text-sm">Deletion is permanent and affects future quotes. Existing bookings and holds retain their stored amounts.</p>
        </div>
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="secondary" onClick={() => setDeleting(null)}>Cancel</Button>
          <Button type="button" variant="danger" onClick={remove}>Delete rule</Button>
        </div>
      </AdminConfirmDialog>}
    </Card>
  );
}

function PricingItemDetail({ kind, row, venue }) {
  const money = (value) => new Intl.NumberFormat("en-IN", { style: "currency", currency: venue.currency }).format(value);
  if (kind === "coupons") {
    const local = (value) => pricingLocalDateTime(value, venue.timezone).replace("T", " ");
    return <div className="text-sm text-muted">
      <p>{row.discount_type === "percentage" ? `${row.discount_value}%` : money(row.discount_value)} off · {row.max_uses_per_phone} per phone · {row.max_uses_total ?? "Unlimited"} total</p>
      {(row.valid_from || row.valid_until) && <p>{local(row.valid_from) || "Immediate"} to {local(row.valid_until) || "No expiry"} · {venue.timezone}</p>}
    </div>;
  }
  const rule = row.rule;
  const court = row.court_id ? venue.courts.find(({ id }) => id === row.court_id)?.name ?? "Unavailable court" : "All courts";
  const adjustment = rule.adjustment_type === "percentage" ? `${rule.value}%` : money(rule.value);
  return <div className="text-sm text-muted">
    <p>{isTimedDiscount(rule) && "Timed discount · "}{rule.value > 0 && "+"}{adjustment} · {court}{rule.environment && ` · ${rule.environment}`} · Priority {row.priority}</p>
    <p>{rule.days?.join(", ") || "Every day"} · {rule.start_time ? `${rule.start_time}–${rule.end_time}` : "All day"}</p>
    {isTimedDiscount(rule) && <p>Repeats on matching days with no calendar expiry.</p>}
  </div>;
}

function PricingEditor({ kind, noun, venue, row, pending, error, onSave, onClose }) {
  const heading = useRef(null);
  const [localError, setLocalError] = useState(null);
  const isCoupon = kind === "coupons";
  const fieldError = (name) => localError?.[name] || error?.fieldErrors?.[name]?.[0];
  useEffect(() => { heading.current?.focus(); }, []);

  const submit = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setLocalError(null);
    if (isCoupon) {
      const is_active = form.has("is_active");
      const dates = {};
      for (const field of ["valid_from", "valid_until"]) {
        const local = form.get(field);
        dates[field] = pricingDateTimeToIso(local, venue.timezone, row?.[field]);
        if (local && !dates[field]) {
          setLocalError({ [field]: "Choose a unique local time in the venue’s time zone." });
          return;
        }
      }
      onSave({ code: form.get("code"), discount_type: form.get("discount_type"), discount_value: Number(form.get("discount_value")),
        max_uses_total: form.get("max_uses_total") ? Number(form.get("max_uses_total")) : null,
        max_uses_per_phone: Number(form.get("max_uses_per_phone")), ...dates, is_active });
      return;
    }
    if (form.get("schedule") === "selected" && !form.getAll("days").length) {
      setLocalError({ "rule.days": "Choose at least one weekday." });
      return;
    }
    const input = adjustmentInput(form, row, event.nativeEvent.submitter?.value === "inactive");
    if (Object.keys(input).length) onSave(input);
    else onClose();
  };

  return <form onChange={event => { event.currentTarget.dataset.adminDirty = "true"; }} onSubmit={submit} aria-labelledby={`edit-${kind}`} className="rounded-xl border border-line bg-background p-4">
    <fieldset disabled={pending} className="grid gap-4">
      <h3 ref={heading} tabIndex={-1} id={`edit-${kind}`} className="font-semibold">{row ? "Edit" : "Add"} {noun}</h3>
      <FormAlert message={fieldError("rule") || error?.message} />
      {error?.code === "STALE_ADMIN_EDIT" && <Button type="button" variant="secondary" className="justify-self-start"
        onClick={() => window.location.reload()}>Reload latest pricing</Button>}
      {isCoupon ? <>
        <CouponFields {...{ row, venue, fieldError }} />
        <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={row?.is_active ?? true} /> Active</label>
      </> : <AdjustmentFields {...{ row, venue, fieldError }} />}
      <div className="flex flex-wrap gap-2">
        <Button type="submit">{pending ? "Saving…" : `Save ${noun}`}</Button>
        {!isCoupon && <Button type="submit" value="inactive" variant="secondary">Save as inactive</Button>}
        <Button type="button" variant="secondary" onClick={onClose}>Cancel</Button>
      </div>
    </fieldset>
  </form>;
}

function CouponFields({ row, venue, fieldError }) {
  return <div className="grid gap-4 sm:grid-cols-2">
    <OperationsField label="Coupon code" name="code" defaultValue={row?.code} required maxLength={50} error={fieldError("code")} />
    <OperationsField as="select" label="Discount type" name="discount_type" defaultValue={row?.discount_type || "percentage"}>
      <option value="percentage">Percentage</option><option value="flat">Flat amount</option>
    </OperationsField>
    <OperationsField label="Discount value" type="number" name="discount_value" min="0.01" max="99999999.99" step="0.01" defaultValue={row?.discount_value} required error={fieldError("discount_value")} />
    <OperationsField label="Total use limit" type="number" name="max_uses_total" min="1" max="2147483647" placeholder="Unlimited" defaultValue={row?.max_uses_total ?? ""} error={fieldError("max_uses_total")} />
    <OperationsField label="Use limit per phone" type="number" name="max_uses_per_phone" min="1" max="32767" defaultValue={row?.max_uses_per_phone ?? 1} required error={fieldError("max_uses_per_phone")} />
    <OperationsField label={`Valid from (${venue.timezone})`} type="datetime-local" name="valid_from" defaultValue={pricingLocalDateTime(row?.valid_from, venue.timezone)} error={fieldError("valid_from")} />
    <OperationsField label={`Valid until (${venue.timezone})`} type="datetime-local" name="valid_until" defaultValue={pricingLocalDateTime(row?.valid_until, venue.timezone)} error={fieldError("valid_until")} />
  </div>;
}

function AdjustmentFields({ row, venue, fieldError }) {
  const rule = row?.rule;
  const [reduce, setReduce] = useState(rule?.value < 0);
  const [percentage, setPercentage] = useState(rule?.adjustment_type !== "flat");
  const [selectedDays, setSelectedDays] = useState(Boolean(rule?.days?.length));
  const [timed, setTimed] = useState(Boolean(rule?.start_time));
  const [court, setCourt] = useState(row?.court_id ?? "");
  const [environment, setEnvironment] = useState(rule?.environment ?? "");
  const target = court ? venue.courts.find(item => item.id === court)?.name ?? "Unavailable court" : "All courts";

  return <>
    <div className="grid gap-4 sm:grid-cols-2">
      <OperationsField label="Name" name="name" defaultValue={row?.name} required maxLength={255} error={fieldError("name")} />
      <OperationsField as="select" label="Change" name="change" value={reduce ? "reduce" : "increase"}
        onChange={event => setReduce(event.target.value === "reduce")}>
        <option value="increase">Increase</option><option value="reduce">Reduce</option>
      </OperationsField>
      <OperationsField label="Amount" type="number" name="amount" min="0.01" max={reduce && percentage ? 100 : 99999999.99}
        step="0.01" defaultValue={rule && Math.abs(rule.value)} required error={fieldError("rule.value")} />
      <OperationsField as="select" label="Unit" name="adjustment_type" value={percentage ? "percentage" : "flat"}
        onChange={event => setPercentage(event.target.value === "percentage")}>
        <option value="percentage">Percentage (%)</option><option value="flat">Fixed amount (₹)</option>
      </OperationsField>
      <OperationsField as="select" label="Applies to" name="court_id" value={court} onChange={event => setCourt(event.target.value)} error={fieldError("court_id")}>
        <option value="">All courts</option>
        {court && target === "Unavailable court" && <option value={court}>Unavailable court</option>}
        {venue.courts.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </OperationsField>
      <OperationsField as="select" label="Schedule" name="schedule" value={selectedDays ? "selected" : "daily"}
        onChange={event => setSelectedDays(event.target.value === "selected")}>
        <option value="daily">Every day</option><option value="selected">Selected weekdays</option>
      </OperationsField>
    </div>
    {selectedDays && <fieldset>
      <legend className="text-sm font-bold text-muted">Weekdays</legend>
      <div className="flex flex-wrap gap-x-3">
        {pricingWeekdays.map(day => <label key={day} className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="days" value={day} defaultChecked={rule?.days?.includes(day)} />{day}
        </label>)}
      </div>
      <FormAlert message={fieldError("rule.days")} />
    </fieldset>}
    <label className="flex min-h-10 items-center gap-2 text-sm">
      <input type="checkbox" checked={timed} onChange={event => setTimed(event.target.checked)} />Limit to a time window
    </label>
    {timed && <div className="grid gap-4 sm:grid-cols-2">
      <OperationsField label="Start time" type="time" name="start_time" defaultValue={rule?.start_time} required error={fieldError("rule.start_time")} />
      <OperationsField label="End time (HH:mm)" name="end_time" placeholder="18:00" maxLength={5} pattern="(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)" defaultValue={rule?.end_time} required error={fieldError("rule.end_time")} />
    </div>}
    <p className="text-sm text-muted wrap-anywhere">
      {target}{environment && ` · ${environment}`} · {selectedDays ? "Selected weekdays" : "Every day"} · {timed ? venue.timezone : "All day"}.
      {timed && " The start time is included and the end time is excluded."}
      {reduce && timed && " Timed discount repeats on matching days with no calendar expiry."}
    </p>
    <details className="rounded-lg border border-line p-3">
      <summary className="cursor-pointer font-semibold text-sm">More options</summary>
      <div className="mt-3 grid gap-4 sm:grid-cols-2">
        <OperationsField as="select" label="Court environment" name="environment" value={environment}
          onChange={event => setEnvironment(event.target.value)} error={fieldError("rule.environment")}>
          <option value="">Any environment</option><option value="indoor">Indoor</option><option value="outdoor">Outdoor</option>
        </OperationsField>
        <OperationsField label="Priority (higher runs first)" type="number" name="priority" min="-32768" max="32767" defaultValue={row?.priority ?? 0} required error={fieldError("priority")} />
      </div>
    </details>
  </>;
}
