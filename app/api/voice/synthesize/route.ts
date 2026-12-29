import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { authenticateCallingDevice } from "@/lib/voice/device-auth";
import { db } from "@/db";
import { aiAgents } from "@/db/schema.ai";
import { workspaces } from "@/db/schema.core";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { synthesizeSpeechWithMeta } from "@/lib/voice/cloning";
import { throttle } from "@/lib/rate-limit";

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

  const isAuthenticatedCaller = Boolean(workspaceId);
  // 3. Check public widget workspaceId validation
  if (!workspaceId && body.workspaceId && z.string().uuid().safeParse(body.workspaceId).success) {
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

  // Public widget callers only need a valid workspaceId to reach a paid TTS
  // engine through this endpoint, so cap it per caller + workspace.
  const throttled = throttle(req, "voice:synth", 60, 60_000, workspaceId);
  if (throttled) return throttled;

  let text = (body.text as string)?.trim();
  // Public unauthenticated widget callers may NOT pick arbitrary ElevenLabs voiceIds (prevents cost abuse)
  let voiceId = isAuthenticatedCaller ? (body.voiceId as string)?.trim() : "";

  if (!text) {
    return NextResponse.json({ error: "Text is required" }, { status: 400 });
  }

  if (text.length > 1000) {
    text = text.slice(0, 1000);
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

  // Hard deadline: every provider tier (ElevenLabs / Edge TTS / Google) is
  // allowed to hang with no timeout of its own, and one such hang was measured
  // at 5.1 minutes in production. Anything past this hands the request back to
  // the browser's speechSynthesis so the call never dead-airs.
  const SYNTHESIS_DEADLINE_MS = 10000;
  const lang = typeof body.lang === "string" ? body.lang.trim().slice(0, 10) : undefined;
  const gender = body.gender === "male" || body.gender === "female" ? body.gender : undefined;
  let synthResult: { audio: Buffer; provider: string } | null = null;
  try {
    const pending = synthesizeSpeechWithMeta({ text, voiceId: voiceId || "default", lang, gender }).catch((err) => {
      console.error("[TTS] synthesizeSpeech rejected:", err);
      return null;
    });
    synthResult = await Promise.race([
      pending,
      new Promise<null>((resolve) => setTimeout(() => resolve(null), SYNTHESIS_DEADLINE_MS)),
    ]);
  } catch (err) {
    console.error("[TTS] synthesizeSpeech threw:", err);
  }

  if (synthResult?.audio) {
    return new NextResponse(new Uint8Array(synthResult.audio), {
      headers: {
        "Content-Type": "audio/mpeg",
        "Content-Length": synthResult.audio.length.toString(),
        "X-TTS-Provider": synthResult.provider,
        "Cache-Control": "public, max-age=3600",
      },
    });
  }

  // Fallback to client-side speech synthesis
  return NextResponse.json({ fallback: true, text, voiceId });
}
