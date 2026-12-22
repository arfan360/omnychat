import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { getTikTokAuthUrl } from "@/lib/social/oauth";

export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) {
    const u = new URL("/command-agent?tab=video&oauth=error", request.url);
    u.searchParams.set("message", "শুধুমাত্র মালিক বা অ্যাডমিন TikTok কানেক্ট করতে পারবেন।");
    return NextResponse.redirect(u);
  }

  const origin = new URL(request.url).origin;
  const { url, error } = getTikTokAuthUrl(context.activeWorkspace.id, session.userId, origin);

  if (error || !url) {
    const redirect = new URL("/command-agent?tab=video&oauth=config_needed", request.url);
    redirect.searchParams.set("platform", "tiktok");
    redirect.searchParams.set("message", error || "TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET সেট করা নেই।");
    return NextResponse.redirect(redirect);
  }

  return NextResponse.redirect(url);
}
