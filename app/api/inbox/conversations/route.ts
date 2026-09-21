import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { conversations } from "@/db/schema.channels";
import { eq, and } from "drizzle-orm";

/**
 * DELETE /api/inbox/conversations?conversationId=...
 * Permanently deletes a conversation and its messages.
 * Strictly scoped to the authenticated workspace.
 */
export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const { searchParams } = new URL(request.url);
  const conversationId = searchParams.get("conversationId");

  if (!conversationId) {
    return NextResponse.json({ error: "Missing conversationId" }, { status: 400 });
  }

  // Delete conversation strictly within this workspace
  const deleted = await db
    .delete(conversations)
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
    .returning({ id: conversations.id });

  if (deleted.length === 0) {
    return NextResponse.json({ error: "Conversation not found or already deleted" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, message: "কনভারসেশন সফলভাবে মুছে ফেলা হয়েছে।" });
}
