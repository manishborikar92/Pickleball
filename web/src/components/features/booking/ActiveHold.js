'use client';

import { Button } from "@/components/shared";
import { formatTime12Hour } from "@/lib/formatters";
import { useCountdown } from "@/hooks/useCountdown";

export function ActiveHold({ hold }) {
  const { isExpired } = useCountdown(hold.expires_at);
  if (isExpired) return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface-panel p-4">
      <div>
        <p className="text-sm font-semibold text-foreground">Payment pending · {hold.venue.name}</p>
        <p className="mt-1 text-xs text-muted">
          {hold.court_names?.length ? `${hold.court_names.join(", ")} · ` : ""}
          {hold.slot_date} · {formatTime12Hour(hold.session_start_time)}–{formatTime12Hour(hold.session_end_time)}
        </p>
      </div>
      <Button href={`/booking/${hold.id}`} prefetch={false}>Resume checkout</Button>
    </div>
  );
}
