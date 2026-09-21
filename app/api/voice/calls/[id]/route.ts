import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { aiCalls } from "@/db/schema.voice";
import { eq, and } from "drizzle-orm";

/**
 * Permanently deletes a single call and cascades its transcripts/messages.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const { id: callId } = await params;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  await requireWorkspaceRole(session.userId, membership.workspaceId, ["owner", "admin"]);

  // Delete the call (aiCallMessages automatically deleted via CASCADE foreign key)
  const deleted = await db
    .delete(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, membership.workspaceId)))
    .returning({ id: aiCalls.id });

  if (deleted.length === 0) {
    return NextResponse.json({ error: "Call not found or already deleted" }, { status: 404 });
  }

  return NextResponse.json({ success: true, deletedId: callId });
}
