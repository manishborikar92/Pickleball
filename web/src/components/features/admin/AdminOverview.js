import { Metric } from "@/components/shared/Metric";
import { Button } from "@/components/shared";
import { Banknote, ChartPie, Timer, Grid2X2, CalendarCheck } from "lucide-react";
import { Badge, Card, SectionHeader } from "@/components/shared";
import { AdminTable } from "./AdminTable";
import { StatusBadge } from "@/components/shared/Table";

export function AdminOverview({ overview, operational, permissions }) {
  const { stats, venue, date, courts, court_grid, bookings } = overview;
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: venue.currency });
  const gridByCourt = new Map(court_grid.map((court) => [court.court_id, court.slots]));
  const metrics = [
    { icon: Banknote, label: "Revenue Today", value: money.format(stats.revenue_today) },
    { icon: ChartPie, label: "Utilization", value: stats.utilization === null ? "N/A" : `${stats.utilization}%` },
    { icon: Timer, href: "/admin/bookings?group=live_holds", label: "Pending Holds", value: String(stats.pending_holds) },
    { icon: Grid2X2, href: permissions.includes("manage_courts") ? "/admin/courts?status=active" : undefined, label: "Active Courts", value: String(stats.active_courts) },
    { icon: CalendarCheck, href: `/admin/bookings?group=booked_sessions&from=${date}&to=${date}`, label: "Bookings Today", value: String(stats.booking_count) },
  ];

  return (
    <div className="space-y-6 sm:space-y-8 md:h-full md:min-h-0 md:overflow-y-auto md:pr-2">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <SectionHeader align="left" title="Admin Command Center">
          {venue.name} · {date} · {venue.timezone} · Updated {new Date(overview.as_of).toLocaleTimeString("en-GB", { timeZone: venue.timezone, hour: "2-digit", minute: "2-digit" })}
        </SectionHeader>
        {operational && <nav aria-label="Quick actions" className="horizontal-nav gap-2">
          {permissions.includes("walk_in_entry") && <Button href="/admin/bookings?tab=walk-in">Walk-in booking</Button>}
          <Button variant="secondary" href="/admin/bookings?tab=blocks">Court blocks</Button>
          <Button variant="secondary" href="/admin/rewards?tab=redeem">Redeem voucher</Button>
        </nav>}
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
        {metrics.map(({ label, value, icon, href }) => (
          <Metric icon={icon} href={operational ? href : undefined} key={label} label={label} value={value} />
        ))}
      </div>

      <section className="space-y-3" aria-labelledby="court-grid-heading">
        <h2 id="court-grid-heading" className="text-lg font-bold">Today&apos;s court grid</h2>
        <p className="text-sm text-muted">Blocked slots include court blocks and timed closures. Utilization measures customer bookings against operating hours.</p>
        {!courts.length && <Card className="p-4 text-sm text-muted">No courts are registered at this venue.</Card>}
        {courts.map((court) => {
          const slots = gridByCourt.get(court.id) || [];
          return (
            <Card key={court.id} className="space-y-3 p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-bold">{court.name}</h3>
                <StatusBadge value={court.status} />
              </div>
              {slots.length ? (
                <ul aria-label={court.name + " time slots"} tabIndex={0} className="flex gap-2 overflow-x-auto pb-2">
                  {slots.map((slot) => (
                    <li key={slot.start_time} className="min-w-28 shrink-0 rounded-lg border border-line bg-surface-soft p-3 text-xs">
                      <p className="mb-1 font-medium">{slot.start_time}–{slot.end_time}</p>
                      <Badge tone={slot.status === "booked" ? "accent" : slot.status === "blocked" ? "danger" : "neutral"} className="uppercase">
                        {slot.status}
                      </Badge>
                    </li>
                  ))}
                </ul>
              ) : <p className="text-sm text-muted">{court.status === "active" ? "No operating slots today." : "Court unavailable."}</p>}
            </Card>
          );
        })}
      </section>
      <div className="min-w-0 space-y-3">
        <h2 className="text-lg font-bold">Today&apos;s Activity</h2>
        <AdminTable title="Today's Activity" rows={bookings} currency={venue.currency} />
      </div>
    </div>
  );
}
