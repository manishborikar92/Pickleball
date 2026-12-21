export const launchCourts = [
  { name: 'Court 1', displayOrder: 1, amount: 500, surfaceType: 'Pro Cushion', environment: 'outdoor', status: 'active' },
  { name: 'Court 2', displayOrder: 2, amount: 550, surfaceType: 'Pro Cushion', environment: 'outdoor', status: 'active' },
];

export const launchSchedule = {
  dayOfWeek: [0, 1, 2, 3, 4, 5, 6],
  openTime: new Date('1970-01-01T07:00:00.000Z'),
  closeTime: new Date('1970-01-01T23:59:00.000Z'),
  slotDurationMins: 60,
  isActive: true,
};

export async function seedVenueCourts(tx, venueId) {
  for (const { amount, ...data } of launchCourts) {
    const court = await tx.court.create({ data: { ...data, venueId } });
    await tx.basePrice.create({ data: { courtId: court.id, amount } });
    await tx.schedule.create({ data: { venueId, courtId: court.id, ...launchSchedule } });
  }
}
