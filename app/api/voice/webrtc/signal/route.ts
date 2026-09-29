import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiCalls } from "@/db/schema.voice";
import { and, eq, notInArray } from "drizzle-orm";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";

const ENDED_STATUSES = ["completed", "failed", "missed"] as const;

const SignalPostSchema = z.object({
  callId: z.string().uuid(),
  role: z.enum(["agent", "customer"]),
  type: z.enum(["offer", "answer", "candidate", "leave"]),
  data: z.unknown().optional(),
});

/** Per-call ceiling so an unauthenticated peer cannot grow the in-memory store without bound. */
const MAX_SIGNALS_PER_CALL = 64;

/**
 * The agent side of the channel is a dashboard operator, so it must carry a
 * session that can see this call's workspace. Without this, `role` was a free
 * body/query parameter: anyone could post as `agent` (injecting an SDP offer
 * straight into the customer's peer connection) or poll as `customer` to read
 * the agent's SDP/ICE candidates. The widget side stays anonymous by design.
 */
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

interface SignalItem {
  id: string;
  sender: "agent" | "customer";
  type: "offer" | "answer" | "candidate" | "leave";
  data: unknown;
  timestamp: number;
}

// In-memory global store to survive HMR in dev and share across requests in Node
const globalSignals = globalThis as unknown as {
  _webrtcSignals?: Map<string, SignalItem[]>;
};
if (!globalSignals._webrtcSignals) {
  globalSignals._webrtcSignals = new Map();
}
const signalStore = globalSignals._webrtcSignals;

// Periodically clean up calls older than 10 minutes
function cleanupOldCalls() {
  const now = Date.now();
  for (const [callId, signals] of signalStore.entries()) {
    const recent = signals.filter((s) => now - s.timestamp < 600000);
    if (recent.length === 0) {
      signalStore.delete(callId);
    } else {
      signalStore.set(callId, recent);
    }
  }
}

/**
 * GET /api/voice/webrtc/signal?callId=...&role=agent|customer&since=timestamp
 * Polls for new signals sent by the OTHER peer.
 */
export async function GET(req: NextRequest) {
  cleanupOldCalls();

  const { searchParams } = new URL(req.url);
  const callId = searchParams.get("callId");
  const role = searchParams.get("role") as "agent" | "customer" | null;
  const since = Number(searchParams.get("since") || "0");

  if (!callId || (role !== "agent" && role !== "customer")) {
    return NextResponse.json({ error: "Missing callId or role" }, { status: 400 });
  }

  if (role === "agent" && !(await assertAgentPeer(callId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const allSignals = signalStore.get(callId) || [];
  // Return signals sent by the counterpart
  const targetSender = role === "agent" ? "customer" : "agent";
  const newSignals = allSignals.filter(
    (s) => s.sender === targetSender && s.timestamp >= since
  );

  return NextResponse.json({
    signals: newSignals,
    serverTime: Date.now(),
  });
}

/**
 * POST /api/voice/webrtc/signal
 * Sends offer, answer, ice-candidate, or leave signal.
 *
 * Binds the signal to a real, still-live `ai_calls` row so neither peer can
 * spoof a channel for an arbitrary callId.
 */
export async function POST(req: NextRequest) {
  cleanupOldCalls();

  const body = await req.json().catch(() => ({}));
  const parsed = SignalPostSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid signal parameters" }, { status: 400 });
  }

  const { callId, role, type, data } = parsed.data;

  const [call] = await db
    .select({ id: aiCalls.id })
    .from(aiCalls)
    .where(
      and(
        eq(aiCalls.id, callId),
        notInArray(aiCalls.status, [...ENDED_STATUSES])
      )
    )
    .limit(1);

  if (!call) {
    return NextResponse.json({ error: "Call not found or already ended" }, { status: 410 });
  }

  // Only a real dashboard operator may act as the agent peer; the customer
  // peer remains anonymous so the embedded widget can still signal.
  if (role === "agent" && !(await assertAgentPeer(callId))) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const signalItem: SignalItem = {
    id: `${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    sender: role,
    type,
    data: data ?? null,
    timestamp: Date.now(),
  };

  const current = signalStore.get(callId) || [];
  current.push(signalItem);
  if (current.length > MAX_SIGNALS_PER_CALL) {
    current.splice(0, current.length - MAX_SIGNALS_PER_CALL);
  }
  signalStore.set(callId, current);

  // If leaving, keep for short while then purge
  if (type === "leave") {
    setTimeout(() => {
      signalStore.delete(callId);
    }, 15000);
  }

  return NextResponse.json({
    success: true,
    signalId: signalItem.id,
    serverTime: signalItem.timestamp,
  });
}
