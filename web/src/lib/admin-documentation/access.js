export const access = {
  navigation: {
    purpose: "Find your venue’s tools and move between tasks without losing an edit.",
    access: "Staff, Managers and Super Admins use an admin password session. Your current venue assignments determine the available tools.",
    steps: [
      "Check the venue and role in the header. Open navigation on phones and tablets. The Baseline Arena logo opens the public site.",
      "Choose a page under Operations, Venue management or Administration. If a page has only one permitted section, it opens directly.",
      "Use the tabs to change tasks. With a keyboard, use Left and Right to move between tabs, or Home and End to reach the first and last.",
      "Save or cancel edits before leaving. If asked to discard unsaved changes, cancel the prompt to return to the form.",
      "Select Sign Out in the sidebar or Account menu when you finish. The sign-in screen opens.",
    ],
    fields: [
      ["Overview", "The dashboard opens the launch venue when available to you. It can show another authorized venue automatically."],
      ["People", "If you work at more than one venue, select the venue before searching or managing accounts."],
      ["Other pages", "These use the configured launch venue. Additional assignments do not expand its permissions."],
      ["Documentation", "Search for a task or a control. Choose a topic, then use Open panel to go to the relevant screen. Select an image to view it at full size."],
    ],
    note: "Page links can preserve tabs and supported filters. Phone searches, voucher lookups and verification codes stay in the form. Re-enter them after leaving the page.",
  },
  "sign-in": {
    purpose: "Open the admin dashboard with the email address assigned to your administrator account.",
    access: "All admin roles use email and password. A customer login grants customer access even when the same person also works at the venue.",
    steps: [
      "Open /admin/login. Enter your Email and Password. Use Show password to check your entry, then Hide password.",
      "Choose Sign In as Admin. The app opens your requested admin page or the first available page, usually Overview.",
      "If prompted, change your temporary password before continuing. Use Forgot your password? if you need a reset link.",
    ],
    fields: [
      ["Invalid credentials", "Check the email address and password. A new administrator must activate the invitation first."],
      ["Locked account", "Ten failed attempts lock sign-in for 30 minutes. The screen shows the expiry in IST. Wait until then or ask an authorized administrator to unlock the account."],
      ["Suspended account", "Contact a Super Admin for reactivation. An email reset cannot reactivate a suspended account."],
      ["Too many requests", "Wait before retrying. Repeated requests can trigger a separate rate limit."],
    ],
  },
  activation: {
    purpose: "Set the first password for an invited administrator.",
    access: "An invitation from a venue Super Admin grants access to the activation form. The link expires 72 hours after issuance.",
    steps: [
      "Open the latest invitation email and follow its link to /admin/activate.",
      "Enter New password and Confirm new password. Use at least 8 characters and at most 72 UTF-8 bytes.",
      "Select Activate account. After the confirmation, choose Back to admin sign-in and use the new password.",
    ],
    fields: [
      ["Invalid or expired link", "Ask the venue Super Admin for a replacement. A new link invalidates the previous one."],
      ["Password mismatch", "Enter the same password in both fields. Some characters take more than one byte."],
    ],
    note: "The link works once. Keep it private and reopen it from the original email if you refresh the form before submitting.",
  },
  recovery: {
    purpose: "Recover access to an existing administrator account by email.",
    access: "Available to eligible administrators in all three roles. A suspended account requires reactivation.",
    steps: [
      "Select Forgot your password? on the sign-in screen. Enter Admin email and choose Send reset link.",
      "The same confirmation appears for every address. Check the inbox associated with the admin account.",
      "Open the newest link within one hour. Enter a different New password and repeat it in Confirm new password.",
      "Choose Reset password. After confirmation, select Back to admin sign-in. Previous sessions are revoked.",
    ],
    fields: [
      ["New password", "Use at least 8 characters and up to 72 UTF-8 bytes."],
      ["Request a new reset link", "Use this option if the link is missing, expired or already used."],
      ["Delivery", "Check the email address and spam folder. If the message is missing, contact the venue administrator."],
    ],
  },
  "password-change": {
    purpose: "Replace a temporary password or finish an administrator-required password change.",
    access: "The change screen appears for a restricted admin password session. Other admin pages redirect here until you finish.",
    steps: [
      "Enter Current password. Choose a different New password with at least 8 characters and up to 72 UTF-8 bytes.",
      "Repeat it in Confirm new password. Choose Change password.",
      "The app creates a replacement session and opens /admin. If the session expires, sign in again with the new password.",
    ],
    fields: [
      ["Current password", "Use the password you just signed in with. If you cannot remember it, sign out and request a reset."],
      ["Sign out", "Leave the restricted session. The change will still be required on the next password sign-in."],
    ],
  },
};
