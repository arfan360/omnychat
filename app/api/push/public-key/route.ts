import { NextResponse } from "next/server";
import { getVapidConfig } from "@/lib/notifications/web-push";

/**
 * GET /api/push/public-key
 * Returns the public VAPID key (never private key) so browsers/PWAs can subscribe
 * to background Web Push notifications.
 */
export async function GET() {
  const vapid = getVapidConfig();
  return NextResponse.json({
    ok: true,
    configured: vapid.configured,
    publicKey: vapid.configured ? vapid.publicKey : null,
  });
}
