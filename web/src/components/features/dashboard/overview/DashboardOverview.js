import { ActiveHold } from "@/components/features/booking/ActiveHold";
import Link from "next/link";
import { CalendarCheck, ChevronRight, Gift, History, Wallet } from "lucide-react";
import { Button, Card, SectionHeader } from "@/components/shared";
import { Metric } from "@/components/shared/Metric";
import { DateTime, StatusBadge } from "@/components/shared/Table";
import { normalizeBooking } from "@/lib/normalizers";
import { formatCurrency } from "@/lib/bookingEngine";
import { VENUE } from "@/config/venue.config";

export function DashboardOverview({ overview, name }) {
  const upcoming = overview.upcoming_bookings.map(row => normalizeBooking(row));
  const recent = overview.recent_bookings.map(row => normalizeBooking(row));
  const next = upcoming[0];
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <SectionHeader align="left" title={`Welcome back, ${name}`}>Your reservations, credits and rewards</SectionHeader>
        <Button href={`/venues/${VENUE.slug}/book`}>Book a court</Button>
      </div>
      {overview.active_holds.map(hold => <ActiveHold key={hold.id} hold={hold} />)}
      <Card className="flex flex-wrap items-center justify-between gap-5 p-6">
        <div className="space-y-2">
          <p className="text-xs font-bold uppercase tracking-widest text-accent">Next session</p>
          {next ? <>
            <h2 className="text-xl font-semibold">{next.courtNames.join(", ")} · {next.venueName}</h2>
            <DateTime date={next.slotDate} time={next.time} />
          </> : <h2 className="font-semibold">No upcoming reservations</h2>}
        </div>
        {next && <Button variant="secondary" href={`/booking/${next.id}`}>View booking <ChevronRight size={15} /></Button>}
      </Card>
      <div className="grid grid-cols-2 gap-3 xl:grid-cols-4">
        <Metric icon={CalendarCheck} label="Upcoming" value={overview.upcoming_count} href="/dashboard/bookings?group=upcoming" />
        <Metric icon={History} label="Completed" value={overview.completed_count} href="/dashboard/bookings?status=completed" />
        <Metric icon={Wallet} label="Wallet balance" value={formatCurrency(overview.wallet_balance)} href="/dashboard/wallet" />
        <Metric icon={Gift} label="Waiting to reveal" value={overview.pending_reward_count} href="/dashboard/rewards?status=pending" />
      </div>
      <Card>
        <div className="flex items-center justify-between gap-4 p-5">
          <h2 className="font-semibold">Recent bookings</h2>
          <Link className="text-sm font-semibold text-accent" href="/dashboard/bookings">View all</Link>
        </div>
        {!recent.length && <p className="p-5 text-sm text-muted">Your first booking will appear here.</p>}
        {recent.map(row => (
          <Link key={row.id} href={`/booking/${row.id}`} className="flex flex-wrap items-center gap-3 border-t border-line p-5 hover:bg-surface-soft">
            <div className="min-w-0 flex-1 basis-48">
              <p className="font-semibold">{row.courtNames.join(", ")} · {row.venueName}</p>
              <DateTime date={row.slotDate} time={row.time} />
            </div>
            <StatusBadge value={row.status} /><ChevronRight size={16} aria-hidden="true" />
          </Link>
        ))}
      </Card>
    </div>
  );
}
