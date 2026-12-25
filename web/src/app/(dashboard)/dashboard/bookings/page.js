import { Suspense } from "react";
import { redirect } from "next/navigation";
import { BookingsView } from "@/components/features/dashboard";
import { getUserBookings } from "@/lib/dal/bookings";
import { lastBookingPage, myBookingsHref, parseMyBookingsQuery } from "@/lib/schemas/my-bookings";

export const metadata = { title: "My Bookings" };

async function BookingsContent({ searchParams }) {
  const { query, invalid } = parseMyBookingsQuery(await searchParams);
  if (invalid) redirect(myBookingsHref(query));

  const result = await getUserBookings(query).catch(() => null);
  if (!result) return <BookingsView query={query} error="Could not load your bookings. Please try again." />;

  const { bookings, pagination } = result;
  const lastPage = lastBookingPage(pagination);
  if (pagination.page > lastPage) redirect(myBookingsHref({ ...query, page: lastPage }));
  // A booking can leave the filtered collection between the count and row read.
  if (pagination.page > 1 && bookings.length === 0) {
    redirect(myBookingsHref({ ...query, page: pagination.page - 1 }));
  }

  return <BookingsView bookings={bookings} query={query} pagination={pagination} />;
}

function BookingsSkeleton() {
  return (
    <div className="space-y-4 animate-pulse" role="status" aria-label="Loading bookings">
      <div className="h-10 w-48 rounded-lg bg-surface-panel" />
      <div className="h-64 rounded-xl bg-surface-panel" />
    </div>
  );
}

export default function MyBookingsPage({ searchParams }) {
  return (
    <Suspense fallback={<BookingsSkeleton />}>
      <BookingsContent searchParams={searchParams} />
    </Suspense>
  );
}
