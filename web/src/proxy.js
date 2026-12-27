import { NextResponse } from "next/server";
import { COOKIE_NAMES, CUSTOMER_ROLE } from "@/config/auth.config";
import { exchangeRefreshToken, isTokenExpired, setRefreshedCookies } from "@/lib/auth";
import { safeNext } from "@/lib/safeNext";
import { PUBLIC_ADMIN_PATHS, adminDestination } from "@/lib/admin-navigation";

// ── Cookie helpers (NextResponse context) ──

function clearAllAuthCookies(response) {
  for (const name of Object.values(COOKIE_NAMES)) {
    response.cookies.delete({ name, path: "/" });
  }
}

// ── Main proxy function ──

export async function proxy(request) {
  const { pathname } = request.nextUrl;
  if (PUBLIC_ADMIN_PATHS.has(pathname) && pathname !== "/admin/login") {
    return NextResponse.next();
  }

  let accessToken = request.cookies.get(COOKIE_NAMES.ACCESS_TOKEN)?.value || "";
  let refreshToken = request.cookies.get(COOKIE_NAMES.REFRESH_TOKEN)?.value || "";
  let customerRole = request.cookies.get(COOKIE_NAMES.AUTH_ROLE)?.value || "";
  let adminRole = request.cookies.get(COOKIE_NAMES.ADMIN_ROLE)?.value || "";
  let onboarded = request.cookies.get(COOKIE_NAMES.USER_ONBOARDED)?.value === "true";

  let tokensRefreshed = false;
  let newTokens = null;

  // ── Proactive token refresh ──
  // If the access token is expired/missing but a refresh token exists, refresh now.
  // This is the ONLY place token refresh happens during SSR page loads.
  // NextResponse can set cookies on both the browser response AND the
  // forwarded request headers, so Server Components see fresh tokens immediately.

  if (isTokenExpired(accessToken) && refreshToken) {
    newTokens = await exchangeRefreshToken(refreshToken);

    if (newTokens) {
      accessToken = newTokens.accessToken;
      refreshToken = newTokens.refreshToken;
      customerRole = newTokens.role === CUSTOMER_ROLE ? CUSTOMER_ROLE : "";
      adminRole = newTokens.adminRole || "";
      onboarded = newTokens.onboarded;
      tokensRefreshed = true;
    } else {
      // Refresh failed — tokens are invalid
      accessToken = "";
      refreshToken = "";
      customerRole = "";
      adminRole = "";
      onboarded = false;
    }
  }

  const hasToken = !!(accessToken || refreshToken);
  const hasAdminRole = !!adminRole;
  const hasCustomerRole = customerRole === CUSTOMER_ROLE;

  // ── Helper to create a redirect with refreshed cookies ──

  function redirectWithCookies(url) {
    const response = NextResponse.redirect(url);
    if (tokensRefreshed && newTokens) setRefreshedCookies(response.cookies, newTokens);
    if (!hasToken && (request.cookies.has(COOKIE_NAMES.ACCESS_TOKEN) || request.cookies.has(COOKIE_NAMES.REFRESH_TOKEN))) {
      clearAllAuthCookies(response);
    }
    return response;
  }

  // ── Route guards ──

  // Unauthenticated → protected routes
  if (pathname.startsWith("/dashboard") && !hasToken) {
    const loginUrl = new URL("/login", request.url);
    loginUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return redirectWithCookies(loginUrl);
  }
  // The admin login page lives under /admin/login; it must stay reachable while unauthenticated.
  if (pathname.startsWith("/admin") && pathname !== "/admin/login" && (!hasToken || !hasAdminRole)) {
    const adminLoginUrl = new URL("/admin/login", request.url);
    adminLoginUrl.searchParams.set("next", adminDestination(pathname + request.nextUrl.search));
    return redirectWithCookies(adminLoginUrl);
  }

  // Unboarded customers → onboarding
  if (pathname.startsWith("/dashboard") && hasToken && hasCustomerRole && !onboarded) {
    const onboardingUrl = new URL("/onboarding", request.url);
    onboardingUrl.searchParams.set("next", `${pathname}${request.nextUrl.search}`);
    return redirectWithCookies(onboardingUrl);
  }

  // Authenticated → away from login pages. Honor a safe `next` target (e.g. a
  // review/booking deep link opened while already signed in) like /admin/login does.
  if (pathname === "/login" && hasToken && onboarded) {
    const target = safeNext(request.nextUrl.searchParams.get("next"), "/dashboard/overview");
    return redirectWithCookies(new URL(target, request.url));
  }
  if (pathname === "/login" && hasToken && !onboarded) {
    const onboardingUrl = new URL("/onboarding", request.url);
    const nextParam = request.nextUrl.searchParams.get("next");
    if (nextParam) onboardingUrl.searchParams.set("next", nextParam);
    return redirectWithCookies(onboardingUrl);
  }
  if (pathname === "/onboarding" && hasToken && onboarded) {
    const target = safeNext(request.nextUrl.searchParams.get("next"), "/dashboard/overview");
    return redirectWithCookies(new URL(target, request.url));
  }
  if (pathname === "/onboarding" && !hasToken) {
    const loginUrl = new URL("/login", request.url);
    const nextParam = request.nextUrl.searchParams.get("next");
    if (nextParam) loginUrl.searchParams.set("next", nextParam);
    return NextResponse.redirect(loginUrl);
  }
  // ── Pass through with updated cookies ──
  // CSP/HSTS/security headers are applied globally in next.config.mjs (a single
  // static, SRI-backed policy — see src/lib/csp.js). The proxy stays focused on
  // optimistic auth: cookie-presence redirects and proactive token refresh.

  if (tokensRefreshed && newTokens) {
    // Forward the refreshed cookies to the Server Component render context.
    // NextResponse.next({ request: { headers } }) merges headers into
    // the forwarded request, so cookies() in Server Components see fresh tokens.
    const requestHeaders = new Headers(request.headers);
    const cookieParts = [
      `${COOKIE_NAMES.ACCESS_TOKEN}=${newTokens.accessToken}`,
      `${COOKIE_NAMES.REFRESH_TOKEN}=${newTokens.refreshToken}`,
      newTokens.role ? `${COOKIE_NAMES.AUTH_ROLE}=${newTokens.role}` : "",
      newTokens.adminRole ? `${COOKIE_NAMES.ADMIN_ROLE}=${newTokens.adminRole}` : "",
      `${COOKIE_NAMES.USER_ONBOARDED}=${newTokens.onboarded}`,
    ].filter(Boolean).join("; ");
    requestHeaders.set("cookie", cookieParts);

    const response = NextResponse.next({ request: { headers: requestHeaders } });
    setRefreshedCookies(response.cookies, newTokens);
    return response;
  }

  // Refresh failed — clear stale cookies from the browser.
  if (!hasToken && (request.cookies.has(COOKIE_NAMES.ACCESS_TOKEN) || request.cookies.has(COOKIE_NAMES.REFRESH_TOKEN))) {
    const response = NextResponse.next();
    clearAllAuthCookies(response);
    return response;
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/login",
    "/onboarding",
    "/dashboard/:path*",
    "/admin/:path*",
    "/booking/:path*",
    "/venues/:path*",
    "/review/:path*",
  ],
};
