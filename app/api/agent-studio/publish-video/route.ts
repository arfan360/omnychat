import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { publishVideoToPlatforms, SocialPlatformSchema } from "@/lib/social/video-publisher";

export const runtime = "nodejs";
export const maxDuration = 180;

const PublishSchema = z.object({
  sourceType: z.enum(["local", "studio"]),
  filePath: z.string().min(1).max(600),
  platforms: z.array(SocialPlatformSchema).min(1).max(4),
  title: z.string().min(1).max(255),
  description: z.string().max(5000).optional(),
  tags: z.array(z.string().max(50)).max(20).optional(),
  privacy: z.enum(["public", "unlisted", "private"]).optional(),
  whatsappRecipient: z.string().max(40).optional(),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন ভিডিও আপলোড/পাবলিশ করতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = PublishSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_payload", message: "ভিডিও ফাইল, শিরোনাম এবং অন্তত একটি প্ল্যাটফর্ম নির্বাচন করুন।" },
      { status: 400 }
    );
  }

  try {
    const outcome = await publishVideoToPlatforms(
      context.activeWorkspace.id,
      parsed.data,
      session.email
    );
    return NextResponse.json({ ok: true, ...outcome });
  } catch (err) {
    return NextResponse.json(
      { error: "publish_failed", message: err instanceof Error ? err.message : "ভিডিও আপলোড ব্যর্থ হয়েছে।" },
      { status: 400 }
    );
  }
}
