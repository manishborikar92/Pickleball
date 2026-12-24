import { Suspense } from "react";
import { redirect } from "next/navigation";
import { BookingsView } from "@/components/features/dashboard";
import { getUserBookings } from "@/lib/dal/bookings";
import { getMyRewards } from "@/lib/dal/rewards";
import { lastBookingPage, myBookingsHref, parseMyBookingsQuery } from "@/lib/schemas/my-bookings";

export const metadata = { title: "My Bookings" };

async function BookingsContent({ searchParams }) {
  const { query, invalid } = parseMyBookingsQuery(await searchParams);
  if (invalid) redirect(myBookingsHref(query));

  // Rewards are an enhancement on this page (the "Scratch card waiting" badge)
  // — a rewards read failure must never take down the bookings list.
  const [result, rewards] = await Promise.all([
    getUserBookings(query).catch(() => null),
    getMyRewards({ status: "pending" }).catch(() => []),
  ]);
  if (!result) return <BookingsView query={query} error="Could not load your bookings. Please try again." />;

  const { bookings, pagination } = result;
  const lastPage = lastBookingPage(pagination);
  if (pagination.page > lastPage) redirect(myBookingsHref({ ...query, page: lastPage }));
  // A booking can leave the filtered collection between the count and row read.
  if (pagination.page > 1 && bookings.length === 0) {
    redirect(myBookingsHref({ ...query, page: pagination.page - 1 }));
  }

  // One pending instance per booking per mechanism; surface the first pending
  // instance for each booking as its badge target.
  const pendingRewardByBooking = new Map();
  for (const reward of rewards) {
    if (reward.status === "pending" && reward.bookingId && !pendingRewardByBooking.has(reward.bookingId)) {
      pendingRewardByBooking.set(reward.bookingId, reward.id);
    }
  }

  const enriched = bookings.map((booking) => ({
    ...booking,
    pendingRewardId: pendingRewardByBooking.get(booking.id) || null,
  }));

  return <BookingsView bookings={enriched} query={query} pagination={pagination} />;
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
