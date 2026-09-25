import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { eq, and, asc } from "drizzle-orm";
import { z } from "zod";

const QuerySchema = z.object({
  callId: z.string().uuid(),
  workspaceId: z.string().uuid(),
});

/**
 * Public Web Voice Turn Polling API for Website Visitors during a live call.
 * Allows customer widget to stream new messages spoken by the human agent or AI in real time.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const parsed = QuerySchema.safeParse({
    callId: searchParams.get("callId"),
    workspaceId: searchParams.get("workspaceId"),
  });

  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid parameters" }, { status: 400 });
  }

  const { callId, workspaceId } = parsed.data;

  // Verify call exists for workspace
  const [call] = await db
    .select({ id: aiCalls.id, status: aiCalls.status, transferredTo: aiCalls.transferredTo })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call) {
    return NextResponse.json({ error: "Call not found" }, { status: 404 });
  }

  const messages = await db
    .select({
      id: aiCallMessages.id,
      speaker: aiCallMessages.speaker,
      transcriptText: aiCallMessages.transcriptText,
      createdAt: aiCallMessages.createdAt,
    })
    .from(aiCallMessages)
    .where(and(eq(aiCallMessages.callId, callId), eq(aiCallMessages.workspaceId, workspaceId)))
    .orderBy(asc(aiCallMessages.createdAt));

  return NextResponse.json({
    callStatus: call.status,
    transferredTo: call.transferredTo,
    messages,
  });
}
