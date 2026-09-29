import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { and, eq } from "drizzle-orm";
import { throttle } from "@/lib/rate-limit";
import { z } from "zod";

const AudioSchema = z.object({
  callId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  audioBase64: z.string().min(10).max(500_000),
});

/**
 * Public API for customer widget to upload voice audio chunks during a human-agent call.
 * Enables the agent dashboard to hear the customer actual voice (not synthesized text).
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = AudioSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid parameters" }, { status: 400 });
  }

  const { callId, workspaceId, audioBase64 } = parsed.data;

  const throttled = throttle(req, "widget:audio", 120, 60_000, workspaceId);
  if (throttled) return throttled;

  const [call] = await db
    .select({ id: aiCalls.id, status: aiCalls.status, transferredTo: aiCalls.transferredTo })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call) return NextResponse.json({ error: "Call not found" }, { status: 404 });
  if (!call.transferredTo) return NextResponse.json({ skipped: true });
  if (call.status === "completed" || call.status === "failed") {
    return NextResponse.json({ error: "Call ended" }, { status: 410 });
  }

  await db.insert(aiCallMessages).values({
    callId,
    workspaceId,
    speaker: "customer",
    transcriptText: "CUSTOMER_AUDIO_BASE64:" + audioBase64,
  });

  return NextResponse.json({ success: true });
}