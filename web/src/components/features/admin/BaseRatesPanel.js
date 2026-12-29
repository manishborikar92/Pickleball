"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Button, Card, FormAlert, useToast } from "@/components/shared";
import { previewPrice, reloadBaseRates, saveBaseRate } from "@/lib/actions/adminPricing";
import { isTimedDiscount } from "@/lib/schemas/admin-pricing";
import { pricingLocalDateTime } from "@/lib/pricingDates";
import { OperationsField } from "./OperationsFields";
import { useInlineEditor } from "./useInlineEditor";

const rupees = new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 0 });
const money = (amount) => rupees.format(amount);
const rateMessage = "Enter ₹0.01 to ₹99,999,999.99 with at most two decimal places.";

export function BaseRatesPanel({ initialData, venue }) {
  const beginConfirmation = useToast();
  const [data, setData] = useState(initialData);
  const [notice, setNotice] = useState(null);
  const [pending, run] = useTransition();
  const [preview, setPreview] = useState(null);
  const [previewing, runPreview] = useTransition();
  const { editor, editorId, fallbackFocus, closeEditor, toggleEditor, disclosure } = useInlineEditor(pending);
  const rows = data.rows ?? [];

  function reload() {
    setPreview(null);
    setNotice(null);
    run(async () => {
      const latest = await reloadBaseRates(venue.id).catch(() => ({ error: "Could not load base rates. Please retry." }));
      setData(latest);
      if (editor) closeEditor({ focusSection: true });
    });
  }

  function save(row, amount) {
    if (pending) return;
    const showSuccess = beginConfirmation();
    setNotice(null);
    setPreview(null);
    run(async () => {
      const result = await saveBaseRate(venue.id, row.court_id, { amount, expected_updated_at: row.updated_at })
        .catch(() => ({ error: { message: "Could not save the rate. Please retry." } }));
      if (result.error) {
        setNotice(result.error);
        return;
      }
      setData({ rows: rows.map((item) => item.court_id === row.court_id ? result.data : item) });
      closeEditor();
      showSuccess(`Base rate saved at ${money(result.data.amount)} per slot.`);
    });
  }

  function previewSelection(event) {
    event.preventDefault();
    const input = Object.fromEntries(new FormData(event.currentTarget));
    setPreview(null);
    runPreview(async () => {
      const result = await previewPrice(venue.id, input)
        .catch(() => ({ error: { message: "Could not preview this price. Please retry." } }));
      setPreview(result);
    });
  }

  return <div className="grid min-w-0 gap-4 xl:grid-cols-2">
    <Card className="min-w-0 p-5 sm:p-6">
      <section aria-labelledby="pricing-rates" className="grid gap-4" aria-busy={pending}>
        <h2 id="pricing-rates" tabIndex={-1} ref={fallbackFocus} className="text-lg font-bold">Base rates</h2>
        <p className="text-sm text-muted">Each slot costs the same regardless of duration. Changes apply to new quotes.</p>
        {data.error && <div className="grid gap-3">
          <FormAlert message={data.error} />
          <Button type="button" variant="secondary" disabled={pending} onClick={reload}>Retry base rates</Button>
        </div>}
        {!data.error && !rows.length && <p className="text-sm text-muted">No courts at this venue.</p>}
        {rows.length > 0 && <ul className="divide-y divide-line">
          {rows.map((row) => {
            const valid = row.rate_status === "valid";
            const action = valid ? "Edit rate" : "Set rate";
            return <li key={row.court_id} className="py-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="min-w-0 break-words">
                  <p className="font-semibold">{row.court_name} <span className="text-sm font-normal capitalize text-muted">· {row.court_status}</span></p>
                  {valid ? <p>{money(row.amount)} per slot</p> :
                    <FormAlert message={row.rate_status === "missing" ? "Missing base rate. Set a rate before booking." : "Invalid base rate. Set a positive rate before booking."} />}
                </div>
                <Button type="button" variant="secondary" aria-label={`${action} for ${row.court_name}`} disabled={pending || previewing}
                  {...disclosure(row.court_id)} onClick={(event) => {
                    if (toggleEditor(event, { key: row.court_id, row })) setNotice(null);
                  }}>{action}</Button>
              </div>
              {editor?.key === row.court_id && <div id={editorId} className="mt-3">
                <RateEditor key={row.court_id} row={row} pending={pending || previewing} error={notice}
                  onSave={(amount) => save(row, amount)} onCancel={() => { closeEditor(); setNotice(null); }} onReload={reload} />
              </div>}
            </li>;
          })}
        </ul>}
      </section>
    </Card>
    {rows.length > 0 && <Card className="min-w-0 p-5 sm:p-6">
      <section aria-labelledby="price-preview" className="grid gap-4" aria-busy={previewing}>
        <h2 id="price-preview" className="text-lg font-bold">Effective price preview</h2>
        <p className="text-sm text-muted">One slot without a coupon. You can preview any time in {venue.timezone}. Check availability separately.</p>
        <form aria-label="Effective price preview" className="grid gap-4" onSubmit={previewSelection}
          onChange={() => setPreview(null)}>
          <OperationsField as="select" name="court_id" label="Court" required disabled={pending || previewing}>
            {rows.map((row) => <option key={row.court_id} value={row.court_id}>{row.court_name}{row.rate_status !== "valid" ? " · Rate required" : ""}</option>)}
          </OperationsField>
          <div className="grid gap-4 sm:grid-cols-2">
            <OperationsField type="date" label="Date" name="slot_date" required disabled={pending || previewing}
              defaultValue={pricingLocalDateTime(new Date(), venue.timezone).slice(0, 10)} />
            <OperationsField type="time" label="Start time" name="slot_start_time" required disabled={pending || previewing} />
          </div>
          <Button type="submit" disabled={pending || previewing}>{previewing ? "Calculating…" : "Preview price"}</Button>
        </form>
        {preview?.error && <FormAlert message={preview.error.message} />}
        {preview?.data && <PreviewResult price={preview.data} />}
      </section>
    </Card>}
  </div>;
}

function RateEditor({ row, pending, error, onSave, onCancel, onReload }) {
  const heading = useRef(null);
  const [invalid, setInvalid] = useState(false);
  const stale = error?.code === "STALE_ADMIN_EDIT";
  useEffect(() => { heading.current?.focus(); }, []);

  function submit(event) {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("amount").trim();
    if (!/^\d{1,8}(?:\.\d{1,2})?$/.test(value) || Number(value) === 0) {
      setInvalid(true);
      return;
    }
    onSave(Number(value));
  }

  return <form aria-label={`Base rate for ${row.court_name}`} className="grid gap-3" onSubmit={submit}
    onChange={(event) => { event.currentTarget.dataset.adminDirty = ""; setInvalid(false); }}>
    <h3 ref={heading} tabIndex={-1} className="font-semibold">Base rate for {row.court_name}</h3>
    <OperationsField label="₹ per slot" name="amount" inputMode="decimal" maxLength={11} required disabled={pending}
      defaultValue={row.rate_status === "valid" ? row.amount : ""}
      error={invalid ? rateMessage : error?.fieldErrors?.amount?.[0]} />
    <FormAlert message={error?.message} />
    <div className="flex flex-wrap gap-2">
      {stale ? <Button type="button" disabled={pending} onClick={onReload}>Reload latest rates</Button>
        : <Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save rate"}</Button>}
      <Button type="button" variant="secondary" disabled={pending} onClick={onCancel}>Cancel</Button>
    </div>
  </form>;
}

function PreviewResult({ price }) {
  return <div aria-live="polite" className="grid gap-2 border-t border-line pt-4 text-sm">
    <dl className="grid gap-2">
      <div className="flex justify-between gap-3"><dt>Base rate</dt><dd>{money(price.base_rate)}</dd></div>
      {price.adjustments.map((rule) => <div key={rule.id} className="flex justify-between gap-3">
        <dt className="min-w-0 break-words">{rule.name}{isTimedDiscount(rule) && " · Timed discount"}</dt>
        <dd className="shrink-0">{rule.value > 0 && "+"}{rule.adjustment_type === "percentage" ? rule.value + "%" : money(rule.value)}</dd>
      </div>)}
      <div className="flex justify-between gap-3 font-bold"><dt>Effective price per slot</dt><dd>{money(price.unit_price)}</dd></div>
      <div className="flex justify-between gap-3"><dt>Tax</dt><dd>{money(price.tax)}</dd></div>
      <div className="flex justify-between gap-3 text-base font-bold"><dt>Total with tax</dt><dd>{money(price.total)}</dd></div>
    </dl>
  </div>;
}
