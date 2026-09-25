import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiCalls } from "@/db/schema.voice";
import { eq, and } from "drizzle-orm";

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
    transferredTo: call.transferredTo,
    isAnsweredByAgent: !!call.transferredTo,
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

  await db
    .update(aiCalls)
    .set({
      status: "completed",
      endedAt: new Date(),
      durationSeconds: durationSeconds || 0,
    })
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)));

  return NextResponse.json({ success: true });
}
