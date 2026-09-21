import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiAgents } from "@/db/schema.ai";
import { eq, and } from "drizzle-orm";
import { synthesizeSpeech } from "@/lib/voice/cloning";

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No active workspace" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const text = (body.text as string)?.trim();
  let voiceId = (body.voiceId as string)?.trim();

  if (!text) {
    return NextResponse.json({ error: "Text is required" }, { status: 400 });
  }

  // If voiceId not explicitly passed, load agent's configured voiceId
  if (!voiceId) {
    const [agent] = await db
      .select({ voiceId: aiAgents.voiceId })
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, context.activeWorkspace.id), eq(aiAgents.isActive, true)))
      .limit(1);

    voiceId = agent?.voiceId || "";
  }

  if (voiceId) {
    const audioBuffer = await synthesizeSpeech({ text, voiceId });
    if (audioBuffer) {
      return new NextResponse(new Uint8Array(audioBuffer), {
        headers: {
          "Content-Type": "audio/mpeg",
          "Content-Length": audioBuffer.length.toString(),
          "Cache-Control": "public, max-age=3600",
        },
      });
    }
  }

  // Fallback to client-side speech synthesis
  return NextResponse.json({ fallback: true, text, voiceId });
}
