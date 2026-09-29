import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiCalls } from "@/db/schema.voice";
import { and, eq, notInArray } from "drizzle-orm";
import { deriveCallPhase, isTerminalStatus, reclaimStaleTransfer } from "@/lib/voice/call-state";

const ENDED_STATUSES = ["completed", "failed", "missed"] as const;

/**
 * Public Web Voice Call Status API for Visitor Widget.
 * Returns the current call status, whether an agent answered, or if it ended.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const callId = searchParams.get("callId");
  const workspaceId = searchParams.get("workspaceId");

  if (!callId || !workspaceId) {
    return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
  }

  // A transfer nobody picks up must eventually hand the call back to the AI.
  await reclaimStaleTransfer(callId, workspaceId);

  const [call] = await db
    .select({
      id: aiCalls.id,
      status: aiCalls.status,
      transferredTo: aiCalls.transferredTo,
      durationSeconds: aiCalls.durationSeconds,
    })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call) {
    return NextResponse.json({ error: "Call not found" }, { status: 404 });
  }

  return NextResponse.json({
    status: call.status,
    phase: deriveCallPhase(call.status, call.transferredTo),
    transferredTo: call.transferredTo,
    isAnsweredByAgent: !!call.transferredTo,
    isEnded: isTerminalStatus(call.status),
    durationSeconds: call.durationSeconds,
  });
}

/**
 * End call endpoint.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const { callId, workspaceId, durationSeconds } = body;

  if (!callId || !workspaceId) {
    return NextResponse.json({ error: "Missing parameters" }, { status: 400 });
  }

  const [ended] = await db
    .update(aiCalls)
    .set({
      status: "completed",
      endedAt: new Date(),
      durationSeconds: durationSeconds || 0,
    })
    .where(
      and(
        eq(aiCalls.id, callId),
        eq(aiCalls.workspaceId, workspaceId),
        notInArray(aiCalls.status, [...ENDED_STATUSES])
      )
    )
    .returning({ id: aiCalls.id });

  return NextResponse.json({ success: true, alreadyEnded: !ended });
}
