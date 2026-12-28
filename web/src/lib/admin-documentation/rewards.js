const counterAccess = "Staff, Managers and Super Admins with booking management at this venue.";

export const rewards = {
  redeem: {
    purpose: "Check a customer’s voucher at the counter and record the redemption once.",
    access: counterAccess,
    steps: [
      "Open Redeem voucher. Enter the Voucher code shown by the customer and choose Look up.",
      "Check the customer, prize, terms, validity and status. Proceed only when the voucher is Ready to redeem.",
      "Optionally enter a Redemption note. Select Mark Redeemed, review the code and prize and choose Confirm.",
      "Wait for the redeemed message before honoring the offer. If the result is uncertain, look up the code again.",
    ],
    fields: [
      ["Voucher code", "The desk converts letters to uppercase. Check for typos and the correct venue if there is no match. Codes exclude 0, O, 1 and I."],
      ["Redemption note", "Optional, up to 500 characters. Record where the offer was honored."],
      ["Redeemed or Validity passed", "The voucher cannot be used again. If two operators confirm together, only the first redemption succeeds."],
    ],
    note: "A voucher represents an external offer. Redeeming one leaves the wallet and booking total unchanged.",
  },
  issued: {
    purpose: "Track issued scratch cards, expire pending cards and redeem eligible vouchers.",
    access: counterAccess,
    steps: [
      "Open Issued rewards. Search by player or prize using up to 80 characters. Select a Status or clear filters.",
      "Sort by Player or Card expiry. Use page size and navigation controls to inspect additional results.",
      "Review the player, prize, voucher, card expiry and voucher validity. On mobile, tap the voucher code to copy it.",
      "Select Redeem for a valid unused voucher or Expire for a pending card. Check the confirmation and choose Confirm or Cancel.",
    ],
    fields: [
      ["Pending", "The customer has yet to reveal the card. Expire prevents future reveal."],
      ["Revealed", "The outcome is known. Only a valid voucher can be redeemed."],
      ["Redeemed", "The voucher has already been honored."],
      ["Expired", "The card expired before reveal. Voucher validity is a separate deadline after reveal."],
    ],
    note: "Manual expiry is final. If another operator changed the record, refresh before acting again.",
  },
  configuration: {
    purpose: "Choose which prizes a scratch card can issue and when customers can receive one.",
    access: "Managers and Super Admins with pricing access at this venue.",
    steps: [
      "Choose New scratch card or Edit on an existing card. Set its Name, Card expiry and optional activation window.",
      "Use Add prize to build the pool. Enter each Id, Label, Type and Probability. Remove unwanted rows using the trash button.",
      "Check the probability total. For example, 0.7 for No prize and 0.3 for a Voucher add up to 1.0.",
      "Select Active to enable issuance. Choose Create scratch card or Save Changes. Cancel closes the editor.",
      "Use Pause or Activate on the saved card. If another administrator changed it, choose Reload configuration and review the latest values.",
    ],
    fields: [
      ["Experience", "Scratch card is the supported experience. New cards start paused."],
      ["Card expiry", "Time to reveal after issuance, from 1 to 365 days. The default is 7."],
      ["Active from and Active until", "Optional venue-local times. Leave a boundary blank for immediate availability or no end. The end must follow the start."],
      ["Prize pool", "Use 1–20 entries. Each Id must be unique and up to 50 characters. Labels can be up to 255 characters."],
      ["Probability", "Each value must be greater than zero and at most one. The total must equal 1.0."],
      ["Type", "No prize shows a message. Voucher creates a redeemable offer. Terms are visible to the customer and can contain up to 500 characters."],
      ["Valid for", "Voucher validity after reveal, from 1 to 365 days. Leaving it blank gives 30 days."],
    ],
    note: "Each eligible active configuration issues one card per confirmed booking, including walk-ins. Changes affect future issuances. Existing cards keep their original outcomes.",
  },
};
