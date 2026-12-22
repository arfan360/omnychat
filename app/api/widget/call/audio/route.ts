import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const MAX_AUDIO_BASE64_LENGTH = 350_000; // ~250KB raw audio chunk ceiling
const RATE_LIMIT_WINDOW_MS = 10_000;
const MAX_CHUNKS_PER_WINDOW = 16;

const globalRate = globalThis as unknown as {
  _widgetAudioRate?: Map<string, { count: number; resetAt: number }>;
};
if (!globalRate._widgetAudioRate) {
  globalRate._widgetAudioRate = new Map();
}
const audioRateMap = globalRate._widgetAudioRate;

function allowAudioChunk(key: string): boolean {
  const now = Date.now();
  const entry = audioRateMap.get(key);
  if (!entry || now > entry.resetAt) {
    audioRateMap.set(key, { count: 1, resetAt: now + RATE_LIMIT_WINDOW_MS });
    return true;
  }
  if (entry.count >= MAX_CHUNKS_PER_WINDOW) return false;
  entry.count += 1;
  return true;
}

const AudioSchema = z.object({
  callId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  audioBase64: z.string().min(10).max(MAX_AUDIO_BASE64_LENGTH),
});

/**
 * Public API for customer widget to upload voice audio chunks during a human-agent call.
 * Hardened with strict size limit, valid data-URI prefix check, and per-call rate limit.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = AudioSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid or oversized audio payload" }, { status: 400 });
  }

  const { callId, workspaceId, audioBase64 } = parsed.data;
  if (!audioBase64.startsWith("data:audio/")) {
    return NextResponse.json({ error: "Unsupported audio format" }, { status: 400 });
  }

  if (!allowAudioChunk(callId)) {
    return NextResponse.json({ error: "Too many audio chunks" }, { status: 429 });
  }

  const [call] = await db
    .select({ id: aiCalls.id, status: aiCalls.status, transferredTo: aiCalls.transferredTo })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call) return NextResponse.json({ error: "Call not found" }, { status: 404 });
  if (!call.transferredTo) return NextResponse.json({ skipped: true });
  if (call.status === "completed" || call.status === "failed" || call.status === "missed") {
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
