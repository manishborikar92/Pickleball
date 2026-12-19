import { withVenueCalendarLock } from '../src/modules/venues/venue-calendar-lock.js';

const time = (value) => new Date(`1970-01-01T${value}.000Z`);

async function upsertCourt(tx, { venueId, name, displayOrder, amount }) {
  // Launch positions are fixed; names and operational status are operator-managed.
  const matches = await tx.court.findMany({ where: { venueId, displayOrder } });
  if (matches.length > 1 || matches[0]?.deletedAt) {
    throw new Error(`Review the existing courts at display order ${displayOrder} before seeding the venue.`);
  }
  let court = matches[0];
  if (!court) {
    // Earlier installations may have a launch court with the default position.
    // Only adopt a uniquely identifiable, unassigned legacy court.
    const legacy = await tx.court.findMany({ where: { venueId, name } });
    if (legacy.length > 1 || (legacy[0] && (legacy[0].deletedAt || legacy[0].displayOrder !== 0))) {
      throw new Error(`Review the existing courts named ${name} before seeding display order ${displayOrder}.`);
    }
    court = legacy[0]
      ? await tx.court.update({ where: { id: legacy[0].id }, data: { displayOrder } })
      : await tx.court.create({
        data: { venueId, name, surfaceType: 'Pro Cushion', environment: 'outdoor', status: 'active', displayOrder },
      });
  }
  await tx.basePrice.upsert({
    where: { courtId: court.id }, update: { amount }, create: { courtId: court.id, amount },
  });
  return court;
}

export async function seedVenueCourts(db, venueId) {
  await withVenueCalendarLock({ db, venueId, edit: true }, async (tx) => {
    const courts = [
      await upsertCourt(tx, { venueId, name: 'Court 1', displayOrder: 1, amount: 500 }),
      await upsertCourt(tx, { venueId, name: 'Court 2', displayOrder: 2, amount: 550 }),
    ];
    const existing = await tx.schedule.findMany({ where: { venueId }, select: { courtId: true } });
    const scheduledCourts = new Set(existing.map(({ courtId }) => courtId));
    await tx.schedule.createMany({ data: courts.filter((court) => !scheduledCourts.has(court.id)).map((court) => ({
      venueId, courtId: court.id, dayOfWeek: [0, 1, 2, 3, 4, 5, 6],
      openTime: time('07:00:00'), closeTime: time('23:59:00'), slotDurationMins: 60, isActive: true,
    })) });
  });
}
