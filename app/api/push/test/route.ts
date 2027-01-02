import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { notifyWorkspace } from "@/lib/notifications/notify";
import { getVapidConfig, sendWorkspaceWebPush } from "@/lib/notifications/web-push";
import { throttle } from "@/lib/rate-limit";

/**
 * POST /api/push/test
 * Sends a real test Web Push notification to all subscribed devices in this workspace
 * (and adds a test in-app notification row so users can verify end-to-end delivery).
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const throttled = throttle(request, "push:test", 6, 60_000, session.userId);
  if (throttled) return throttled;

  const vapid = getVapidConfig();
  if (!vapid.configured) {
    return NextResponse.json(
      {
        ok: false,
        configured: false,
        error: "সার্ভারে VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY সেট করা নেই।",
      },
      { status: 503 }
    );
  }

  const saved = await notifyWorkspace({
    workspaceId: wsId,
    userId: session.userId,
    type: "test_push",
    title: "🔔 Omnichat টেস্ট পুশ সফল!",
    body: "অভিনন্দন! আপনার ফোন ও কম্পিউটারে সাউন্ড ও ভাইব্রেশনসহ রিয়েল পুশ নোটিফিকেশন চালু আছে।",
    linkUrl: "/messages",
    skipPush: true,
  });

  const result = await sendWorkspaceWebPush(wsId, {
    title: "🔔 Omnichat টেস্ট পুশ সফল!",
    body: "অভিনন্দন! আপনার ডিভাইসে ব্যাকগ্রাউন্ড পুশ নোটিফিকেশন কাজ করছে।",
    url: "/messages",
    tag: `omnichat-test-${Date.now()}`,
    notificationId: saved.notificationId ?? undefined,
    type: "test_push",
    urgent: true,
  });

  return NextResponse.json({
    ok: true,
    ...result,
    notificationId: saved.notificationId,
  });
}
