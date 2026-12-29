import { routeAccess } from "./rbac.js";

export const PUBLIC_ADMIN_PATHS = new Set([
  "/admin/login", "/admin/activate", "/admin/forgot-password", "/admin/reset-password",
]);
export const ADMIN_CHANGE_PASSWORD_PATH = "/admin/change-password";

export const adminTabDefinitions = {
  bookings: [["list", "Booking list", "manage_bookings"], ["walk-in", "Walk-in booking", "walk_in_entry"], ["blocks", "Court blocks", "manage_bookings"]],
  schedule: [["hours", "Weekly hours", "edit_schedule"], ["exceptions", "Date exceptions", "edit_schedule"]],
  pricing: [["rates", "Base rates", "edit_pricing"], ["rules", "Price adjustments", "edit_pricing"], ["coupons", "Coupons", "edit_pricing"]],
  rewards: [["redeem", "Redeem voucher", "manage_bookings"], ["issued", "Issued rewards", "manage_bookings"], ["configuration", "Reward configuration", "edit_pricing"]],
  users: [["customers", "Customers", "manage_bookings"], ["accounts", "Administrator accounts", "manage_courts"]],
  notifications: [["activity", "Activity log", "manage_bookings"], ["delivery", "Delivery settings", "manage_venues"]],
};

export function peopleAssignments(assignments) {
  return assignments.filter(({ permissions }) => permissions.some(permission =>
    ["manage_bookings", "manage_courts"].includes(permission)));
}

export function adminTabs(page, permissions, requested) {
  const visible = adminTabDefinitions[page].filter(([, , permission]) => permissions.includes(permission))
    .map(([id, label]) => ({ id, label }));
  return { tabs: visible, activeTab: visible.find(tab => tab.id === requested)?.id ?? visible[0]?.id };
}

const filters = {
  bookings: ["from", "to", "court_id", "status", "booking_type", "group", "page", "limit"],
  schedule: ["from", "to", "court_id", "history", "page", "limit"],
  courts: ["status"], pricing: ["page"], users: ["venue", "page", "role", "status"],
  rewards: ["status", "page", "limit", "sort", "direction"],
  notifications: ["status", "type", "page"],
};
const choices = {
  status: "confirmed pending_payment completed cancelled expired walk_in admin_block active maintenance offline pending revealed redeemed scheduled sending sent failed skipped invited invitation_expired invitation_revoked withdrawn locked suspended",
  type: "reminder_t24 reminder_t2h review_request wallet_credit_issued",
  booking_type: "online walk_in admin_block",
  group: "all customer live_holds booked_sessions active_blocks released_blocks past_blocks",
  role: "staff manager super_admin", sort: "userName expiresAt", direction: "asc desc", history: "1",
};

export function adminDestination(next) {
  if (typeof next !== "string" || !next.startsWith("/admin/") || /[\\#\x00-\x20]/.test(next)) return "/admin";
  const [path, query] = next.split("?");
  if (!Object.hasOwn(routeAccess, path) || next.split("?").length > 2) return "/admin";
  if (!query) return path;
  const page = path.slice(7);
  const params = new URLSearchParams(query);
  for (const [key, value] of params) {
    if (params.getAll(key).length > 1) return "/admin";
    if (page === "documentation" && key === "topic" && /^[a-z]+(?:-[a-z]+)*$/.test(value) && value.length <= 40) continue;
    if (key === "tab" && adminTabDefinitions[page]?.some(([id]) => id === value)) continue;
    if (!filters[page]?.includes(key)) return "/admin";
    if (!value && ["from", "to", "court_id", "status", "type", "booking_type"].includes(key)) continue;
    if (["from", "to"].includes(key) && /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(value))
      && new Date(value).toISOString().slice(0, 10) === value) continue;
    if (["venue", "court_id"].includes(key) && /^[\da-f]{8}-[\da-f]{4}-4[\da-f]{3}-[89ab][\da-f]{3}-[\da-f]{12}$/i.test(value)) continue;
    if (["page", "limit"].includes(key) && /^[1-9]\d{0,5}$/.test(value) && (key !== "limit" || Number(value) <= 100)) continue;
    if (!choices[key]?.split(" ").includes(value)) return "/admin";
  }
  return path + "?" + params;
}
