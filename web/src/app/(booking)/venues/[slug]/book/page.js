import { Suspense } from "react";
import { connection } from "next/server";
import { BookingClient } from "@/components/features/booking";
import { getLiveVenue, getVenue } from "@/lib/dal/venues";
import { getAvailabilitySnapshot } from "@/lib/dal/availability";
import { getWallet } from "@/lib/dal/wallet";
import { verifySession } from "@/lib/dal/session";
import { readAccount } from "@/lib/dal/account";
import { JsonLd } from "@/components/seo";
import { getPageMetadata } from "@/config/metadata.config";
import { getTodayDateString, buildDateWindow } from "@/lib/bookingEngine";

export async function generateMetadata({ params }) {
  const { slug } = await params;
  const venue = await getVenue(slug);

  const name = venue.name || "Besa, Nagpur";
  const brandName = venue.brandName || "Baseline Arena";

  return getPageMetadata({
    title: `Book Court at ${name} | ${brandName}`,
    description: `Select live pickleball court slots and complete secure checkout at ${brandName} in ${name}.`,
    path: `/venues/${slug}/book`,
  });
}

async function loadBookingCalendar(venue, paramDate) {
  const todayDate = getTodayDateString(venue.timezone);

  // Validate paramDate against venue's advance booking days window
  let requestedDate = todayDate;
  if (paramDate && typeof paramDate === "string" && /^\d{4}-\d{2}-\d{2}$/.test(paramDate)) {
    const dates = buildDateWindow({
      startDate: todayDate,
      advanceBookingDays: venue.advanceBookingDays + 1,
    });
    if (dates.some((d) => d.iso === paramDate)) {
      requestedDate = paramDate;
    }
  }

  const availability = await getAvailabilitySnapshot({ venueId: venue.id, date: requestedDate }).catch((error) => {
    if (requestedDate === todayDate || error.code !== "DATE_OUTSIDE_BOOKING_WINDOW") throw error;
    return getAvailabilitySnapshot({ venueId: venue.id, date: todayDate });
  });
  return { venue, todayDate, availability };
}

export default async function BookPage({ params, searchParams }) {
  await connection();
  const { slug } = await params;
  const { date: paramDate } = (await searchParams) || {};
  const [liveVenue, session] = await Promise.all([getLiveVenue(slug), verifySession()]);
  const [calendar, wallet, holdResponse] = await Promise.all([
    loadBookingCalendar(liveVenue, paramDate),
    // Wallet credits are applied at checkout; fetch the balance for signed-in
    // customers so the summary can show the UPI-vs-wallet split up front. Anonymous
    // users (or a failed read) simply get no wallet line. verifySession() is
    // request-cached, so getWallet() reuses the same /users/me round-trip.
    session?.user ? getWallet().catch(() => null) : Promise.resolve(null),
    session?.user.onboarded
      ? readAccount("active-holds").catch(() => null)
      : Promise.resolve(null),
  ]);
  const { venue, todayDate, availability } = calendar;
  const walletBalance = wallet?.balance ?? 0;
  const activeHolds = holdResponse?.data?.filter((hold) => hold.venue.id === venue.id) ?? [];

  const locationSchema = {
    "@context": "https://schema.org",
    "@type": "SportsActivityLocation",
    // Canonical venue entity id — shared with the landing page node so both
    // describe one entity with consistent values (LO-6).
    "@id": "https://baselinearena.in/#venue",
    "name": `${venue.brandName} ${venue.name}`,
    "image": [
      "https://baselinearena.in/court-1.png",
      "https://baselinearena.in/court-2.png",
      "https://baselinearena.in/court-3.png",
    ],
    "priceRange": "₹₹",
    "telephone": venue.phone,
    "email": venue.email,
    "address": {
      "@type": "PostalAddress",
      "streetAddress": venue.address,
      "addressLocality": venue.city,
      "addressRegion": "Maharashtra",
      "postalCode": "440037",
      "addressCountry": "IN",
    },
    ...(venue.location && { "geo": {
      "@type": "GeoCoordinates",
      "latitude": venue.location.lat,
      "longitude": venue.location.lng,
    } }),
    "url": `https://baselinearena.in/venues/${slug}/book`,
    "openingHoursSpecification": {
      "@type": "OpeningHoursSpecification",
      "dayOfWeek": [
        "Monday",
        "Tuesday",
        "Wednesday",
        "Thursday",
        "Friday",
        "Saturday",
        "Sunday",
      ],
      "opens": "07:00",
      "closes": "00:00",
    },
  };

  return (
    <>
      <JsonLd data={locationSchema} />
      <Suspense fallback={null}>
        <BookingClient
          key={venue.id}
          venue={venue}
          availability={availability}
          todayDate={availability.bookingWindow?.today || todayDate}
          lastBookableDate={availability.bookingWindow?.last_bookable_date}
          session={session}
          walletBalance={walletBalance}
          activeHolds={activeHolds}
        />
      </Suspense>
    </>
  );
}
