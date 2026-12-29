"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Card, FormAlert } from "@/components/shared";
import { reloadPricingList, saveCoupon, savePricingRule } from "@/lib/actions/adminPricing";
import { pricingRuleTypes, pricingWeekdays } from "@/lib/schemas/admin-pricing";
import { pricingDateTimeToIso, pricingLocalDateTime } from "@/lib/pricingDates";
import { BaseRatesPanel } from "./BaseRatesPanel";
import { AdminTabs } from "./AdminTabs";
import { ManagerSurface } from "./ManagerSurface";
import { OperationsField } from "./OperationsFields";
import { useInlineEditor } from "./useInlineEditor";

const ruleTypes = { time_modifier: "Time modifier", court_modifier: "Court modifier", flash_sale: "Timed discount" };
const panels = {
  coupons: { heading: "Coupons", noun: "coupon", action: saveCoupon },
  rules: { heading: "Price adjustments", noun: "pricing rule", action: savePricingRule },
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
  const { heading, noun, action } = panels[kind];
  const [updated, setUpdated] = useState(null);
  const [now] = useState(() => Date.now());
  const data = updated?.source === initialData ? updated.data : initialData;
  const [notice, setNotice] = useState(null);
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
    setNotice(null);
    run(async () => {
      try {
        const result = await action(venue.id, row?.id ?? null, row ? { ...input, expected_updated_at: row.updated_at } : input, page);
        if (result.ok) {
          setUpdated({ source: initialData, data: result.data });
          setNotice({ type: "success", message: row ? "Changes saved." : `${heading === "Coupons" ? "Coupon" : "Pricing rule"} created.` });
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

  const retry = () => run(async () => {
    try {
      setUpdated({ source: initialData, data: await reloadPricingList(venue.id, kind, page) });
    } catch {
      setUpdated({ source: initialData, data: { error: "Could not load this list. Please retry." } });
    }
  });

  const pageHref = (step) => {
    const query = new URLSearchParams({ tab: kind, page: page + step });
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
        <p className="text-sm text-muted">{kind === "rules" ? "Higher priority runs first. Positive values increase the price and negative values reduce it." : "Coupon limits and validity are checked again at confirmation."} Changes apply to new quotes.</p>
        {!notice?.editing && <FormAlert type={notice?.type} message={notice?.message} />}
        {!notice?.editing && notice?.code === "STALE_ADMIN_EDIT" && <Button type="button" variant="secondary"
          onClick={() => window.location.reload()}>Reload latest pricing</Button>}
        {data.error && <div className="flex flex-wrap items-center gap-3">
          <FormAlert message={data.error} />
          <Button type="button" variant="secondary" disabled={pending} onClick={retry}>Retry {heading.toLowerCase()}</Button>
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
                </div>
              </div>
              {editor?.key === row.id && <div className="mt-3">{form}</div>}
            </li>;
          })}
        </ul>
        {data.pagination?.totalPages > 1 && <nav aria-label={`${heading} pages`} className="horizontal-nav items-center gap-3">
          {data.pagination.hasPreviousPage && <Button variant="secondary" href={pageHref(-1)} onNavigate={guardNavigation}>Previous</Button>}
          <span className="text-sm text-muted">Page {page} of {data.pagination.totalPages}</span>
          {data.pagination.hasNextPage && <Button variant="secondary" href={pageHref(1)} onNavigate={guardNavigation}>Next</Button>}
        </nav>}
      </section>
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
  const start = rule.start_time;
  const end = rule.end_time;
  const court = row.court_id ? venue.courts.find(({ id }) => id === row.court_id)?.name ?? "Unavailable court" : "All courts";
  const adjustment = (rule.adjustment_type) === "percentage" ? `${rule.value}%` : money(rule.value);
  return <div className="text-sm text-muted">
    <p>{ruleTypes[rule.type] || rule.type} · {adjustment} · {court}{rule.environment && ` · ${rule.environment}`} · Priority {row.priority}</p>
    {(start || rule.days?.length > 0) && <p>{[start && end && `${start}–${end}`, rule.days?.join(", ")].filter(Boolean).join(" · ")}</p>}
    {rule.type === "flash_sale" && <p>Repeats on matching days with no calendar expiry.</p>}
  </div>;
}

function PricingEditor({ kind, noun, venue, row, pending, error, onSave, onClose }) {
  const heading = useRef(null);
  const [localError, setLocalError] = useState(null);
  const [type, setType] = useState(row?.rule?.type || "time_modifier");
  const isCoupon = kind === "coupons";
  const fieldError = (name) => localError?.[name] || error?.fieldErrors?.[name]?.[0];
  useEffect(() => { heading.current?.focus(); }, []);

  const submit = (event) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    setLocalError(null);
    const is_active = form.has("is_active");
    if (isCoupon) {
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
    const days = form.getAll("days");
    const input = { name: form.get("name"), court_id: form.get("court_id") || null, priority: Number(form.get("priority")), is_active,
      rule: { type, adjustment_type: form.get("adjustment_type"), value: Number(form.get("value")),
        ...(days.length ? { days } : {}), ...(form.get("start_time") ? { start_time: form.get("start_time") } : {}),
        ...(form.get("end_time") ? { end_time: form.get("end_time").trim() } : {}),
        ...(form.get("environment") ? { environment: form.get("environment") } : {}),
      } };
    if (row) {
      const { rule: original, ...rest } = row;
      const canonical = {
        type: original.type, value: Number(original.value), adjustment_type: original.adjustment_type,
        days: original.days?.length ? pricingWeekdays.filter((day) => original.days.includes(day)) : undefined,
        start_time: original.start_time, end_time: original.end_time,
        environment: original.environment || undefined,
      };
      const fields = Object.fromEntries(Object.entries(input).filter(([key, value]) => key === "rule"
        ? Object.keys({ ...canonical, ...value }).some((field) => JSON.stringify(canonical[field]) !== JSON.stringify(value[field]))
        : rest[key] !== value));
      if (!Object.keys(fields).length) { onClose(); return; }
      onSave(fields);
    } else {
      onSave(input);
    }
  };

  return <form onChange={event => { event.currentTarget.dataset.adminDirty = "true"; }} onSubmit={submit} aria-labelledby={`edit-${kind}`} className="rounded-xl border border-line bg-background p-4">
    <fieldset disabled={pending} className="grid gap-4">
      <h3 ref={heading} tabIndex={-1} id={`edit-${kind}`} className="font-semibold">{row ? "Edit" : "Add"} {noun}</h3>
      <FormAlert message={fieldError("rule") || error?.message} />
      {error?.code === "STALE_ADMIN_EDIT" && <Button type="button" variant="secondary" className="justify-self-start"
        onClick={() => window.location.reload()}>Reload latest pricing</Button>}
      {isCoupon ? <CouponFields {...{ row, venue, fieldError }} /> : <RuleFields {...{ row, venue, type, setType, fieldError }} />}
      <label className="flex min-h-10 items-center gap-2 text-sm"><input type="checkbox" name="is_active" defaultChecked={row?.is_active ?? true} /> Active</label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit">{pending ? "Saving…" : `Save ${noun}`}</Button>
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

function RuleFields({ row, venue, type, setType, fieldError }) {
  const rule = row?.rule || {};
  return <>
    <div className="grid gap-4 sm:grid-cols-2">
      <OperationsField label="Rule name" name="name" defaultValue={row?.name} required maxLength={255} error={fieldError("name")} />
      <OperationsField as="select" label="Rule type" name="type" value={type} onChange={(event) => setType(event.target.value)} error={fieldError("rule.type")}>
        {pricingRuleTypes.map((key) => <option key={key} value={key}>{ruleTypes[key]}</option>)}
      </OperationsField>
      <OperationsField as="select" label="Court" name="court_id" defaultValue={row?.court_id || ""} error={fieldError("court_id")}>
        <option value="">All courts</option>
        {row?.court_id && !venue.courts.some(({ id }) => id === row.court_id) && <option value={row.court_id}>Unavailable court</option>}
        {venue.courts.map((court) => <option key={court.id} value={court.id}>{court.name}</option>)}
      </OperationsField>
      <OperationsField label="Priority (higher runs first)" type="number" name="priority" min="-32768" max="32767" defaultValue={row?.priority ?? 0} required error={fieldError("priority")} />
      <OperationsField as="select" label="Adjustment type" name="adjustment_type" defaultValue={rule.adjustment_type ?? "percentage"} error={fieldError("rule.adjustment_type")}>
        <option value="percentage">Percentage</option><option value="flat">Flat amount</option>
      </OperationsField>
      <OperationsField label="Adjustment value" type="number" name="value" min="-99999999.99" max="99999999.99" step="0.01" defaultValue={rule.value} required error={fieldError("rule.value")} />
      <OperationsField label="Start time" type="time" name="start_time" defaultValue={rule.start_time} required={type === "flash_sale"} error={fieldError("rule.start_time")} />
      <OperationsField label="End time (24-hour, HH:mm)" name="end_time" placeholder="18:00" maxLength={5} pattern="(?:(?:[01]\d|2[0-3]):[0-5]\d|24:00)" defaultValue={rule.end_time} required={type === "flash_sale"} error={fieldError("rule.end_time")} />
      {type === "court_modifier" && <OperationsField as="select" label="Court environment" name="environment" defaultValue={rule.environment || ""} error={fieldError("rule.environment")}>
        <option value="">Any environment</option><option value="indoor">Indoor</option><option value="outdoor">Outdoor</option>
      </OperationsField>}
    </div>
    {type === "flash_sale" && <p className="text-sm text-muted">This discount repeats in the time window on matching days. It has no calendar expiry. Enter a negative adjustment.</p>}
    <fieldset>
      <legend className="text-sm font-bold text-muted">Weekdays (leave blank for any day)</legend>
      <div className="flex flex-wrap gap-x-3">
        {pricingWeekdays.map((day) => <label key={day} className="flex min-h-10 items-center gap-2 text-sm">
          <input type="checkbox" name="days" value={day} defaultChecked={rule.days?.includes(day)} />{day}
        </label>)}
      </div>
    </fieldset>
  </>;
}
