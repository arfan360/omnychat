import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { generateCatalogLandingPage, generateCreatorVideoPackage } from "@/lib/ai/super-app-brain";
import { listSocialPlatformStatuses } from "@/lib/social/adapter";
import { throttle } from "@/lib/rate-limit";

const GenerateSchema = z.discriminatedUnion("studio", [
  z.object({
    studio: z.literal("video_seo"),
    topic: z.string().trim().min(3).max(400),
    platform: z.enum(["youtube", "facebook", "tiktok"]).default("youtube"),
    language: z.enum(["bn", "en", "banglish"]).default("bn"),
  }),
  z.object({
    studio: z.literal("web_builder"),
    prompt: z.string().trim().min(5).max(1500),
  }),
]);

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  return NextResponse.json({ ok: true, platforms: listSocialPlatformStatuses() });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const throttled = throttle(req, "studio:generate", 20, 60_000, wsId);
  if (throttled) return throttled;

  const parsed = GenerateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক প্রম্পট বা টপিক দিন।" }, { status: 400 });

  try {
    if (parsed.data.studio === "video_seo") {
      const result = await generateCreatorVideoPackage({
        workspaceId: wsId,
        topic: parsed.data.topic,
        platform: parsed.data.platform,
        language: parsed.data.language,
      });
      return NextResponse.json(result);
    }

    const result = await generateCatalogLandingPage({
      workspaceId: wsId,
      prompt: parsed.data.prompt,
      storeName: context.activeWorkspace.name,
    });
    return NextResponse.json(result);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "AI generation failed" },
      { status: 500 }
    );
  }
}
