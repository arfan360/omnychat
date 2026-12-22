import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { mediaAssets } from "@/db/schema.media";
import { getCloudinaryConfig, uploadToCloudinary } from "@/lib/media/cloudinary";
import { throttle } from "@/lib/rate-limit";

const MAX_BYTES = 10 * 1024 * 1024; // 10 MB
const ALLOWED_MIME_PREFIXES = ["image/", "video/", "audio/", "application/pdf"];
const PurposeSchema = z
  .enum(["product_image", "business_logo", "chat_attachment", "ai_generated", "marketing", "payment_proof", "return_photo", "general"])
  .default("general");

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const assets = await db
    .select()
    .from(mediaAssets)
    .where(eq(mediaAssets.workspaceId, workspaceId))
    .orderBy(desc(mediaAssets.createdAt))
    .limit(50);

  return NextResponse.json({
    configured: Boolean(getCloudinaryConfig()),
    assets,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const throttled = throttle(req, "media:upload", 30, 60_000, workspaceId);
  if (throttled) return throttled;

  if (!getCloudinaryConfig()) {
    return NextResponse.json(
      { error: "Cloudinary credentials are not configured on the server." },
      { status: 503 }
    );
  }

  const form = await req.formData().catch(() => null);
  if (!form) {
    return NextResponse.json({ error: "Expected multipart/form-data upload." }, { status: 400 });
  }

  const file = form.get("file");
  if (!(file instanceof File)) {
    return NextResponse.json({ error: "Missing 'file' field." }, { status: 400 });
  }
  if (file.size === 0 || file.size > MAX_BYTES) {
    return NextResponse.json({ error: "File must be between 1 byte and 10 MB." }, { status: 400 });
  }

  const mime = file.type || "";
  if (!ALLOWED_MIME_PREFIXES.some((p) => mime.startsWith(p))) {
    return NextResponse.json(
      { error: "Unsupported file type. Allowed: image, video, audio, PDF." },
      { status: 400 }
    );
  }

  const parsedPurpose = PurposeSchema.safeParse(String(form.get("purpose") || "general"));
  const purpose = parsedPurpose.success ? parsedPurpose.data : "general";

  try {
    const uploaded = await uploadToCloudinary({
      file,
      filename: file.name || `upload-${Date.now()}`,
      folder: `omnichat/${workspaceId}/${purpose}`,
      resourceType: mime.startsWith("video/") ? "video" : mime.startsWith("image/") ? "image" : "auto",
    });

    const [asset] = await db
      .insert(mediaAssets)
      .values({
        workspaceId,
        cloudinaryPublicId: uploaded.publicId,
        secureUrl: uploaded.secureUrl,
        resourceType: uploaded.resourceType,
        mimeType: mime || null,
        width: uploaded.width ?? null,
        height: uploaded.height ?? null,
        purpose,
      })
      .returning();

    return NextResponse.json({ ok: true, asset });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Upload failed" },
      { status: 500 }
    );
  }
}
