import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { aiActivityLog, conversations, messages } from "@/db/schema.channels";
import { sendOutboundConversationMessage } from "@/lib/messaging/outbound";

export const runtime = "nodejs";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("schedule"),
    conversationId: z.string().uuid(),
    hours: z.number().min(0.1).max(720),
    messageText: z.string().min(1).max(2000),
  }),
  z.object({
    action: z.literal("cancel"),
    id: z.string().uuid(),
  }),
  z.object({
    action: z.literal("dispatch_due"),
  }),
]);

/**
 * GET /api/inbox/follow-up
 * Lists pending scheduled follow-up messages for the active workspace.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  const convId = new URL(req.url).searchParams.get("conversationId");

  const rows = await db
    .select({
      id: pendingAiActions.id,
      conversationId: pendingAiActions.conversationId,
      actionSummary: pendingAiActions.actionSummary,
      payload: pendingAiActions.payload,
      status: pendingAiActions.status,
      createdAt: pendingAiActions.createdAt,
    })
    .from(pendingAiActions)
    .where(
      convId
        ? and(
            eq(pendingAiActions.workspaceId, workspaceId),
            eq(pendingAiActions.toolName, "scheduled_followup"),
            eq(pendingAiActions.status, "pending"),
            eq(pendingAiActions.conversationId, convId)
          )
        : and(
            eq(pendingAiActions.workspaceId, workspaceId),
            eq(pendingAiActions.toolName, "scheduled_followup"),
            eq(pendingAiActions.status, "pending")
          )
    )
    .orderBy(desc(pendingAiActions.createdAt))
    .limit(50);

  return NextResponse.json({ items: rows });
}

/**
 * POST /api/inbox/follow-up
 * Schedules a real follow-up message for a later time, cancels one, or dispatches any due messages.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await req.json().catch(() => ({}));
  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "সঠিক সময় ও মেসেজ দিন।" }, { status: 400 });
  }

  const payload = parsed.data;

  if (payload.action === "schedule") {
    const [conv] = await db
      .select({ id: conversations.id })
      .from(conversations)
      .where(and(eq(conversations.id, payload.conversationId), eq(conversations.workspaceId, workspaceId)))
      .limit(1);
    if (!conv) return NextResponse.json({ error: "Conversation not found" }, { status: 404 });

    const sendAt = new Date(Date.now() + payload.hours * 3600 * 1000);
    const expiresAt = new Date(sendAt.getTime() + 7 * 86400 * 1000);

    const [created] = await db
      .insert(pendingAiActions)
      .values({
        workspaceId,
        conversationId: payload.conversationId,
        toolName: "scheduled_followup",
        requestedScope: "messages.send",
        actionSummary: payload.messageText.slice(0, 140),
        payload: { messageText: payload.messageText.trim(), sendAt: sendAt.toISOString() },
        status: "pending",
        expiresAt,
      })
      .returning();

    await db
      .update(conversations)
      .set({ snoozeUntil: sendAt })
      .where(and(eq(conversations.id, payload.conversationId), eq(conversations.workspaceId, workspaceId)));

    return NextResponse.json({ ok: true, item: created, snoozeUntil: sendAt.toISOString() });
  }

  if (payload.action === "cancel") {
    const cancelled = await db
      .update(pendingAiActions)
      .set({ status: "rejected", decidedBy: session.userId, decidedAt: new Date() })
      .where(
        and(
          eq(pendingAiActions.id, payload.id),
          eq(pendingAiActions.workspaceId, workspaceId),
          eq(pendingAiActions.toolName, "scheduled_followup"),
          eq(pendingAiActions.status, "pending")
        )
      )
      .returning({ id: pendingAiActions.id });
    if (cancelled.length === 0) {
      return NextResponse.json({ error: "Follow-up not found or already processed" }, { status: 404 });
    }
    return NextResponse.json({ ok: true });
  }

  // Dispatch any follow-up messages whose `sendAt` has arrived
  const pendingRows = await db
    .select()
    .from(pendingAiActions)
    .where(
      and(
        eq(pendingAiActions.workspaceId, workspaceId),
        eq(pendingAiActions.toolName, "scheduled_followup"),
        eq(pendingAiActions.status, "pending")
      )
    )
    .limit(50);

  let sentCount = 0;
  let failedCount = 0;
  const now = Date.now();

  for (const row of pendingRows) {
    const data = row.payload as { messageText?: string; sendAt?: string };
    const dueMs = data?.sendAt ? new Date(data.sendAt).getTime() : NaN;
    if (!row.conversationId || !data?.messageText || !Number.isFinite(dueMs) || dueMs > now) continue;

    // Atomically claim row before outbound send so concurrent requests never double-send
    const claimed = await db
      .update(pendingAiActions)
      .set({ status: "approved", decidedBy: session.userId, decidedAt: new Date() })
      .where(and(eq(pendingAiActions.id, row.id), eq(pendingAiActions.workspaceId, workspaceId), eq(pendingAiActions.status, "pending")))
      .returning({ id: pendingAiActions.id });
    if (claimed.length === 0) continue;

    const dispatch = await sendOutboundConversationMessage(workspaceId, row.conversationId, data.messageText);
    await db.insert(messages).values({
      workspaceId,
      conversationId: row.conversationId,
      senderType: "human",
      senderUserId: session.userId,
      content: data.messageText,
      deliveryStatus: dispatch.ok ? "delivered" : "failed",
    });

    if (!dispatch.ok) {
      await db
        .update(pendingAiActions)
        .set({ status: "rejected", decidedAt: new Date() })
        .where(and(eq(pendingAiActions.id, row.id), eq(pendingAiActions.workspaceId, workspaceId)));
    }

    await db
      .update(conversations)
      .set({ snoozeUntil: null, lastMessageAt: new Date() })
      .where(and(eq(conversations.id, row.conversationId), eq(conversations.workspaceId, workspaceId)));

    await db
      .insert(aiActivityLog)
      .values({
        workspaceId,
        conversationId: row.conversationId,
        actionLabel: dispatch.ok ? "শিডিউলড ফলো-আপ পাঠানো হয়েছে" : "শিডিউলড ফলো-আপ ব্যর্থ হয়েছে",
        toolName: "scheduled_followup",
        status: dispatch.ok ? "success" : "failed",
        detail: dispatch.ok ? { message: data.messageText.slice(0, 120) } : { error: dispatch.error },
      })
      .catch(() => {});

    if (dispatch.ok) sentCount++;
    else failedCount++;
  }

  return NextResponse.json({ ok: true, sentCount, failedCount });
}
