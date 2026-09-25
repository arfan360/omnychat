import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { authenticateCallingDevice } from "@/lib/voice/device-auth";
import { db } from "@/db";
import { aiAgents } from "@/db/schema.ai";
import { workspaces } from "@/db/schema.core";
import { eq, and } from "drizzle-orm";
import { synthesizeSpeech } from "@/lib/voice/cloning";

/**
 * Universal Speech Synthesis Endpoint.
 * Supports:
 * 1. User Dashboard browser requests (via session cookie)
 * 2. Android Gateway Phone calls (via x-device-token header)
 * 3. Public Web Widget requests (via valid body.workspaceId)
 */
export async function POST(req: NextRequest) {
  let workspaceId: string | null = null;

  // 1. Check Device Token authentication (Android Companion Gateway)
  const deviceToken = req.headers.get("x-device-token") || req.headers.get("authorization");
  if (deviceToken) {
    try {
      const authDevice = await authenticateCallingDevice(req);
      workspaceId = authDevice.workspaceId;
    } catch {
      // Fallback
    }
  }

  // 2. Check User Session authentication (Browser / Computer)
  if (!workspaceId) {
    const session = await getSession();
    if (session) {
      const context = await getActiveWorkspaceContext(session.userId);
      if (context) {
        workspaceId = context.activeWorkspace.id;
      }
    }
  }

  const body = await req.json().catch(() => ({}));

  // 3. Check public widget workspaceId validation
  if (!workspaceId && body.workspaceId) {
    const [ws] = await db
      .select({ id: workspaces.id })
      .from(workspaces)
      .where(eq(workspaces.id, body.workspaceId))
      .limit(1);
    if (ws) {
      workspaceId = ws.id;
    }
  }

  if (!workspaceId) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }
  const text = (body.text as string)?.trim();
  let voiceId = (body.voiceId as string)?.trim();

  if (!text) {
    return NextResponse.json({ error: "Text is required" }, { status: 400 });
  }

  // If voiceId not explicitly passed, load agent's configured voiceId for this workspace
  if (!voiceId) {
    const [agent] = await db
      .select({ voiceId: aiAgents.voiceId })
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.isActive, true)))
      .limit(1);

    voiceId = agent?.voiceId || "";
  }

  const audioBuffer = await synthesizeSpeech({ text, voiceId: voiceId || "default" });
  if (audioBuffer) {
    return new NextResponse(new Uint8Array(audioBuffer), {
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": audioBuffer.length.toString(),
        "Cache-Control": "public, max-age=3600",
      },
    });
  }

  // Fallback to client-side speech synthesis
  return NextResponse.json({ fallback: true, text, voiceId });
}
