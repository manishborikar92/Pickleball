"use client";

import { useState } from "react";
import { Bell, BellOff } from "lucide-react";

import { Badge, Button, Card, FormAlert, Switch, useToast } from "@/components/shared";
import { StatusBadge } from "@/components/shared/Table";
import { updateNotificationSettingsAction } from "@/lib/actions/notificationsAdmin";
import { formatDateTime } from "@/lib/formatters";
import { ManagerSurface } from "./ManagerSurface";

import { AdminTabs } from "./AdminTabs";
import { OperationsField, OperationsPagination } from "./OperationsFields";

export function NotificationsManager({ tabs, activeTab, venue, data, type, status }) {
  return (
    <ManagerSurface title="Notifications" description={venue.name + " · " + venue.timezone}>
      <AdminTabs {...{ tabs, activeTab }} label="Notification sections">
        {activeTab === "delivery" ? <NotificationsCard venueId={venue.id} settings={data.settings} />
          : <ActivityCard {...{ type, status, venue }} activity={data.rows} pagination={data.pagination} summary={data.summary} />}
      </AdminTabs>
    </ManagerSurface>
  );
}

const TOGGLES = [
  {
    key: "remindersEnabled",
    field: "reminders_enabled",
    title: "Booking reminders",
    description: "WhatsApp reminders 24 hours and 2 hours before a confirmed session starts.",
  },
  {
    key: "reviewRequestsEnabled",
    field: "review_requests_enabled",
    title: "Post-session review requests",
    description: "WhatsApp review request after a session ends, with a direct link to the review page.",
  },
];

function NotificationsCard({ venueId, settings }) {
  const beginConfirmation = useToast();
  const [error, setError] = useState("");
  const [savedSettings, setSavedSettings] = useState(null);
  const [pendingKey, setPendingKey] = useState(null);
  const state = savedSettings?.source === settings ? savedSettings.data : settings;

  async function handleToggle(toggle, next) {
    if (pendingKey) return;
    const showSuccess = beginConfirmation();
    const { field } = toggle;
    setError("");
    setPendingKey(field);
    try {
      const result = await updateNotificationSettingsAction(venueId, { [field]: next });
      if (result.ok) {
        setSavedSettings({ source: settings, data: result.data });
        showSuccess(`${toggle.title} ${next ? "enabled" : "disabled"}.`);
      } else setError(result.error.message);
    } catch {
      setError("We couldn't save the notification settings. Please try again.");
    } finally {
      setPendingKey(null);
    }
  }

  return (
    <Card className="p-5 sm:p-6 shrink-0">
      <div className="flex items-center gap-2">
        <Bell className="h-5 w-5 text-accent" aria-hidden="true" />
        <h3 className="text-lg font-black tracking-tight sm:text-xl">WhatsApp Notifications</h3>
      </div>
      <p className="mt-1 text-sm text-muted">
        {state.mode === "live" ? "Live WhatsApp delivery is enabled." : "Simulation mode. Messages are recorded without contacting WhatsApp."}
        {" "}Changes apply to new booking confirmations. Wallet credit notices are independent of these switches.
        {state.updatedAt && <> Last saved {formatDateTime(state.updatedAt)}.</>}
      </p>

      {error && <FormAlert type="error" message={error} className="mt-4" />}

      <ul className="mt-4 divide-y divide-line">
        {TOGGLES.map((toggle) => {
          const enabled = Boolean(state?.[toggle.key]);
          return (
            <li key={toggle.key} className="flex items-start justify-between gap-4 py-4 first:pt-0 last:pb-0">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-bold text-foreground">{toggle.title}</p>
                  <Badge tone={enabled ? "accent" : "neutral"}>{enabled ? "On" : "Off"}</Badge>
                </div>
                <p className="mt-1 text-xs text-muted sm:text-sm">{toggle.description}</p>
              </div>
              <Switch
                className="after:absolute after:-inset-y-2.5 after:inset-x-0"
                checked={enabled}
                disabled={Boolean(pendingKey)}
                loading={pendingKey === toggle.field}
                label={`${enabled ? "Disable" : "Enable"} ${toggle.title}`}
                onChange={(next) => handleToggle(toggle, next)}
              />
            </li>
          );
        })}
      </ul>
    </Card>
  );
}


/* ── 2. Recent dispatch activity ────────────────── */

function ActivityCard({ status, type, pagination, activity, summary, venue }) {
  const local = value => new Date(value).toLocaleString("en-IN", { timeZone: venue.timezone });
  const counts = summary || {};
  const total = Object.values(counts).reduce((sum, n) => sum + n, 0);

  return (
    <Card className="p-5 sm:p-6 shrink-0">
      <div className="flex items-center gap-2">
        <BellOff className="h-5 w-5 text-accent" aria-hidden="true" />
        <h3 className="text-lg font-black tracking-tight sm:text-xl">Recent Notification Activity</h3>
      </div>
      <p className="mt-1 text-sm text-muted">
        Counts cover all notifications at this venue. Sent means the provider accepted the message or the simulation completed.
      </p>

      {total > 0 && (
        <div className="mt-3 flex flex-wrap gap-2">
          {Object.entries(counts).map(([status, count]) => (
            <Badge key={status} tone={status === "sent" ? "accent" : status === "failed" ? "danger" : "neutral"} className="capitalize">
              {status.replace("_", " ")}: {count}
            </Badge>
          ))}
        </div>
      )}

      <form key={status + ":" + type} method="get" className="my-4 flex flex-wrap items-end gap-3">
        <input type="hidden" name="tab" value="activity" />
        <OperationsField as="select" label="Status" name="status" defaultValue={status || ""}>
          <option value="">All statuses</option>
          {["scheduled", "sending", "sent", "failed", "cancelled", "skipped"].map(key => <option key={key} value={key}>{key}</option>)}
        </OperationsField>
        <OperationsField as="select" label="Type" name="type" defaultValue={type || ""}>
          <option value="">All types</option>
          {["reminder_t24", "reminder_t2h", "review_request", "wallet_credit_issued"].map(key => <option key={key} value={key}>{formatType(key)}</option>)}
        </OperationsField>
        <Button type="submit" variant="secondary">Filter activity</Button>
        <Button href="/admin/notifications" variant="ghost">Clear filters</Button>
      </form>
      <OperationsPagination path="/admin/notifications" query={{ tab: "activity", ...(status && { status }), ...(type && { type }) }}
        pagination={{ ...pagination, totalPages: pagination.total_pages, hasNextPage: pagination.page < pagination.total_pages, hasPreviousPage: pagination.page > 1 }} />
      {activity.length === 0 ? (
        <p className="mt-4 rounded-lg border border-line bg-surface-soft/40 p-4 text-sm font-medium text-muted">
          {status || type ? "No notifications match these filters." : "No notification activity yet."}
        </p>
      ) : (
        <ul className="mt-4 space-y-3" aria-live="polite">
          {activity.map((row) => (
            <li key={row.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface-panel p-4">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2">
                  <p className="font-bold text-foreground">{formatType(row.type)}</p>
                  <StatusBadge value={row.provider === "dry_run" ? "Simulated" : row.status === "sent" ? "Accepted" : row.status} />
                </div>
                <p className="mt-1 text-xs text-muted" title={row.customerName || row.customerPhone}>
                  {row.customerName || "Customer"}
                  {row.customerPhone ? ` · ${row.customerPhone}` : ""}
                  {row.scheduledFor && " · Scheduled " + local(row.scheduledFor)}
                  {row.sentAt && " · " + (row.provider === "dry_run" ? "Simulated " : "Accepted ") + local(row.sentAt)}
                  {" · "}{row.attempts} attempts
                  {row.bookingId && " · Booking #" + row.bookingId.slice(0, 8)}
                </p>
                {row.lastError && <p className="mt-1 text-xs text-muted break-words">{row.lastError}</p>}
              </div>
              {row.provider && (
                <Badge tone="neutral" className="shrink-0 font-mono text-[10px]">
                  {row.provider}
                </Badge>
              )}
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function formatType(type) {
  switch (type) {
    case "reminder_t24":
      return "24h reminder";
    case "reminder_t2h":
      return "2h reminder";
    case "review_request":
      return "Review request";
    case "wallet_credit_issued":
      return "Wallet credit issued";
    default:
      return type || "Notification";
  }
}
