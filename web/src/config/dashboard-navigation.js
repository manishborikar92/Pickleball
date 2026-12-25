import { canAccessAdminPage } from "../lib/rbac.js";

export const playerLinks = [
  ["My account", "overview", "Overview"],
  ["My account", "bookings", "My Bookings"],
  ["My account", "wallet", "Wallet"],
  ["My account", "rewards", "Rewards"],
  ["My account", "profile", "Profile"],
];

const adminLinks = [
  ["Workspace", "overview", "Overview"],
  ["Workspace", "bookings", "Bookings"],
  ["Workspace", "schedule", "Schedule"],
  ["Workspace", "courts", "Courts"],
  ["Business", "pricing", "Pricing"],
  ["Business", "rewards", "Rewards"],
  ["Business", "users", "Users"],
  ["Configuration", "settings", "Settings"],
];

export function operationsLinks(assignments, launch) {
  return adminLinks.filter(([, key]) => {
    const allowed = assignment => canAccessAdminPage('/admin/' + key, assignment.permissions);
    // Only the directory and overview support other assigned venues.
    return ["users", "overview"].includes(key) ? assignments.some(allowed) : launch && allowed(launch);
  });
}
