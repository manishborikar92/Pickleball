"use client";

import { useMemo, useState, useTransition } from "react";
import { Check, ChevronDown, Gift, Loader2, Plus, Search, Ticket, Trash2 } from "lucide-react";

import { Badge, Button, Card, EmptyState, FormAlert, FormField, Input, Select, Textarea, useToast } from "@/components/shared";
import { StatusBadge } from "@/components/shared/Table";
import { InstancesPanel } from "./InstancesPanel";
import { rewardMechanismSchema } from "@/lib/schemas";
import { saveRewardMechanism, lookupVoucherAction, redeemVoucherAction, setRewardMechanismActiveAction } from "@/lib/actions/rewardsAdmin";
import { formatRewardDateShort } from "@/lib/rewardDates";
import { ManagerSurface } from "./ManagerSurface";

import { useAdminConfirmation } from "./AdminConfirmDialog";
import { AdminTabs } from "./AdminTabs";
import { pricingDateTimeToIso, pricingLocalDateTime } from "@/lib/pricingDates";

export function RewardsManager({ tabs, activeTab, venue, data, status, sort, direction }) {
  return (
    <ManagerSurface title="Rewards" description={venue.name + " · " + venue.timezone}>
      <AdminTabs {...{ tabs, activeTab }} label="Reward sections">
        {activeTab === "redeem" && <VoucherDesk venueId={venue.id} />}
        {activeTab === "configuration" && <MechanismsPanel venueId={venue.id} timezone={venue.timezone} mechanisms={data.mechanisms} />}
        {activeTab === "issued" && <InstancesPanel key={JSON.stringify([status, data.pagination.page, data.pagination.limit, sort, direction])}
          {...{ ...data, status, sort, direction }} />}
      </AdminTabs>
    </ManagerSurface>
  );
}

/* ── 1. Redemption desk ─────────────────────────── */

function VoucherDesk({ venueId }) {
  const [code, setCode] = useState("");
  const [results, setResults] = useState(null); // null = untouched, [] = no match
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  function handleLookup(event) {
    event.preventDefault();
    setError("");
    startTransition(async () => {
      const result = await lookupVoucherAction(venueId, code).catch(() => ({ ok: false, error: { message: "Could not look up that voucher. Please retry." } }));
      if (result.ok) {
        setResults(result.data);
      } else {
        setResults(null);
        setError(result.error.message);
      }
    });
  }

  return (
    <Card className="p-5 sm:p-6 shrink-0">
      <div className="flex items-center gap-2">
        <Ticket className="h-5 w-5 text-accent" aria-hidden="true" />
        <h3 id="desk" className="text-lg font-black tracking-tight sm:text-xl">Redemption Desk</h3>
      </div>
      <p className="mt-1 text-sm text-muted">
        Enter the code from the customer&apos;s voucher to verify and redeem it.
      </p>

      <form onSubmit={handleLookup} className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-end">
        <FormField label="Voucher code" className="flex-1">{(id) => (
          <Input
            id={id}
            value={code}
            disabled={isPending} onChange={(e) => { setCode(e.target.value.toUpperCase()); setResults(null); setError(""); }}
            placeholder="RWD-XXXXXXXX"
            maxLength={20}
            autoComplete="off"
            spellCheck={false}
            className="font-mono tracking-widest uppercase"
          />
        )}</FormField>
        <Button type="submit" disabled={isPending || !code.trim()} className="justify-center sm:w-auto">
          {isPending ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <Search className="h-4 w-4" aria-hidden="true" />}
          <span>Look up</span>
        </Button>
      </form>

      {error && <FormAlert type="error" message={error} className="mt-3" />}

      {results !== null && (
        <div className="mt-4 space-y-3" aria-live="polite">
          {results.length === 0 ? (
            <p className="rounded-lg border border-line bg-surface-soft/40 p-4 text-sm font-medium text-muted">
              No voucher matches that code for this venue. Check for typos — codes never contain 0, O, 1, or I.
            </p>
          ) : (
            results.map((instance) => (
              <VoucherResultCard
                key={instance.id}
                instance={instance} venueId={venueId}
              />
            ))
          )}
        </div>
      )}
    </Card>
  );
}

function VoucherResultCard({ instance, venueId }) {
  const [note, setNote] = useState("");
  const { confirm, dialog } = useAdminConfirmation();
  const [error, setError] = useState("");
  const [redeemed, setRedeemed] = useState(false);
  const [isPending, startTransition] = useTransition();

  const voucher = instance.voucher;
  const isRedeemable = instance.status === "revealed" && voucher && !voucher.redeemed;
  const validityPassed = voucher?.validUntil && new Date(voucher.validUntil) <= new Date();

  function handleRedeem() {
    setError("");
    startTransition(async () => {
      const result = await redeemVoucherAction(venueId, instance.id, note).catch(() => ({ ok: false, error: { message: "Look up the voucher again to check its status." } }));
      if (result.ok) {
        setRedeemed(true);
      } else {
        setError(result.error.message);
      }
    });
  }

  return (
    <div className="rounded-xl border border-line bg-surface-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="font-mono text-base font-black tracking-widest text-accent">{voucher?.code}</p>
          <p className="mt-1 font-bold text-foreground">{instance.outcome?.label}</p>
          {instance.outcome?.terms && (
            <p className="mt-0.5 text-xs text-muted">{instance.outcome.terms}</p>
          )}
          <p className="mt-2 text-xs text-muted">
            {instance.user?.name || "Customer"}
            {instance.user?.phone ? ` · ${instance.user.phone}` : ""}
            {voucher?.validUntil ? ` · Valid until ${formatRewardDateShort(voucher.validUntil)}` : ""}
          </p>
        </div>
        {dialog}
        <VoucherStateBadge instance={instance} validityPassed={validityPassed} justRedeemed={redeemed} />
      </div>

      {redeemed ? (
        <p className="mt-3 flex items-center gap-2 rounded-lg border border-green-500/30 bg-green-500/10 p-3 text-sm font-bold text-green-500" role="status">
          <Check className="h-4 w-4" aria-hidden="true" />
          Redeemed — enjoy!
        </p>
      ) : isRedeemable && !validityPassed ? (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
          <Input
            aria-label="Redemption note" value={note}
            onChange={(e) => setNote(e.target.value.slice(0, 500))}
            placeholder="Optional note (e.g. redeemed at café counter)"
            className="flex-1 py-2.5"
          />
          <Button type="button" onClick={() => confirm("Redeem voucher", voucher.code + " · " + instance.outcome?.label, handleRedeem)} disabled={isPending} className="justify-center sm:w-auto">
            {isPending ? "Redeeming…" : "Mark Redeemed"}
          </Button>
        </div>
      ) : null}

      {error && <FormAlert type="error" message={error} className="mt-3" />}
    </div>
  );
}

function VoucherStateBadge({ instance, validityPassed, justRedeemed }) {
  if (justRedeemed || instance.voucher?.redeemed) {
    return <Badge tone="neutral">Redeemed{instance.voucher?.redeemedAt ? ` ${formatRewardDateShort(instance.voucher.redeemedAt)}` : ""}</Badge>;
  }
  if (validityPassed) return <Badge tone="danger">Validity passed</Badge>;
  if (instance.status === "revealed") return <Badge tone="accent">Ready to redeem</Badge>;
  return <StatusBadge value={instance.status} />;
}

/* ── 2. Mechanisms panel (edit_pricing) ─────────── */

function MechanismsPanel({ venueId, timezone, mechanisms }) {
  const [showCreate, setShowCreate] = useState(false);

  return (
    <Card className="p-5 sm:p-6 shrink-0">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Gift className="h-5 w-5 text-accent" aria-hidden="true" />
          <h3 id="mechanisms" className="text-lg font-black tracking-tight sm:text-xl">Reward configuration</h3>
        </div>
        <Button
          type="button"
          variant="secondary"
          onClick={() => setShowCreate((open) => !open)}
          aria-expanded={showCreate}
        >
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>New scratch card</span>
        </Button>
      </div>
      <p className="mt-1 text-sm text-muted">
        Each active scratch card issues one reward per confirmed booking. Prize probabilities must add up to 1.0.
      </p>

      {showCreate && (
        <div className="mt-4">
          <MechanismEditor
            venueId={venueId} timezone={timezone} onCancel={() => setShowCreate(false)}
            onDone={() => setShowCreate(false)}
          />
        </div>
      )}

      <div className="mt-4 space-y-3">
        {mechanisms.length === 0 && !showCreate ? (
          <EmptyState
            title="No mechanisms yet"
            description="Create one to start issuing scratch cards on confirmed bookings."
          />
        ) : (
          mechanisms.map((mechanism) => (
            <MechanismCard key={mechanism.id} {...{ venueId, timezone, mechanism }} />
          ))
        )}
      </div>
    </Card>
  );
}

function MechanismCard({ mechanism, venueId, timezone }) {
  const [expanded, setExpanded] = useState(false);
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();
  const beginConfirmation = useToast();

  function handleToggleActive() {
    if (isPending) return;
    const showSuccess = beginConfirmation();
    setError("");
    startTransition(async () => {
      const result = await setRewardMechanismActiveAction(venueId, mechanism.id, !mechanism.isActive, mechanism.updatedAt)
        .catch(() => ({ ok: false, error: { message: "Refresh to check the configuration before retrying." } }));
      if (!result.ok) setError(result.error.message);
      else showSuccess(mechanism.isActive ? "Reward mechanism paused." : "Reward mechanism activated.");
    });
  }

  const prizeSummary = (mechanism.config?.prizes || [])
    .map((prize) => `${Math.round(prize.probability * 100)}% ${prize.label}`)
    .join(" · ");

  return (
    <div className="rounded-xl border border-line bg-surface-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <p className="font-bold text-foreground">{mechanism.name}</p>
            <Badge tone={mechanism.isActive ? "accent" : "neutral"}>
              {mechanism.isActive ? "Active" : "Paused"}
            </Badge>
            <Badge tone="neutral" className="capitalize">{mechanism.type.replace("_", " ")}</Badge>
          </div>
          {(mechanism.validFrom || mechanism.validUntil) && <p className="text-xs text-muted">{pricingLocalDateTime(mechanism.validFrom, timezone) || "Immediately"} – {pricingLocalDateTime(mechanism.validUntil, timezone) || "No end date"}</p>}
          <p className="mt-1 text-xs text-muted" title={prizeSummary}>
            {prizeSummary || "No prizes configured"} · Cards expire after {mechanism.instanceExpiryDays} day{mechanism.instanceExpiryDays === 1 ? "" : "s"}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button type="button" variant="secondary" onClick={handleToggleActive} disabled={isPending || expanded}>
            {isPending ? "Saving…" : mechanism.isActive ? "Pause" : "Activate"}
          </Button>
          <Button
            type="button"
            variant="ghost"
            onClick={() => setExpanded((open) => !open)}
            disabled={isPending}
            aria-expanded={expanded}
            aria-label={expanded ? "Collapse editor" : "Edit scratch card"}
          >
            <ChevronDown className={`h-4 w-4 transition-transform ${expanded ? "rotate-180" : ""}`} aria-hidden="true" />
            <span>Edit</span>
          </Button>
        </div>
      </div>

      {error && <><FormAlert type="error" message={error} className="mx-4 mb-3" /><Button variant="secondary" onClick={() => window.location.reload()}>Reload configuration</Button></>}

      {expanded && (
        <div className="border-t border-line p-4">
          <MechanismEditor {...{ mechanism, timezone, venueId }} onCancel={() => setExpanded(false)} onDone={() => setExpanded(false)} />
        </div>
      )}
    </div>
  );
}

const EMPTY_PRIZE = { id: "", label: "", type: "no_prize", probability: "", terms: "", validity_days: "" };

/** Editor state → the shape `rewardMechanismSchema` validates. */
function toSchemaInput(form) {
  return {
    name: form.name,
    type: form.type,
    instance_expiry_days: form.instanceExpiryDays,
    is_active: form.isActive,
    prizes: form.prizes.map((prize) => ({
      id: prize.id,
      label: prize.label,
      type: prize.type,
      probability: prize.probability,
      terms: prize.type === "voucher" ? prize.terms : "",
      ...(prize.type === "voucher" && prize.validity_days !== ""
        ? { validity_days: prize.validity_days }
        : {}),
    })),
  };
}

/**
 * Shared create/edit form. Prize rows are edited inline; validation runs
 * client-side via the shared Zod schema for instant feedback, then again
 * authoritatively inside the server action.
 */
function MechanismEditor({ venueId, timezone, mechanism, onDone, onCancel }) {
  const beginConfirmation = useToast();
  const isEdit = Boolean(mechanism);
  const [form, setForm] = useState(() => ({
    name: mechanism?.name || "Post-Booking Scratch Card",
    // The web app only creates/edits scratch-card mechanisms.
    type: "scratch_card",
    instanceExpiryDays: mechanism?.instanceExpiryDays ?? 7,
    isActive: mechanism?.isActive ?? false,
    prizes: (mechanism?.config?.prizes || [{ ...EMPTY_PRIZE, id: "p1" }]).map((prize) => ({
      id: prize.id,
      label: prize.label || "",
      type: prize.type || "no_prize",
      probability: prize.probability ?? "",
      terms: prize.terms || "",
      validity_days: prize.validity_days ?? "",
    })),
  }));
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();
  const [revision] = useState(mechanism?.updatedAt);

  const probabilitySum = useMemo(
    () => form.prizes.reduce((total, prize) => total + (Number(prize.probability) || 0), 0),
    [form.prizes],
  );
  const sumOk = Math.abs(probabilitySum - 1) < 1e-9;

  function setPrize(index, patch) {
    setForm((prev) => ({
      ...prev,
      prizes: prev.prizes.map((prize, i) => (i === index ? { ...prize, ...patch } : prize)),
    }));
  }

  function addPrize() {
    setForm((prev) => {
      const usedIds = new Set(prev.prizes.map(({ id }) => id));
      const id = Array.from({ length: 20 }, (_, index) => `p${index + 1}`).find((candidate) => !usedIds.has(candidate));
      return id ? { ...prev, prizes: [...prev.prizes, { ...EMPTY_PRIZE, id }] } : prev;
    });
  }

  function removePrize(index) {
    setForm((prev) => ({ ...prev, prizes: prev.prizes.filter((_, i) => i !== index) }));
  }

  function handleSubmit(event) {
    event.preventDefault();
    if (isPending) return;
    const showSuccess = beginConfirmation();
    setError("");

    const input = {
      ...toSchemaInput(form),
      card_theme: mechanism?.config.card_theme,
      segment_count: mechanism?.config.segment_count,
    };
    const fields = new FormData(event.currentTarget);
    for (const [key, original] of [["valid_from", mechanism?.validFrom], ["valid_until", mechanism?.validUntil]]) {
      const value = fields.get(key);
      input[key] = pricingDateTimeToIso(value, timezone, original);
      if (value && !input[key]) return setError("Choose a unique local time in the venue time zone.");
    }
    if (input.valid_from && input.valid_until && input.valid_from >= input.valid_until) return setError("End date must be after the start date.");
    const parsed = rewardMechanismSchema.safeParse(input);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message || "Please complete the mechanism form.");
      return;
    }

    startTransition(async () => {
      const result = await saveRewardMechanism(venueId, mechanism?.id, input, revision)
        .catch(() => ({ ok: false, error: { message: "Refresh to check the configuration before retrying." } }));
      if (result.ok) {
        showSuccess(isEdit ? "Reward mechanism saved." : "Reward mechanism created.");
        onDone(result.data);
      } else {
        setError(result.error.message);
      }
    });
  }

  return (
    <form onChange={event => { event.currentTarget.dataset.adminDirty = "true"; }} onSubmit={handleSubmit} className="space-y-4 rounded-xl border border-line bg-surface-soft/30 p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <FormField label="Name" className="sm:col-span-2">
          {(id) => <Input id={id}
            value={form.name}
            onChange={(e) => setForm((prev) => ({ ...prev, name: e.target.value }))}
            maxLength={255}
            required
          />}
        </FormField>
        <FormField label="Experience">
          {/* Scratch card is the only experience the web app ships; the field
              is informational until another mechanism type gets a UI. */}
          <Input value="Scratch card" disabled readOnly aria-label="Experience: scratch card" />
        </FormField>
        <FormField label="Card expiry" description="days to reveal">
          {(id) => <Input id={id}
            type="number"
            min={1}
            max={365}
            value={form.instanceExpiryDays}
            onChange={(e) => setForm((prev) => ({ ...prev, instanceExpiryDays: e.target.value }))}
            required
          />}
        </FormField>
      </div>

      <div className="grid gap-3 sm:grid-cols-2">
        <FormField label={"Active from · " + timezone}>{id => <Input id={id} type="datetime-local" name="valid_from" defaultValue={pricingLocalDateTime(mechanism?.validFrom, timezone)} />}</FormField>
        <FormField label={"Active until · " + timezone}>{id => <Input id={id} type="datetime-local" name="valid_until" defaultValue={pricingLocalDateTime(mechanism?.validUntil, timezone)} />}</FormField>
      </div>
      <fieldset disabled={isPending}>
        <legend className="flex w-full items-center justify-between text-sm font-bold text-muted">
          <span>
            Prize pool
            <span className={`ml-2 font-mono text-xs ${sumOk ? "text-green-500" : "text-danger"}`}>
              Σ {Number(probabilitySum.toFixed(6))} / 1.0
            </span>
          </span>
          <Button type="button" variant="ghost" onClick={addPrize} disabled={form.prizes.length >= 20}>
            <Plus className="h-4 w-4" aria-hidden="true" />
            <span>Add prize</span>
          </Button>
        </legend>

        <div className="mt-2 space-y-3">
          {form.prizes.map((prize, index) => (
            <PrizeRow
              key={index}
              prize={prize}
              onChange={(patch) => setPrize(index, patch)}
              onRemove={form.prizes.length > 1 ? () => removePrize(index) : null}
            />
          ))}
        </div>
      </fieldset>

      <label className="flex items-center gap-2 text-sm font-bold text-muted">
        <input
          type="checkbox"
          checked={form.isActive}
          onChange={(e) => setForm((prev) => ({ ...prev, isActive: e.target.checked }))}
          className="h-4 w-4 accent-accent"
        />
        <span>Active — issue a reward on every confirmed booking</span>
      </label>

      {error && <FormAlert type="error" message={error} />}

      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="submit" disabled={isPending} className="justify-center">
          {isPending ? "Saving…" : isEdit ? "Save Changes" : "Create scratch card"}
        </Button>
        <Button type="button" variant="ghost" onClick={onCancel} disabled={isPending} className="justify-center">
          Cancel
        </Button>
      </div>
    </form>
  );
}

function PrizeRow({ prize, onChange, onRemove }) {
  const isVoucher = prize.type === "voucher";
  return (
    <div className="rounded-lg border border-line bg-surface-panel p-3">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-12">
        <FormField label="Id" className="lg:col-span-1">
          {(id) => <Input id={id}
            value={prize.id}
            onChange={(e) => onChange({ id: e.target.value })}
            maxLength={50}
            required
            className="py-2.5"
          />}
        </FormField>
        <FormField label="Label" className="sm:col-span-2 lg:col-span-4">
          {(id) => <Input id={id}
            value={prize.label}
            onChange={(e) => onChange({ label: e.target.value })}
            placeholder="Free Iced Coffee at the Café"
            maxLength={255}
            required
            className="py-2.5"
          />}
        </FormField>
        <FormField label="Type" className="lg:col-span-2">
          {(id) => <Select id={id}
            value={prize.type}
            onChange={(e) => onChange({ type: e.target.value })}
            className="py-2.5"
          >
            <option value="no_prize">No prize</option>
            <option value="voucher">Voucher</option>
          </Select>}
        </FormField>
        <FormField label="Probability" description="0–1" className="lg:col-span-2">
          {(id) => <Input id={id}
            type="number"
            step="any"
            min={0}
            max={1}
            value={prize.probability}
            onChange={(e) => onChange({ probability: e.target.value })}
            placeholder="0.25"
            required
            className="py-2.5"
          />}
        </FormField>
        {isVoucher && (
          <FormField label="Valid for" description="days" className="lg:col-span-2">
            {(id) => <Input id={id}
              type="number"
              min={1}
              max={365}
              value={prize.validity_days}
              onChange={(e) => onChange({ validity_days: e.target.value })}
              placeholder="30"
              className="py-2.5"
            />}
          </FormField>
        )}
        <div className="flex items-end lg:col-span-1">
          {onRemove && (
            <Button type="button" variant="ghost" onClick={onRemove} aria-label={`Remove prize ${prize.id}`}>
              <Trash2 className="h-4 w-4" aria-hidden="true" />
            </Button>
          )}
        </div>
      </div>
      {isVoucher && (
        <FormField label="Terms" description="shown to the customer" className="mt-3">
          {(id) => <Textarea id={id}
            value={prize.terms}
            onChange={(e) => onChange({ terms: e.target.value.slice(0, 500) })}
            rows={2}
            placeholder="Show this voucher at the counter. One per visit."
          />}
        </FormField>
      )}
    </div>
  );
}
