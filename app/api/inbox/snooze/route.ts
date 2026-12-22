import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { conversations } from "@/db/schema.channels";
import { and, eq } from "drizzle-orm";

const SnoozeSchema = z.object({
  conversationId: z.string().uuid(),
  hours: z.number().finite().min(0).max(720),
});

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const rawBody = await req.json().catch(() => ({}));
  const parsed = SnoozeSchema.safeParse({
    conversationId: rawBody?.conversationId,
    hours: Number(rawBody?.hours ?? 0),
  });
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid conversationId or hours" }, { status: 400 });
  }

  const { conversationId, hours } = parsed.data;
  const snoozeUntil = hours > 0 ? new Date(Date.now() + hours * 3600 * 1000) : null;

  const updated = await db
    .update(conversations)
    .set({ snoozeUntil })
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
    .returning({ id: conversations.id });

  if (updated.length === 0) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  return NextResponse.json({ success: true, snoozeUntil });
}
