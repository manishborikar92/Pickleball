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
    purpose: "Change operating hours or close a court for a single date.",
    access: scheduleAccess,
    steps: [
      "Open Date exceptions. Use From, Through and Court with Filter exceptions. The default range begins today. All dates includes history and retains the court filter.",
      "Select Add exception. Choose Date, a court or All courts, and an Exception type. Fill in the applicable times and an optional Reason.",
      "Choose Save exception. Use Edit exception to change a current or future entry. Cancel discards the form.",
      "Choose Delete exception and check the date and scope. Confirm deletion restores the remaining schedule. Past entries are read-only.",
    ],
    fields: [
      ["Full-day closure", "Closes the entire day. An all-courts closure overrides court-specific hours."],
      ["Modified operating hours", "Enter Opens at and Closes at. Court-specific hours take precedence over general modified hours. The weekly slot duration applies, or 60 minutes without a template."],
      ["Timed closure", "Enter Start time and End time. Every slot that overlaps the interval is removed."],
      ["Court and dates", "The date range is inclusive. A court filter matches entries assigned to that court. Select All courts to include venue-wide exceptions."],
      ["Reason", "Optional, up to 500 characters."],
    ],
    note: "A date and scope can have one hours override and non-overlapping timed closures. Changes cannot displace protected reservations. Review conflicts or use Reload latest schedule for a stale edit.",
  },
  courts: {
    purpose: "Update a court’s name or surface and control whether it accepts new reservations.",
    access: "Super Admins with court management at the launch venue.",
    steps: [
      "Open Courts. Review the Active, Maintenance and Offline counts. Sort by court, surface, environment or status. Use Show all courts if you arrived from Active Courts.",
      "Select Edit on the court. Change the name, surface or status. Environment is displayed for reference.",
      "Choose Save changes or Cancel. A court moved out of Active disappears from the active-only list.",
      "To reopen it, edit the court and select Active. Existing schedules and blocks apply again.",
    ],
    fields: [
      ["Court name", "Required, up to 100 characters."],
      ["Surface type", "Optional, up to 50 characters. Clear the field to remove it."],
      ["Operational status", "Active allows eligible reservations. Maintenance and Offline both prevent new holds, walk-ins and blocks until reactivation."],
      ["Court operations", "Weekly hours and Date exceptions change the calendar. Block specific slots reserves individual intervals. These links depend on your permissions."],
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
      "Open Price adjustments. Choose Add pricing rule or Edit. Enter a Rule name and select a Rule type.",
      "Set the court, priority, adjustment and applicable times or weekdays. Check Active to apply the rule.",
      "Choose Save pricing rule or Cancel. Use Activate or Deactivate on the saved row. Use Previous and Next for additional pages.",
      "Check a new quote. For a stale edit, choose Reload latest pricing and review the saved rule before trying again.",
    ],
    fields: [
      ["Time modifier", "Choose at least one weekday or a time window."],
      ["Court modifier", "Choose a court or All courts. Court environment can be Any environment, Indoor or Outdoor."],
      ["Timed discount", "Enter a negative adjustment and a time window. It repeats on matching weekdays with no calendar expiry."],
      ["Priority", "Higher numbers run first. Use an integer from −32,768 to 32,767. Matching adjustments apply in sequence."],
      ["Adjustment type and value", "Use Percentage or Flat amount. Positive values raise prices and negative values reduce them. Use a nonzero amount with up to two decimals. Percentage reductions stop at −100%."],
      ["Start time and End time", "Enter both or leave both blank where allowed. Use 24-hour time. The end must follow the start and may be 24:00. The slot start determines whether it matches."],
      ["Weekdays", "Leave blank for every day. The name can contain up to 255 characters. New rules start active with priority zero."],
    ],
    note: "For a ₹500 slot, a 10% increase followed by a ₹50 reduction gives ₹500 before coupons and tax. Changes apply to new quotes. Existing holds keep their quoted amounts subject to coupon eligibility.",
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
