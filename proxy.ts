import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromCookieHeader, SESSION_COOKIE_NAME } from "@/lib/auth/session";
import { isDedicatedSuperAdminDomain, isSuperAdminDomain } from "@/lib/auth/super-admin";

/**
 * Early, coarse redirect for unauthenticated dashboard access and domain separation.
 */
export async function proxy(request: NextRequest) {
  const host = request.headers.get("host") || "";
  const isSuperDomain = isSuperAdminDomain(host);

  // 1. If visiting the dedicated Super Admin domain at root, redirect directly to /admin
  //    (never hijack localhost root in dev so developers can preview the home page).
  if (isDedicatedSuperAdminDomain(host) && request.nextUrl.pathname === "/") {
    const adminUrl = request.nextUrl.clone();
    adminUrl.pathname = "/admin";
    return NextResponse.redirect(adminUrl);
  }

  // 2. If trying to access /admin on regular store domains, redirect to /dashboard
  if (request.nextUrl.pathname.startsWith("/admin") && !isSuperDomain) {
    const dashUrl = request.nextUrl.clone();
    dashUrl.pathname = "/dashboard";
    return NextResponse.redirect(dashUrl);
  }

  const isDashboardRoute = [
    "/dashboard", "/assistant", "/inbox", "/agents", "/voice", "/phone-numbers", "/channels",
    "/connected-apps", "/knowledge", "/analytics", "/approvals", "/activity", "/settings", "/broadcast", "/admin",
  ].some((p) => request.nextUrl.pathname.startsWith(p));

  if (!isDashboardRoute) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await getSessionFromCookieHeader(token);

  if (!session) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("redirect", `${request.nextUrl.pathname}${request.nextUrl.search}`);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
}

export const config = {
  // Excludes both the Facebook/WhatsApp webhooks (api/webhooks/*) and the
  // Twilio voice webhook (api/voice/webhooks/*) — none of these carry a
  // user session; they authenticate via provider signature verification
  // instead (see lib/facebook/webhook-verify.ts and
  // lib/telephony/providers/twilio.ts's verifyWebhookSignature).
  matcher: ["/((?!_next/static|_next/image|favicon.ico|api/webhooks|api/voice/webhooks).*)"],
};
