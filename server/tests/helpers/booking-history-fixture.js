import { createAdminOperationsFixture, dateOffset, timeValue } from './admin-operations-fixture.js';

export async function createBookingHistoryFixture(app) {
  const scope = await createAdminOperationsFixture({ app });
  const { prisma, venue, today } = scope;
  try {
    const customer = await scope.person(null, 'customer_otp');
    const other = await scope.person(null, 'customer_otp');
    const empty = await scope.person(null, 'customer_otp');
    const court = await scope.court('History test court', { withSchedule: false });
    const statuses = [...Array(24).fill('completed'), 'cancelled', 'cancelled', 'cancelled', 'confirmed', 'walk_in'];
    const start = timeValue('09:00');
    const end = timeValue('10:00');
    const createBooking = (userId, status, index, bookingType = 'online') => {
      const slotDate = new Date(`${dateOffset(today, -index - 1)}T00:00:00.000Z`);
      return prisma.booking.create({ data: {
        userId, venueId: venue.id, slotDate, sessionStartTime: start, sessionEndTime: end,
        sessionDurationMins: 60, courtCount: 1, slotUnitCount: 1, status, bookingType,
        baseAmount: 500, totalAmount: 500,
        slots: { create: { courtId: court.id, slotDate, slotStartTime: start, slotEndTime: end, status, unitPrice: 500 } },
      } });
    };
    const bookings = [];
    for (const [index, status] of statuses.entries()) {
      // Two completed reservations share the same calendar date and start time.
      bookings.push(await createBooking(customer.user.id, status, index === 5 ? 4 : index, status === 'walk_in' ? 'walk_in' : 'online'));
    }
    const block = await createBooking(customer.user.id, 'admin_block', 45, 'admin_block');
    const otherBooking = await createBooking(other.user.id, 'completed', 46);
    const config = { prizes: [{ id: 'p1', label: 'Test prize', type: 'no_prize', probability: 1 }] };
    const mechanism = await prisma.rewardMechanism.create({ data: { venueId: venue.id, name: 'History reward', type: 'scratch_card', config } });
    const rewardBooking = bookings[22];
    await prisma.rewardInstance.create({ data: {
      userId: customer.user.id, bookingId: rewardBooking.id, mechanismId: mechanism.id, mechanismType: mechanism.type,
      configSnapshot: config, prizeType: 'no_prize', outcome: { prize_id: 'p1', label: 'Test prize', type: 'no_prize' },
      expiresAt: new Date(Date.now() + 86400000),
    } });
    await prisma.review.create({ data: { userId: customer.user.id, bookingId: bookings[23].id, venueId: venue.id, rating: 5 } });
    const sorted = bookings.toSorted((a, b) => b.slotDate - a.slotDate || a.id.localeCompare(b.id));
    return { ...scope, customer, other, empty, sorted, block, otherBooking, rewardBooking, reviewedBooking: bookings[23] };
  } catch (error) {
    await scope.cleanUp();
    throw error;
  }
}
