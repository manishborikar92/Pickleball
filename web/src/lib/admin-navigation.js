import { routeAccess } from "./rbac.js";

export const PUBLIC_ADMIN_PATHS = new Set([
  "/admin/login", "/admin/activate", "/admin/forgot-password", "/admin/reset-password",
]);
export const ADMIN_CHANGE_PASSWORD_PATH = "/admin/change-password";

export function adminDestination(next) {
  return typeof next === "string" && (next === "/admin" || next.startsWith("/admin/"))
    && Object.hasOwn(routeAccess, next) ? next : "/admin";
}
