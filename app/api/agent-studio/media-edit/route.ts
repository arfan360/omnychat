import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import {
  editImageWithFfmpeg,
  editOrGenerateImageWithAi,
  editVideoWithFfmpeg,
  generateVideoWithVeo,
  isFfmpegAvailable,
  probeMediaInfo,
} from "@/lib/agent-studio/media-editor";

export const runtime = "nodejs";
export const maxDuration = 180;

const RegionSchema = z.object({
  xPct: z.number().min(0).max(100),
  yPct: z.number().min(0).max(100),
  wPct: z.number().min(0.1).max(100),
  hPct: z.number().min(0.1).max(100),
  note: z.string().max(300).optional(),
});

const BodySchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("status"),
  }),
  z.object({
    action: z.literal("probe"),
    sourceType: z.enum(["studio", "local"]).default("studio"),
    filePath: z.string().min(1).max(600),
  }),
  z.object({
    action: z.literal("video_edit"),
    sourceType: z.enum(["studio", "local"]).default("studio"),
    filePath: z.string().min(1).max(600),
    operation: z.enum([
      "trim",
      "trim_subtitle",
      "resize",
      "speed",
      "mute",
      "extract_audio",
      "thumbnail",
      "text_overlay",
      "adjust",
      "rotate",
      "compress",
    ]),
    startTime: z.string().optional(),
    endTime: z.string().optional(),
    duration: z.number().positive().optional(),
    subtitleText: z.string().max(50_000).optional(),
    preset: z.enum(["youtube_16_9", "shorts_9_16", "reels_9_16", "square_1_1", "hd_720p"]).optional(),
    width: z.number().int().optional(),
    height: z.number().int().optional(),
    speedFactor: z.number().optional(),
    text: z.string().max(240).optional(),
    textPosition: z.enum(["top", "center", "bottom"]).optional(),
    fontSize: z.number().int().optional(),
    fontColor: z.string().optional(),
    brightness: z.number().optional(),
    contrast: z.number().optional(),
    saturation: z.number().optional(),
    rotateDegrees: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
    crf: z.number().int().optional(),
  }),
  z.object({
    action: z.literal("image_edit"),
    sourceType: z.enum(["studio", "local"]).default("studio"),
    filePath: z.string().min(1).max(600),
    operation: z.enum(["crop", "resize", "rotate", "adjust", "blur_region", "text_overlay", "convert"]),
    region: RegionSchema.optional(),
    width: z.number().int().optional(),
    height: z.number().int().optional(),
    rotateDegrees: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
    brightness: z.number().optional(),
    contrast: z.number().optional(),
    saturation: z.number().optional(),
    blurStrength: z.number().optional(),
    text: z.string().max(240).optional(),
    textPosition: z.enum(["top", "center", "bottom"]).optional(),
    fontSize: z.number().int().optional(),
    fontColor: z.string().optional(),
    outputFormat: z.enum(["png", "jpg", "webp"]).optional(),
  }),
  z.object({
    action: z.literal("ai_image_edit"),
    prompt: z.string().min(2).max(2000),
    sourceStudioPath: z.string().max(400).optional(),
    annotatedDataUrl: z.string().max(6_000_000).optional(),
    regions: z.array(RegionSchema).max(10).optional(),
  }),
  z.object({
    action: z.literal("ai_video_generate"),
    prompt: z.string().min(3).max(2000),
    aspectRatio: z.enum(["16:9", "9:16"]).default("16:9"),
  }),
]);

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন মিডিয়া এডিট করতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = BodySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid_payload", message: "সঠিক মিডিয়া এডিট নির্দেশনা পাঠান।" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  try {
    if (data.action === "status") {
      return NextResponse.json({ ffmpegAvailable: await isFfmpegAvailable() });
    }
    if (data.action === "probe") {
      return NextResponse.json({
        info: await probeMediaInfo(context.activeWorkspace.id, data.sourceType, data.filePath),
      });
    }
    if (data.action === "video_edit") {
      const res = await editVideoWithFfmpeg(context.activeWorkspace.id, data);
      return NextResponse.json({ ok: true, ...res });
    }
    if (data.action === "image_edit") {
      const res = await editImageWithFfmpeg(context.activeWorkspace.id, data);
      return NextResponse.json({ ok: true, ...res });
    }
    if (data.action === "ai_image_edit") {
      const res = await editOrGenerateImageWithAi(context.activeWorkspace.id, data);
      return NextResponse.json({ ok: true, ...res });
    }
    if (data.action === "ai_video_generate") {
      const res = await generateVideoWithVeo(context.activeWorkspace.id, data);
      return NextResponse.json({ ok: true, ...res });
    }
    return NextResponse.json({ error: "unsupported_action" }, { status: 400 });
  } catch (err) {
    return NextResponse.json(
      { error: "edit_failed", message: err instanceof Error ? err.message : "মিডিয়া এডিট ব্যর্থ হয়েছে।" },
      { status: 400 }
    );
  }
}
