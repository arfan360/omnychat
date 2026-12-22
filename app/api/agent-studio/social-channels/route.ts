import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import {
  disconnectPublishChannel,
  listPublishChannels,
  PLATFORM_META,
  savePublishChannel,
  SocialPlatformSchema,
} from "@/lib/social/video-publisher";

export const runtime = "nodejs";

const SaveSchema = z.object({
  platform: SocialPlatformSchema,
  displayName: z.string().min(1).max(120),
  accountId: z.string().min(1).max(180),
  accessToken: z.string().max(4000).default(""),
  refreshToken: z.string().max(4000).optional(),
  clientId: z.string().max(500).optional(),
  clientSecret: z.string().max(500).optional(),
  defaultRecipient: z.string().max(40).optional(),
  defaultPrivacy: z
    .enum(["public", "unlisted", "private", "SELF_ONLY", "PUBLIC_TO_EVERYONE", "MUTUAL_FOLLOW_FRIENDS"])
    .optional(),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });

  try {
    const channels = await listPublishChannels(context.activeWorkspace.id);
    return NextResponse.json({ channels, meta: PLATFORM_META });
  } catch (err) {
    return NextResponse.json(
      { error: "load_failed", message: err instanceof Error ? err.message : "চ্যানেল লোড করা যায়নি।" },
      { status: 500 }
    );
  }
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন API টোকেন যুক্ত করতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = SaveSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_payload", message: "সঠিক অ্যাকাউন্ট নাম, আইডি এবং API টোকেন দিন।" },
      { status: 400 }
    );
  }
  if (!parsed.data.accessToken.trim() && !(parsed.data.refreshToken && parsed.data.clientId && parsed.data.clientSecret)) {
    return NextResponse.json(
      { error: "missing_token", message: "Access Token অথবা (Refresh Token + Client ID + Client Secret) দিন।" },
      { status: 400 }
    );
  }

  try {
    const saved = await savePublishChannel(context.activeWorkspace.id, parsed.data);
    return NextResponse.json({ ok: true, channel: saved });
  } catch (err) {
    return NextResponse.json(
      { error: "save_failed", message: err instanceof Error ? err.message : "চ্যানেল সেভ করা যায়নি।" },
      { status: 500 }
    );
  }
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const id = req.nextUrl.searchParams.get("id") || "";
  if (!id) {
    return NextResponse.json({ error: "missing_id" }, { status: 400 });
  }

  try {
    const ok = await disconnectPublishChannel(context.activeWorkspace.id, id);
    if (!ok) return NextResponse.json({ error: "Not found" }, { status: 404 });
    return NextResponse.json({ ok: true });
  } catch (err) {
    return NextResponse.json(
      { error: "delete_failed", message: err instanceof Error ? err.message : "বিচ্ছিন্ন করা যায়নি।" },
      { status: 500 }
    );
  }
}
