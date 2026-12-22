import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { conversations } from "@/db/schema.channels";
import { and, eq } from "drizzle-orm";

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const { conversationId, hours } = await req.json();
  if (!conversationId) return NextResponse.json({ error: "Conversation ID required" }, { status: 400 });

  const snoozeUntil = hours > 0 ? new Date(Date.now() + Number(hours) * 3600 * 1000) : null;

  await db
    .update(conversations)
    .set({ snoozeUntil })
    .where(
      and(
        eq(conversations.id, conversationId),
        eq(conversations.workspaceId, context.activeWorkspace.id)
      )
    );

  return NextResponse.json({ success: true, snoozeUntil });
}
