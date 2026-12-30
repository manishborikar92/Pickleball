const scheduleAccess = "Managers and Super Admins with schedule editing at this venue.";
const pricingAccess = "Managers and Super Admins with pricing access at this venue.";

export const venue = {
  hours: {
    purpose: "Set the recurring operating window and reservation intervals for each court.",
    access: scheduleAccess,
    steps: [
      "Open Schedule and choose Weekly hours. Check the venue time zone and booking rollover shown above the tabs.",
      "Select Add operating hours and choose a court, or select Edit hours on an existing template.",
      "Choose weekdays, opening and closing times and slot duration. Check Active template to apply the hours.",
      "Choose Save operating hours. To deactivate an existing template, edit it, clear Active template and save. Cancel closes the editor.",
    ],
    fields: [
      ["Court", "Required on creation. An existing template stays with its original court."],
      ["Weekdays", "Select at least one. New templates start with every day selected. Two active templates for one court cannot cover the same day."],
      ["Opens at and Closes at", "Use venue-local times on the same day. Closing must follow opening. Active hours must fit at least one full slot."],
      ["Slot duration", "Choose 30, 60, 90 or 120 minutes. The default is 60 minutes. A partial interval at closing is omitted."],
    ],
    note: "If a change would displace a booked session or live hold, check the reported interval. For a stale edit, use Reload latest schedule before reapplying the change.",
  },
  exceptions: {
    purpose: "Change operating hours or close one court or all courts for a single date.",
    access: scheduleAccess,
    steps: [
      "Open Date exceptions. From defaults to today at the venue. Set the dates and court, then choose Filter exceptions. Choose All dates to clear the date range and keep the court selection.",
      "Select Add exception. Choose the date, which courts it applies to and what changes. Enter times when needed and add an optional internal note.",
      "Review the date, scope and effect before choosing Save exception. Use Edit exception to change an entry for today or later.",
      "Choose Delete exception and check the date, scope and effect before confirming. The remaining schedule applies after deletion. Past entries are read-only.",
    ],
    fields: [
      ["Close for the day", "Closes the entire day. An all-courts closure overrides court-specific hours."],
      ["Change operating hours", "Enter Opens at and Closes at. Court-specific hours take precedence over general modified hours. The weekly slot duration applies, or 60 minutes without a template. Leave enough time for a full slot on at least one affected court. After a venue-wide save, the editor names any affected courts that cannot fit a full slot."],
      ["Close for part of the day", "Enter Start time and End time. Every slot that overlaps the interval becomes unavailable."],
      ["From, Through and Court", "Both dates are inclusive. Select a court to see entries assigned to it. All courts includes venue-wide exceptions."],
      ["Internal note", "Optional, up to 500 characters. Visible to operators with schedule access."],
    ],
    note: "A date and scope can have one hours override and non-overlapping timed closures. If a booking or hold prevents a change, check the reported court and interval. If another operator edited the exception, choose Review latest exception. Compare the latest values with your draft before applying your changes and saving again.",
  },
  courts: {
    purpose: "Update a court’s name or surface and control whether it accepts new reservations.",
    access: "Super Admins with court management at the launch venue.",
    steps: [
      "Open Courts. Review the Active and Offline counts. Sort by court, surface, environment or status. Use Show all courts if you arrived from Active Courts.",
      "Select Edit on the court. Change the name, surface or status. Environment is displayed for reference.",
      "Choose Save changes or Cancel. A successful save closes the editor and displays Court details saved. A court moved out of Active disappears from the active-only list.",
      "To reopen it, edit the court and select Active. Existing schedules and date exceptions apply again.",
    ],
    fields: [
      ["Court name", "Required, up to 100 characters."],
      ["Surface type", "Optional, up to 50 characters. Clear the field to remove it."],
      ["Operational status", "Active allows eligible reservations. Offline prevents new holds and walk-ins until reactivation. Use Date exceptions for a closure on a specific date."],
      ["Court operations", "Weekly hours and Date exceptions change the calendar. These links depend on your permissions."],
    ],
    note: "An unended customer booking or live hold can prevent closure. Check the conflicting date and time. For a concurrent change, choose Reload court details and re-enter your edits.",
  },
  rates: {
    purpose: "Set the price per court slot and preview the effect of active adjustments.",
    access: pricingAccess,
    steps: [
      "Open Base rates. Choose Edit rate or Set rate beside the court.",
      "Enter the amount in rupees per slot and choose Save rate. For a stale edit, reload the latest rates and review the change.",
      "Choose a court, date and venue-local start time. Select Preview price to see matching adjustments and tax.",
    ],
    fields: [
      ["₹ per slot", "Enter ₹0.01 to ₹99,999,999.99 with at most two decimals. A change in slot duration leaves the rate unchanged."],
      ["Missing or invalid rate", "Set a valid amount before activating the court. A missing or invalid rate on an available slot prevents the venue from returning availability for that date."],
      ["Effective price", "The price after adjustments and before coupon and tax. The preview includes tax separately and works outside booking hours."],
    ],
    note: "Changes apply to new quotes. Existing holds keep their quoted amounts subject to coupon eligibility.",
  },
  rules: {
    purpose: "Adjust the price of matching slots by court, environment, day or time.",
    access: pricingAccess,
    steps: [
      "Open Price adjustments. Choose Add adjustment or Edit. Enter a name, choose Increase or Reduce and enter a positive amount in rupees or percent.",
      "Choose All courts or one court. Set Every day or Selected weekdays. Add a time window when needed.",
      "Open More options to set the environment or priority. Choose Save adjustment or Save as inactive. A new adjustment is active by default. Editing an inactive adjustment keeps it inactive.",
      "Use Activate or Deactivate to change whether a rule applies. Use Previous and Next for additional pages.",
      "To remove a rule permanently, choose Delete rule. Review the amount, court and schedule, then confirm or cancel. If the rule changed, review the refreshed list before confirming again.",
    ],
    fields: [
      ["Amount", "Use up to two decimal places. A percentage reduction can be at most 100%. A fixed adjustment applies once per slot."],
      ["Schedule", "Every day applies all week. For Selected weekdays, choose at least one. Without a time window, the adjustment applies all day."],
      ["Timed discount", "A reduction with a time window repeats on matching days with no calendar expiry. The start is included and the end is excluded. The end can be 24:00."],
      ["More options", "Choose Any environment, Indoor or Outdoor. Higher priorities run first. Enter a whole number from −32,768 to 32,767. The default is zero."],
    ],
    note: "For a ₹500 slot, a 10% increase followed by a ₹50 reduction gives ₹500 before coupons and tax. Edits and deletions affect new quotes. Existing bookings and holds retain their amounts. Coupon eligibility is checked again at confirmation.",
  },
  coupons: {
    purpose: "Offer a venue discount with optional dates and redemption limits.",
    access: pricingAccess,
    steps: [
      "Open Coupons. Choose Add coupon or Edit. Enter the code, discount and use limits.",
      "Set the optional local validity dates and Active checkbox. Choose Save coupon or Cancel.",
      "Review the row and its state. Use Activate or Deactivate to change availability. Use Previous and Next to browse the list.",
      "If the code already exists, choose a unique code. If another operator edited it, select Reload latest pricing before retrying.",
    ],
    fields: [
      ["Coupon code", "Use 3–50 letters, digits, hyphens or underscores. The app trims and capitalizes the code."],
      ["Discount type and value", "Percentage allows up to 100%. Flat amount is capped at the subtotal. Enter a positive value with up to two decimals."],
      ["Total use limit", "Leave blank for unlimited total redemptions or enter a positive whole number up to 2,147,483,647."],
      ["Use limit per phone", "Required, from 1 to 32,767. The default is 1. Prior uses by the same identity also count after a phone change."],
      ["Valid from and Valid until", "Blank means immediate availability or no expiry. If both are present, the end must follow the start."],
      ["Active", "Checked by default. A future start shows Scheduled. A passed end shows Expired. Clearing Active shows Inactive."],
    ],
    note: "A quote or hold does not reserve a coupon use. Confirmation checks validity and limits again. The first successful confirmation takes the last available use.",
  },
};
