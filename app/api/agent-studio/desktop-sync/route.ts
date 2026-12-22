import { NextRequest, NextResponse } from "next/server";
import { verifyDesktopHelperToken } from "@/lib/agent-studio/desktop-token";
import { writeStudioBinaryFile } from "@/lib/agent-studio/workspace-files";
import {
  listPublishChannels,
  publishVideoToPlatforms,
  SOCIAL_PLATFORMS,
  type SocialPlatform,
} from "@/lib/social/video-publisher";

export const runtime = "nodejs";
export const maxDuration = 180;

function authWorkspace(req: NextRequest): string | null {
  const token =
    req.headers.get("x-desktop-token") ||
    req.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ||
    null;
  return verifyDesktopHelperToken(token);
}

/**
 * Health check & connected publishing platform status for Desktop Helper App.
 */
export async function GET(req: NextRequest) {
  const workspaceId = authWorkspace(req);
  if (!workspaceId) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Invalid or missing X-Desktop-Token." },
      { status: 401 }
    );
  }

  try {
    const channels = await listPublishChannels(workspaceId);
    return NextResponse.json({
      ok: true,
      workspaceId,
      connectedPlatforms: channels
        .filter((c) => c.status === "connected")
        .map((c) => ({ platform: c.platform, displayName: c.displayName })),
    });
  } catch (err) {
    return NextResponse.json(
      { error: "status_failed", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}

/**
 * Receives a video file from the local Desktop Helper Agent (even when the
 * browser is closed), stores it in the workspace Agent File Studio, and
 * optionally auto-publishes it via the real official social APIs.
 */
export async function POST(req: NextRequest) {
  const workspaceId = authWorkspace(req);
  if (!workspaceId) {
    return NextResponse.json(
      { error: "Unauthorized", message: "Invalid or missing X-Desktop-Token." },
      { status: 401 }
    );
  }

  const contentType = req.headers.get("content-type") || "";
  if (!contentType.includes("multipart/form-data")) {
    return NextResponse.json(
      { error: "invalid_content_type", message: "Send multipart/form-data with 'file'." },
      { status: 400 }
    );
  }

  try {
    const formData = await req.formData();
    const file = formData.get("file");
    if (!(file instanceof File)) {
      return NextResponse.json({ error: "missing_file", message: "No video file provided." }, { status: 400 });
    }

    const rawName = file.name || `desktop-video-${Date.now()}.mp4`;
    const title = String(formData.get("title") || rawName.replace(/\.[^.]+$/, "")).trim().slice(0, 255);
    const description = String(formData.get("description") || title).trim().slice(0, 5000);
    const privacyRaw = String(formData.get("privacy") || "private");
    const privacy: "public" | "unlisted" | "private" =
      privacyRaw === "public" || privacyRaw === "unlisted" ? privacyRaw : "private";
    const autoPublish = String(formData.get("autoPublish") ?? "true") !== "false";
    const whatsappRecipient = String(formData.get("whatsappRecipient") || "").trim() || undefined;

    const platformsRaw = String(formData.get("platforms") || "facebook,youtube");
    const parsedPlatforms = platformsRaw
      .split(",")
      .map((s) => s.trim().toLowerCase())
      .filter((s): s is SocialPlatform => (SOCIAL_PLATFORMS as readonly string[]).includes(s));

    const bytes = Buffer.from(await file.arrayBuffer());
    const safeFileName = `${Date.now()}-${rawName.replace(/[^a-zA-Z0-9._-]/g, "_")}`;
    const studioRelPath = `desktop-uploads/${safeFileName}`;
    const saved = await writeStudioBinaryFile(workspaceId, studioRelPath, bytes);

    if (!autoPublish || parsedPlatforms.length === 0) {
      return NextResponse.json({
        ok: true,
        storedOnly: true,
        file: saved,
        results: [],
      });
    }

    const outcome = await publishVideoToPlatforms(
      workspaceId,
      {
        sourceType: "studio",
        filePath: saved.path,
        platforms: parsedPlatforms,
        title,
        description,
        privacy,
        whatsappRecipient,
      },
      "desktop-helper"
    );

    return NextResponse.json({
      ok: true,
      file: saved,
      results: outcome.results,
    });
  } catch (err) {
    return NextResponse.json(
      { error: "sync_failed", message: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }
}
