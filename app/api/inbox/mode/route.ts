import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { conversations } from "@/db/schema.channels";
import { eq, and } from "drizzle-orm";

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const formData = await request.formData();
  const conversationId = String(formData.get("conversationId") || "");
  const nextMode = String(formData.get("nextMode") || "ai") as "ai" | "human";

  if (!conversationId) {
    return NextResponse.json({ error: "Missing conversationId" }, { status: 400 });
  }

  await db
    .update(conversations)
    .set({ mode: nextMode })
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)));

  return NextResponse.json({ ok: true, mode: nextMode });
}
