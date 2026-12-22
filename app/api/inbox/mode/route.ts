import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { conversations } from "@/db/schema.channels";
import { eq, and } from "drizzle-orm";

const ModeSchema = z.object({
  conversationId: z.string().uuid(),
  nextMode: z.enum(["ai", "human", "paused"]).optional(),
  status: z.enum(["open", "pending", "resolved"]).optional(),
});

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const contentType = request.headers.get("content-type") || "";
  let raw: Record<string, unknown> = {};
  if (contentType.includes("application/json")) {
    raw = (await request.json().catch(() => ({}))) as Record<string, unknown>;
  } else {
    const formData = await request.formData();
    raw = {
      conversationId: String(formData.get("conversationId") || ""),
      nextMode: formData.get("nextMode") ? String(formData.get("nextMode")) : undefined,
      status: formData.get("status") ? String(formData.get("status")) : undefined,
    };
  }

  const parsed = ModeSchema.safeParse(raw);
  if (!parsed.success || (!parsed.data.nextMode && !parsed.data.status)) {
    return NextResponse.json({ error: "Invalid conversationId, nextMode, or status" }, { status: 400 });
  }

  const { conversationId, nextMode, status } = parsed.data;
  const updateSet: { mode?: "ai" | "human" | "paused"; status?: "open" | "pending" | "resolved"; snoozeUntil?: null } = {};
  if (nextMode) updateSet.mode = nextMode;
  if (status) {
    updateSet.status = status;
    if (status === "resolved") updateSet.snoozeUntil = null;
  }

  const updated = await db
    .update(conversations)
    .set(updateSet)
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
    .returning({ id: conversations.id, mode: conversations.mode, status: conversations.status });

  if (updated.length === 0) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  return NextResponse.json({ ok: true, mode: updated[0].mode, status: updated[0].status });
}
