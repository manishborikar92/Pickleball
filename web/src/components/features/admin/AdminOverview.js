import { Badge, Card, SectionHeader } from "@/components/shared";
import { AdminTable } from "./AdminTable";
import { StatusBadge } from "@/components/shared/Table";

export function AdminOverview({ overview }) {
  const { stats, venue, date, courts, court_grid, bookings } = overview;
  const money = new Intl.NumberFormat("en-IN", { style: "currency", currency: venue.currency });
  const gridByCourt = new Map(court_grid.map((court) => [court.court_id, court.slots]));
  const metrics = [
    { label: "Revenue Today", value: money.format(stats.revenue_today) },
    { label: "Utilization", value: stats.utilization === null ? "N/A" : `${stats.utilization}%` },
    { label: "Pending Holds", value: String(stats.pending_holds) },
    { label: "Active Courts", value: String(stats.active_courts) },
    { label: "Bookings Today", value: String(stats.booking_count) },
  ];

  return (
    <div className="space-y-6 sm:space-y-8 md:h-full md:min-h-0 md:overflow-y-auto md:pr-2">
      <div className="shrink-0">
        <SectionHeader align="left" title="Admin Command Center">
          {venue.name} · {date} · {venue.timezone}
        </SectionHeader>
      </div>

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
        {metrics.map(({ label, value }) => (
          <MetricCard key={label} label={label} value={value} />
        ))}
      </div>

      <section className="space-y-3" aria-labelledby="court-grid-heading">
        <h2 id="court-grid-heading" className="text-lg font-bold">Today&apos;s court grid</h2>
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
                <ul className="flex gap-2 overflow-x-auto pb-2">
                  {slots.map((slot) => (
                    <li key={slot.start_time} className="min-w-28 shrink-0 rounded-lg border border-line p-2 text-xs">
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

function MetricCard({ label, value }) {
  return (
    <Card className="flex flex-col justify-center p-4 sm:p-5">
      <p className="text-[10px] font-bold uppercase tracking-widest text-muted sm:text-xs">
        {label}
      </p>
      <p className="mt-2 truncate text-xl font-black tracking-tight text-accent sm:mt-3 sm:text-2xl md:text-3xl">
        {value}
      </p>
    </Card>
  );
}
