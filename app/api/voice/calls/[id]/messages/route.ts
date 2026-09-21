import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiCallMessages, aiCalls } from "@/db/schema.voice";
import { eq, and, asc } from "drizzle-orm";

/**
 * Returns turn-by-turn spoken dialog for a given call ID.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { id: callId } = await params;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  // Verify call belongs to this workspace
  const [call] = await db
    .select({ id: aiCalls.id })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call) return NextResponse.json({ error: "Call not found" }, { status: 404 });

  const messages = await db
    .select({
      id: aiCallMessages.id,
      speaker: aiCallMessages.speaker,
      transcriptText: aiCallMessages.transcriptText,
      createdAt: aiCallMessages.createdAt,
    })
    .from(aiCallMessages)
    .where(eq(aiCallMessages.callId, callId))
    .orderBy(asc(aiCallMessages.createdAt));

  return NextResponse.json({ messages });
}
