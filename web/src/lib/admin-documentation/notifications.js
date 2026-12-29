export const notifications = {
  activity: {
    purpose: "Check whether a WhatsApp notification was scheduled, attempted, accepted or skipped.",
    access: "Staff, Managers and Super Admins with booking management at this venue.",
    steps: [
      "Open Notifications and review Recent Notification Activity. Status totals cover the whole venue, even with filters applied.",
      "Choose Status and Type. Select Filter activity. Use Previous and Next to browse the results, or Clear filters to see all activity.",
      "Check the customer, schedule, dispatch time, attempts, provider, booking reference and any error. Wallet credits can appear without a booking reference.",
    ],
    fields: [
      ["Type", "Choose 24h reminder, 2h reminder, Review request or Wallet credit issued."],
      ["Scheduled and sending", "The notification is waiting for its due time or an active dispatch attempt."],
      ["Sent", "Accepted means the provider accepted the request. Simulated means a dry run completed without contacting WhatsApp. Neither confirms that a customer read the message."],
      ["Failed", "Review the error and attempts. The dispatcher handles eligible retries automatically. Escalate unresolved failures to support."],
      ["Cancelled and skipped", "A cancelled booking can void a scheduled notification. A skipped message has become inapplicable, such as a reminder after the session ended."],
    ],
    note: "If no rows match, clear the filters. If the venue has no activity, check whether notifications were enabled when the booking was confirmed.",
  },
  delivery: {
    purpose: "Control booking reminders and post-session review requests for this venue.",
    access: "Super Admins with venue management access.",
    steps: [
      "Open Delivery settings. Check the transport mode and the last saved time.",
      "Use the Booking reminders or Post-session review requests switch. Each change saves immediately. Wait for the confirmation and the updated On or Off label before changing the other switch.",
      "If saving fails, check the current value and retry. Check Activity log after a new confirmation to see eligible notifications.",
    ],
    fields: [
      ["Booking reminders", "Schedule WhatsApp reminders 24 hours and 2 hours before the session. A reminder whose target time has already passed is omitted."],
      ["Post-session review requests", "Schedule a review link for the end of the session. Dispatch waits for completion when necessary."],
      ["Simulation mode", "The app records delivery attempts without contacting WhatsApp."],
      ["Live mode", "The configured provider handles messages. Transport mode is set by the deployment."],
    ],
    note: "Both switches default to Off. Changes apply to new confirmations. Wallet credit notices are independent of these switches.",
  },
};
