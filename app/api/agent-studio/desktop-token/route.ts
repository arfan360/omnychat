import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { createDesktopHelperToken } from "@/lib/agent-studio/desktop-token";

export const runtime = "nodejs";

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });

  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন ডেস্কটপ হেল্পার টোকেন দেখতে পারবেন।" },
      { status: 403 }
    );
  }

  try {
    const token = createDesktopHelperToken(context.activeWorkspace.id);
    const origin = (process.env.NEXT_PUBLIC_APP_URL?.trim() || new URL(req.url).origin).replace(/\/+$/, "");

    const sampleConfig = {
      serverUrl: origin,
      desktopToken: token,
      watchFolders: ["C:\\Users\\YourName\\Videos\\AutoUpload"],
      platforms: ["facebook", "youtube", "tiktok"],
      privacy: "private",
      whatsappRecipient: "",
      pollIntervalSeconds: 10,
      autoPublish: true,
    };

    return NextResponse.json({
      workspaceId: context.activeWorkspace.id,
      workspaceName: context.activeWorkspace.name,
      token,
      sampleConfig,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "secret_missing", message: err instanceof Error ? err.message : "টোকেন তৈরি করা যায়নি।" },
      { status: 500 }
    );
  }
}
