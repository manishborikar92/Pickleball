const bookingAccess = "Staff, Managers and Super Admins with booking management access at this venue.";

export const bookings = {
  overview: {
    purpose: "Check the day’s revenue, court use and reservations from one venue-local snapshot.",
    access: bookingAccess,
    steps: [
      "Check the venue, date, time zone and Updated time. Refresh to see a new snapshot.",
      "Open Pending Holds or Bookings Today to inspect the matching list. Shortcuts appear when the overview covers the launch venue and you have the required access.",
      "Scroll through Today’s court grid to check each interval. Booked means a customer reservation. Pending means a payment hold. Blocked means a court block or timed closure. Available and Past mark unused intervals.",
      "In Today’s Activity, search by player, filter by court or status, sort the columns and page through results. Rows show the booking ID, courts, time, status and total. A court block has no price.",
    ],
    fields: [
      ["Revenue Today", "Successful Razorpay captures today plus cash recorded today, less processed refunds on those captures. Wallet spending is excluded."],
      ["Utilization", "Customer minutes divided by operating minutes across active courts. Confirmed, walk-in and completed sessions count. Closures reduce capacity. Blocks and holds add no customer minutes."],
      ["Pending Holds", "Unexpired payment holds across all dates."],
      ["Active Courts", "Courts available for scheduling, subject to their calendar and reservations."],
      ["Bookings Today", "Confirmed, walk-in and completed bookings for today’s session date. Each booking counts once."],
    ],
    note: "N/A means there are no operating minutes. A zero percentage means capacity exists but no customer minutes were booked. If the overview fails, use Try Again.",
  },
  bookings: {
    purpose: "Find customer bookings, payment holds and court blocks by date, court and state.",
    access: bookingAccess,
    steps: [
      "Open Bookings and choose Booking list. Select a group under Show.",
      "Set From and Through for an inclusive date range. Leave either blank for an open end. Choose a court or All courts.",
      "Choose Type and Status where applicable. Changing the group or type clears incompatible choices.",
      "Select Filter bookings. Use Previous and Next to page through matches. Clear filters returns to Customer bookings.",
      "Check the player, short ID, notes, courts, date and time, status and total. Select Court blocks on a block row to inspect that day’s blocks.",
    ],
    fields: [
      ["Customer bookings", "Default group. Includes online and walk-in records, including cancellations and expired holds."],
      ["Booked sessions", "Confirmed, walk-in and completed reservations."],
      ["Live holds", "Online payment holds that have yet to expire. The status is fixed."],
      ["All records", "Includes customer bookings and administrative blocks."],
      ["Type and Status", "Online allows Payment hold, confirmed, completed, cancelled and expired. Walk-in allows walk-in, completed and cancelled. Court block allows court block and cancelled."],
    ],
    note: "If the result is empty, check the dates and group first. The Overview shortcuts can apply filters when opening this page.",
  },
  cancellation: {
    purpose: "Cancel an upcoming session on behalf of the venue and return the eligible settlement to the customer’s wallet.",
    access: "Managers and Super Admins need booking management at the venue and credit authority at every venue associated with the customer’s bookings or credits.",
    steps: [
      "Find the confirmed online or walk-in booking. Check the player, court and local start time. Select Cancel booking before the session starts.",
      "Review the displayed Wallet credit and enter a Cancellation reason of up to 500 characters. Choose Keep booking to exit without cancelling.",
      "Choose Confirm cancellation. Check the result and inform the customer through support.",
    ],
    fields: [
      ["Wallet credit", "The recorded settlement includes applied wallet funds and deducts processed refunds. A zero credit creates no wallet entry."],
      ["Missing action", "Check the start time, status, settlement and authority. A pending refund or inconsistent payment can prevent cancellation."],
      ["After cancellation", "The booking and its slots become cancelled. Pending booking notifications are voided. Existing rewards and coupon usage remain on record."],
    ],
    note: "The credit goes to the wallet. If the result is unclear, check the booking and wallet before retrying. An identical retry in the same dialog reuses the submission key.",
  },
  "walk-in": {
    purpose: "Reserve a court for a player at the counter and record the cash payment.",
    access: "Staff, Managers and Super Admins with walk-in entry at this venue.",
    steps: [
      "Open Walk-in booking. Date is fixed to today at the venue. Choose one to eight courts.",
      "Select Start time and End time. The first available end is selected automatically. Choose up to 12 consecutive slots shared by all selected courts.",
      "Enter Player name and Player mobile number. Add a Promo code or Booking notes if needed. Choose Review cash total.",
      "Check Cash due and any promo discount. Enter the exact Cash received, including paise. Select Record walk-in and cash.",
      "Wait for the success message. The booking and payment are recorded together. Eligible rewards and notifications are created during confirmation.",
    ],
    fields: [
      ["Courts and times", "All courts must share the same slot boundaries. An ongoing slot can still qualify until it ends."],
      ["Player details", "Enter a name of at least two characters and a 10-digit Indian mobile number beginning with 6, 7, 8 or 9. The +91 prefix is optional."],
      ["Promo code", "Optional. Eligibility and use limits are checked again at confirmation."],
      ["Booking notes", "Optional. Up to 500 characters appear with the booking."],
      ["Refresh slots and Cancel", "Refresh clears the selected times and quote. Cancel exits the form."],
    ],
    note: "If another booking takes the slot, select a new interval. If the price changes, review the updated quote and confirm the cash again.",
  },
  blocks: {
    purpose: "Reserve selected free intervals for venue use, such as an event or a short maintenance visit.",
    access: bookingAccess,
    steps: [
      "Open Court blocks and select Block court slots. Choose today or a later date in the venue time zone.",
      "Select up to eight courts and a shared Start time and End time. Choose up to 12 consecutive slots that have yet to start. Use Refresh slots to reload availability.",
      "Enter a Reason of up to 500 characters. Choose Confirm block to create a zero-value reservation, or Cancel to close the form.",
      "To release a block, find the row and choose Release block. Check the interval and reason. Choose Confirm release or Keep block.",
    ],
    fields: [
      ["Active and upcoming", "Unreleased blocks whose session has yet to end. Release is available until the end time."],
      ["Released", "Blocks cancelled through release. The original reservation remains in history."],
      ["Past", "Ended blocks that were never released."],
      ["All blocks", "Every block. Use From, Through and Court with Filter blocks. Clear filters restores the default group."],
    ],
    note: "Release reopens eligible unstarted slots under the current calendar. For a closure that changes operating hours, use a date exception if available.",
  },
};
