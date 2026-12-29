export const people = {
  customers: {
    purpose: "Find a customer and review bookings and rewards for the selected venue.",
    access: "Staff, Managers and Super Admins with booking management at the selected venue.",
    steps: [
      "In People, select the venue if a selector appears. Open Customers.",
      "Enter the exact Customer phone and choose Search. Use a 10-digit Indian mobile number starting with 6–9, with or without +91.",
      "Check the customer’s name, phone and verification status. Choose a history tab and use the page controls to see earlier records.",
    ],
    fields: [
      ["Bookings", "Review dates, times, courts, status and amounts. Copy ID copies the full booking reference. If the clipboard is unavailable, the full ID appears on screen."],
      ["Rewards", "Review the reward name, status, card expiry, outcome and any voucher code, redemption state or validity date."],
      ["No customer found", "Check the number and venue. The customer must have booking history at that venue."],
      ["Retry", "Reload a history tab if the request failed."],
    ],
    note: "The phone search stays in the form. Changing venues starts a fresh search.",
  },
  credits: {
    purpose: "Review the global wallet and issue a manual credit with a reason the customer can see.",
    access: "Managers and Super Admins need booking access to find the customer and credit authority at every venue associated with their bookings or credits.",
    steps: [
      "Find the customer in People. Open Wallet and check the balance and recent transactions. To link a booking, use Issue credit on its row in Bookings.",
      "Expand Issue manual credit. Fill in the amount, reason and optional related booking ID.",
      "Select Issue credit. Check the customer, amount, reason and booking in the confirmation. Select Confirm to post it or Cancel to return.",
      "After Wallet credit issued appears, check the refreshed balance and ledger. A successful issue records the credit and audit event and queues a wallet notification.",
    ],
    fields: [
      ["Credit amount (INR)", "Enter at least ₹0.01 with up to two decimals. The resulting balance cannot exceed ₹99,999,999.99."],
      ["Related booking ID", "Optional. Use the full ID from Copy ID for this customer at the selected venue."],
      ["Reason", "Required, up to 500 characters. The customer sees this text in their ledger."],
      ["Wallet history", "The global ledger shows date, credit or debit, reason, amount and balance after each entry."],
    ],
    note: "If the result is uncertain, check the ledger first. Retrying unchanged in the same form reuses the submission key. A new submission can issue a second credit.",
  },
  phone: {
    purpose: "Replace the customer’s login number while keeping their account and history.",
    access: "Super Admins need booking access to find the customer and court management authority at every venue associated with their bookings or credits.",
    steps: [
      "Find the customer, check their current number and open Change customer phone.",
      "Enter a different, unused Indian mobile number under New phone number. Select Send verification code.",
      "Enter the six-digit code received on the new phone. Select Verify and update phone, check both numbers and confirm.",
      "After Customer phone updated appears, check that the replacement number is marked Verified. The customer must sign in again with the new number.",
    ],
    fields: [
      ["Code sent to the new number", "Use the latest code for this customer, venue and operator. The challenge expires and limits failed attempts."],
      ["Start again / resend", "Reopen the number field and request a fresh code. Wait at least 60 seconds before requesting another code."],
    ],
    note: "A successful change ends existing customer OTP sessions and invalidates pending login codes. Booking history, wallet and previous coupon usage stay with the same identity.",
  },
  accounts: {
    purpose: "Review administrator access and manage account details, lockouts, suspensions and password resets.",
    access: "Super Admins with court management access. Global changes require authority at every affected admin venue. A Super Admin is required to change a Super Admin account or grant that role.",
    steps: [
      "Choose the venue in People and open Administrator accounts. Use Account status and Venue role to narrow the directory. Use the page controls to browse the results.",
      "Check the name, email, role, status and last sign-in. Locked accounts show the expiry in IST. Pending invitations show expiry and delivery. Reset required flags a mandatory password change.",
      "Expand Edit account. Change Account name, Account email or Account role and select Save account. Confirm an email or role change. For your own account, only the name is editable.",
      "For a status change, choose the action on the account, review the confirmation and select Confirm. Check the refreshed directory.",
    ],
    fields: [
      ["Account status", "Filter by invited, invitation expired, invitation revoked, withdrawn, active, locked or suspended. All statuses clears the filter."],
      ["Venue role", "Staff, Manager or Super Admin. A role change applies to this venue. Name and email apply to the identity across venues."],
      ["Suspend account", "For active or locked accounts, enter a suspension reason of up to 500 characters and choose Suspend. This revokes admin sessions and lifecycle links."],
      ["Reactivate", "Restore a suspended account with an existing password."],
      ["Unlock", "Clear a lockout early and reset failed attempts."],
      ["Force password reset", "For active or locked accounts, revoke admin sessions, require a new password and request a reset email. An existing valid reset can satisfy the request."],
    ],
    note: "Email changes revoke admin sessions and old links. A pending account receives a fresh invitation. The server protects the last usable Super Admin at each venue.",
  },
  invitations: {
    purpose: "Invite an administrator to the selected venue and manage the invitation until activation.",
    access: "Only a Super Admin at the selected venue can invite, resend or reinvite.",
    steps: [
      "Open People, choose the venue and select Administrator accounts. Expand Invite an administrator.",
      "Enter Full name and Admin email. Select the Role and choose Send invitation.",
      "Check the directory for the account, expiry and email delivery state. The recipient uses the link within 72 hours to set a password.",
      "For an existing invitation, use its directory actions. Review the recipient and role before replacing or withdrawing a link.",
    ],
    fields: [
      ["Full name and Admin email", "Use 2–255 characters for the name and a valid email of up to 255 characters. An existing active account or conflicting assignment prevents a new invitation."],
      ["Role", "Staff is the default. Manager adds scheduling, pricing and credits. Super Admin adds account, court and delivery management."],
      ["Resend link", "For a matching pending account, wait five minutes before replacing an open link. A replacement invalidates the old link."],
      ["Revoke link", "Invalidate the link while retaining the pending account for an explicit resend."],
      ["Withdraw invitation", "Close the pending invitation. Use Reinvite to reopen the same account with its existing venue and role."],
      ["Email delivery", "Pending means queued. Accepted means the provider accepted the message. For failed or cancelled delivery, check the recipient and request a replacement."],
    ],
    note: "The issuance limit is ten invitations per administrator in 15 minutes. A matching open invitation can return its current delivery status instead of queuing another email.",
  },
};
