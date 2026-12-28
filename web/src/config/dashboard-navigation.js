import { canAccessAdminPage } from "../lib/rbac.js";

export const playerLinks = [
  ["My account", "overview", "Overview"],
  ["My account", "bookings", "My Bookings"],
  ["My account", "wallet", "Wallet"],
  ["My account", "rewards", "Rewards"],
  ["My account", "profile", "Profile"],
];

const adminLinks = [
  ["Operations", "overview", "Overview"],
  ["Operations", "bookings", "Bookings"],
  ["Operations", "users", "People"],
  ["Operations", "rewards", "Rewards"],
  ["Venue management", "schedule", "Schedule"],
  ["Venue management", "courts", "Courts"],
  ["Venue management", "pricing", "Pricing"],
  ["Administration", "notifications", "Notifications"],
  ["Administration", "documentation", "Documentation"],
];

export function operationsLinks(assignments, launch) {
  return adminLinks.filter(([, key]) => {
    const allowed = assignment => canAccessAdminPage('/admin/' + key, assignment.permissions);
    return ["users", "overview", "documentation"].includes(key) ? assignments.some(allowed) : launch && allowed(launch);
  });
}
