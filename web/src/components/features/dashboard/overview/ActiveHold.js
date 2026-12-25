'use client';

import { useEffect, useState } from "react";
import { Button } from "@/components/shared";
import { readPersistedHold } from "@/lib/holdStorage";

// The venue checkout needs the matching browser snapshot. Other devices can
// inspect payment status through the owner-checked booking details page.
export function ActiveHold({ hold }) {
  const [state, setState] = useState("check");
  useEffect(() => {
    const check = () => {
      const remaining = Date.parse(hold.expires_at) - Date.now();
      const saved = readPersistedHold(hold.venue.id);
      setState(remaining <= 0 ? "expired" :
        saved?.bookingId === hold.id && remaining > 15000 ? "resume" : "check");
    };
    check();
    const timer = setInterval(check, 1000);
    return () => clearInterval(timer);
  }, [hold]);
  if (state === "expired") return null;
  return (
    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-surface-panel p-4">
      <p className="text-sm font-semibold text-foreground">Payment pending · {hold.venue.name}</p>
      {state === "resume" ?
        <Button href={`/venues/${hold.venue.slug}/book`}>Resume checkout</Button> :
        <Button variant="secondary" href={`/booking/${hold.id}`}>Check payment</Button>}
    </div>
  );
}
