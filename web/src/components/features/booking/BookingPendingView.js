"use client";

import { useRouter } from "next/navigation";
import { Button, Card } from "@/components/shared";
import { Loader2 } from "lucide-react";
import { useBookingStatusPoll } from "@/hooks/useBookingStatusPoll";
import { VENUE } from "@/config/venue.config";

export function BookingPendingView({ bookingId, booking }) {
  const router = useRouter();
  const { message, refresh } = useBookingStatusPoll({ bookingId, showFailed: true, onComplete: () => router.refresh() });
  const venueSlug = booking?.venue?.slug || VENUE.slug;

  return (
    <div className="flex items-center justify-center px-4 py-16 sm:py-24 w-full">
      <Card className="w-full max-w-lg p-8 text-center">
        <div className="mx-auto mb-6 flex h-20 w-20 items-center justify-center rounded-full bg-accent/10">
          <Loader2 className={`h-10 w-10 text-accent ${message ? "" : "motion-safe:animate-spin"}`} aria-hidden="true" />
        </div>
        <h1 className="mb-2 text-2xl font-bold text-foreground">{message ? "Still Processing" : "Processing Payment"}</h1>
        <p className="mb-6 text-sm text-muted" role="status">
          {message || "Please wait while we verify your transaction status."}
        </p>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:justify-center">
          <Button onClick={refresh}>Check Status</Button>
          <Button href={`/venues/${venueSlug}/book`} variant="secondary">Booking Calendar</Button>
          <Button href="/dashboard/bookings" variant="secondary">My Bookings</Button>
        </div>
      </Card>
    </div>
  );
}
