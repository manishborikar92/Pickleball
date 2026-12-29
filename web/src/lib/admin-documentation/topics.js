import { operationsLinks } from "../../config/dashboard-navigation.js";
import { adminTabs, peopleAssignments } from "../admin-navigation.js";
import { canAccessAdminPage } from "../rbac.js";

// Each entry describes one task. Panel and tab visibility come from the dashboard.
export const topics = [
  { id: "navigation", title: "Using the admin panel", terms: "sidebar tabs venue menu sign out" },
  { id: "sign-in", title: "Sign in and unlock access", terms: "email password lockout suspended" },
  { id: "activation", title: "Activate an account", terms: "invitation expired link first password" },
  { id: "recovery", title: "Reset a forgotten password", terms: "forgot email recovery reset link" },
  { id: "password-change", title: "Change a required password", terms: "forced change temporary password" },
  { id: "overview", title: "Overview", page: "overview", terms: "revenue utilization holds activity court grid" },
  { id: "bookings", title: "Booking list", page: "bookings", tab: "list", terms: "filter online payment hold sessions" },
  { id: "cancellation", title: "Cancel a booking", page: "bookings", tab: "list", permission: "issue_credits", terms: "settlement wallet refund reason" },
  { id: "walk-in", title: "Walk-in booking", page: "bookings", tab: "walk-in", terms: "cash player mobile promo code quote payment" },
  { id: "blocks", title: "Court blocks", page: "bookings", tab: "blocks", terms: "release reserve interval unavailable event" },
  { id: "customers", title: "Customers", page: "users", tab: "customers", terms: "phone search booking history rewards copy id" },
  { id: "credits", title: "Wallet and manual credits", page: "users", tab: "customers", permission: "issue_credits", terms: "issue credit balance ledger debit booking id" },
  { id: "phone", title: "Change customer phone", page: "users", tab: "customers", permission: "manage_courts", terms: "mobile verification otp number" },
  { id: "accounts", title: "Administrator accounts", page: "users", tab: "accounts", terms: "directory edit role suspend reactivate unlock force password reset" },
  { id: "invitations", title: "Invite an administrator", page: "users", tab: "accounts", role: "super_admin", terms: "send invitation resend revoke withdraw reinvite email" },
  { id: "redeem", title: "Redeem voucher", page: "rewards", tab: "redeem", terms: "redemption desk lookup code prize note" },
  { id: "issued", title: "Issued rewards", page: "rewards", tab: "issued", terms: "expire redeem filter player prize card expiry" },
  { id: "configuration", title: "Reward configuration", page: "rewards", tab: "configuration", terms: "scratch card prize pool probability voucher validity pause" },
  { id: "hours", title: "Weekly hours", page: "schedule", tab: "hours", terms: "operating schedule weekdays template duration" },
  { id: "exceptions", title: "Date exceptions", page: "schedule", tab: "exceptions", terms: "closure holiday modified hours timed delete" },
  { id: "courts", title: "Courts", page: "courts", terms: "maintenance offline active surface name environment" },
  { id: "rates", title: "Base rates", page: "pricing", tab: "rates", terms: "court slot price effective preview tax missing invalid" },
  { id: "rules", title: "Price adjustments", page: "pricing", tab: "rules", terms: "priority time court environment timed discount recurring adjustment delete rule inactive" },
  { id: "coupons", title: "Coupons", page: "pricing", tab: "coupons", terms: "discount promo code usage limit validity" },
  { id: "activity", title: "Activity log", page: "notifications", tab: "activity", terms: "whatsapp notifications attempts status failed simulation" },
  { id: "delivery", title: "Delivery settings", page: "notifications", tab: "delivery", terms: "whatsapp reminders review requests switches" },
];

function permits(topic, assignment) {
  const { permissions, role } = assignment;
  if (!canAccessAdminPage("/admin/" + topic.page, permissions)) return false;
  if (topic.permission && !permissions.includes(topic.permission)) return false;
  if (topic.role && role !== topic.role) return false;
  return !topic.tab || adminTabs(topic.page, permissions).tabs.some(tab => tab.id === topic.tab);
}

export function documentationTopics(session, launch) {
  if (!session || session.forcePasswordChange || session.role === "customer") return [];
  const { venueRoles } = session;
  const links = operationsLinks(venueRoles, launch);
  if (!links.some(([, key]) => key === "documentation")) return [];
  const people = peopleAssignments(venueRoles);
  const visible = [];
  for (const topic of topics) {
    if (!topic.page) {
      visible.push({ ...topic, group: "Access and navigation" });
      continue;
    }
    const link = links.find(([, key]) => key === topic.page);
    if (!link) continue;
    const assignments = topic.page === "users" ? people : topic.page === "overview" ? venueRoles : [launch];
    const allowed = assignments.filter(assignment => permits(topic, assignment));
    if (!allowed.length) continue;
    const params = new URLSearchParams();
    if (topic.tab) params.set("tab", topic.tab);
    if (topic.page === "users" && people.length > 1) params.set("venue", allowed[0].venueId);
    const href = "/admin/" + topic.page + (params.size ? "?" + params : "");
    visible.push({ ...topic, group: link[0], panel: link[2], href, assignments: allowed });
  }
  return visible;
}

