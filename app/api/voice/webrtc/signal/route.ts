import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiCalls, webrtcSignals } from "@/db/schema.voice";
import { and, asc, eq, gte, lt, notInArray, count } from "drizzle-orm";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { throttle } from "@/lib/rate-limit";

const ENDED_STATUSES = ["completed", "failed", "missed"] as const;
const MAX_SIGNALS_PER_CALL = 128;
const SIGNAL_TTL_MS = 10 * 60 * 1000; // 10 minutes

const SignalPostSchema = z.object({
  callId: z.string().uuid(),
  role: z.enum(["agent", "customer"]),
  type: z.enum(["offer", "answer", "candidate", "leave"]),
  data: z.unknown().optional(),
});

async function assertAgentPeer(callId: string): Promise<boolean> {
  const session = await getSession();
  if (!session) return false;
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return false;
  const [call] = await db
    .select({ workspaceId: aiCalls.workspaceId })
    .from(aiCalls)
    .where(eq(aiCalls.id, callId))
    .limit(1);
  return !!call && call.workspaceId === context.activeWorkspace.id;
}

async function cleanupExpiredSignals() {
  try {
    const cutoff = Date.now() - SIGNAL_TTL_MS;
    await db.delete(webrtcSignals).where(lt(webrtcSignals.timestampMs, cutoff));
  } catch {
    // Non-fatal cleanup error
  }
}

/**
 * GET /api/voice/webrtc/signal?callId=...&role=agent|customer&since=timestamp
 * Persistent Postgres-backed signaling — survives restarts and multi-instance deploys.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const callId = searchParams.get("callId");
  const role = searchParams.get("role") as "agent" | "customer" | null;
  const since = Number(searchParams.get("since") || "0");

  if (!callId || !z.string().uuid().safeParse(callId).success || (role !== "agent" && role !== "customer")) {
    return NextResponse.json({ error: "Missing or invalid callId or role" }, { status: 400 });
  }

  if (role === "agent" && !(await assertAgentPeer(callId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (role === "customer") {
    const throttled = throttle(req, "webrtc:get", 120, 60_000, callId);
    if (throttled) return throttled;
    const [activeCall] = await db
      .select({ id: aiCalls.id })
      .from(aiCalls)
      .where(and(eq(aiCalls.id, callId), notInArray(aiCalls.status, [...ENDED_STATUSES])))
      .limit(1);
    if (!activeCall) {
      return NextResponse.json({ error: "Call not found or already ended" }, { status: 410 });
    }
  }

  const targetSender = role === "agent" ? "customer" : "agent";
  const rows = await db
    .select({
      id: webrtcSignals.id,
      sender: webrtcSignals.sender,
      type: webrtcSignals.type,
      data: webrtcSignals.data,
      timestamp: webrtcSignals.timestampMs,
    })
    .from(webrtcSignals)
    .where(
      and(
        eq(webrtcSignals.callId, callId),
        eq(webrtcSignals.sender, targetSender),
        gte(webrtcSignals.timestampMs, Number.isFinite(since) ? since : 0)
      )
    )
    .orderBy(asc(webrtcSignals.timestampMs))
    .limit(64);

  return NextResponse.json({
    signals: rows,
    serverTime: Date.now(),
  });
}

/**
 * POST /api/voice/webrtc/signal
 * Sends offer, answer, ice-candidate, or leave signal stored in Postgres.
 */
export async function POST(req: NextRequest) {
  // Periodic best-effort expiry cleanup (~10% of writes)
  if (Math.random() < 0.1) {
    void cleanupExpiredSignals();
  }

  const body = await req.json().catch(() => ({}));
  const parsed = SignalPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid signal parameters" }, { status: 400 });
  }

  const { callId, role, type, data } = parsed.data;

  const [call] = await db
    .select({ id: aiCalls.id })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), notInArray(aiCalls.status, [...ENDED_STATUSES])))
    .limit(1);

  if (!call) {
    return NextResponse.json({ error: "Call not found or already ended" }, { status: 410 });
  }

  if (role === "agent" && !(await assertAgentPeer(callId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  if (role === "customer") {
    const throttled = throttle(req, "webrtc:post", 60, 60_000, callId);
    if (throttled) return throttled;
  }

  // Enforce per-call ceiling so anonymous peers cannot flood the table
  const [cntRow] = await db
    .select({ value: count() })
    .from(webrtcSignals)
    .where(eq(webrtcSignals.callId, callId));
  if (Number(cntRow?.value ?? 0) >= MAX_SIGNALS_PER_CALL && type !== "leave") {
    return NextResponse.json({ error: "Signal limit reached for this call" }, { status: 429 });
  }

  const ts = Date.now();
  const [inserted] = await db
    .insert(webrtcSignals)
    .values({
      callId,
      sender: role,
      type,
      data: data ?? null,
      timestampMs: ts,
    })
    .returning({ id: webrtcSignals.id });

  // If leaving, clean up older signals for this call
  if (type === "leave") {
    await db
      .delete(webrtcSignals)
      .where(and(eq(webrtcSignals.callId, callId), lt(webrtcSignals.timestampMs, ts)))
      .catch(() => {});
  }

  return NextResponse.json({
    success: true,
    signalId: inserted?.id,
    serverTime: ts,
  });
}
