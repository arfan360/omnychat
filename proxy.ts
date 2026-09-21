import { NextResponse, type NextRequest } from "next/server";
import { getSessionFromCookieHeader, SESSION_COOKIE_NAME } from "@/lib/auth/session";

/**
 * Early, coarse redirect for unauthenticated dashboard access. This is
 * NOT the final security boundary — per the spec, every server action /
 * API route must still independently re-check session + workspace
 * membership + permission + resource ownership (see lib/auth/tenant.ts).
 * Middleware here only saves an authenticated-looking redirect round trip.
 */
export async function proxy(request: NextRequest) {
  const isDashboardRoute = [
    "/dashboard", "/inbox", "/agents", "/voice", "/phone-numbers", "/channels",
    "/connected-apps", "/knowledge", "/analytics", "/approvals", "/activity", "/settings",
  ].some((p) => request.nextUrl.pathname.startsWith(p));

  if (!isDashboardRoute) return NextResponse.next();

  const token = request.cookies.get(SESSION_COOKIE_NAME)?.value;
  const session = await getSessionFromCookieHeader(token);

  if (!session) {
    const loginUrl = request.nextUrl.clone();
    loginUrl.pathname = "/login";
    loginUrl.searchParams.set("redirect", request.nextUrl.pathname);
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
