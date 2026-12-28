export const routeAccess = {
  // Group roots — carry the baseline permission for the area so the redirect
  // stubs (/dashboard → /dashboard/overview, /admin → /admin/overview) resolve.
  "/dashboard": { auth: true, permission: "view_own_bookings" },
  "/dashboard/overview": { auth: true, permission: "view_own_bookings" },
  "/dashboard/bookings": { auth: true, permission: "view_own_bookings" },
  "/dashboard/wallet": { auth: true, permission: "view_own_bookings" },
  "/dashboard/rewards": { auth: true, permission: "view_own_bookings" },
  "/dashboard/profile": { auth: true, permission: "view_own_bookings" },
  "/admin": { auth: true, permission: "manage_bookings" },
  "/admin/overview": { auth: true, permission: "manage_bookings" },
  "/admin/bookings": { auth: true, permission: "manage_bookings" },
  "/admin/schedule": { auth: true, permission: "edit_schedule" },
  "/admin/pricing": { auth: true, permission: "edit_pricing" },
  // Staff run the redemption desk (manage_bookings); the mechanisms panel
  // inside the page is additionally gated on edit_pricing.
  "/admin/rewards": { auth: true, permission: "manage_bookings" },
  "/admin/courts": { auth: true, permission: "manage_courts" },
  "/admin/users": { auth: true, permission: "manage_bookings" },
  "/admin/notifications": { auth: true, permission: "manage_venues" },
  "/admin/documentation": { auth: true, permission: "manage_bookings" },
};

/**
 * Route prefixes that require authorization. Any path under one of these that
 * is NOT explicitly mapped in `routeAccess` is denied (fail-closed), so a
 * missing table entry can never silently grant access.
 */
const PROTECTED_PREFIXES = ["/admin", "/dashboard"];

function isProtectedPath(pathname) {
  return PROTECTED_PREFIXES.some(
    (prefix) => pathname === prefix || pathname.startsWith(`${prefix}/`),
  );
}

function getRouteAccess(pathname) {
  return routeAccess[pathname] || null;
}

export function canAccessAdminPage(pathname, permissions = []) {
  const access = getRouteAccess(pathname);
  if (!access || !pathname.startsWith("/admin")) return false;
  if (pathname === "/admin/documentation") {
    return Object.entries(routeAccess).some(([path, entry]) =>
      path.startsWith("/admin/") && path !== pathname && permissions.includes(entry.permission));
  }
  return permissions.includes(access.permission)
    || (pathname === "/admin/users" && permissions.includes("manage_courts"))
    || (pathname === "/admin/rewards" && permissions.includes("edit_pricing"))
    || (pathname === "/admin/notifications" && permissions.includes("manage_bookings"))
    || (pathname === "/admin/bookings" && permissions.includes("walk_in_entry"));
}

export function canAccessRoute(pathname, permissions = []) {
  const access = getRouteAccess(pathname);
  if (!access) {
    // Fail-closed: an unmapped route under a protected prefix is denied (CR-1).
    // Public routes (no protected prefix) remain open.
    return !isProtectedPath(pathname);
  }
  if (!access.auth) return true;
  if (!Array.isArray(permissions)) return false;
  if (pathname.startsWith("/admin")) return canAccessAdminPage(pathname, permissions);
  return permissions.includes(access.permission);
}
