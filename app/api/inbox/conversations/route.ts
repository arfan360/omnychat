import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { channels, contacts, conversations, messages } from "@/db/schema.channels";
import { orders } from "@/db/schema.ecommerce";
import { eq, and, desc, ilike, inArray, or } from "drizzle-orm";

/**
 * GET /api/inbox/conversations?q=<term>&status=open|resolved|all
 * Server-side search across contact name, external ID/phone, order number, and message body.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const { searchParams } = new URL(request.url);
  const q = (searchParams.get("q") || "").trim();
  const status = searchParams.get("status") || "all";

  const matchedConvIds = new Set<string>();
  if (q.length >= 2) {
    const pattern = `%${q}%`;
    const [msgHits, orderHits] = await Promise.all([
      db
        .select({ conversationId: messages.conversationId })
        .from(messages)
        .where(and(eq(messages.workspaceId, workspaceId), ilike(messages.content, pattern)))
        .limit(50),
      db
        .select({ conversationId: orders.conversationId, contactId: orders.contactId })
        .from(orders)
        .where(
          and(
            eq(orders.workspaceId, workspaceId),
            or(
              ilike(orders.orderNumber, pattern),
              ilike(orders.customerPhone, pattern),
              ilike(orders.customerName, pattern)
            )
          )
        )
        .limit(50),
    ]);
    for (const m of msgHits) matchedConvIds.add(m.conversationId);
    for (const o of orderHits) {
      if (o.conversationId) matchedConvIds.add(o.conversationId);
    }
  }

  const baseCond =
    status !== "all" && (status === "open" || status === "pending" || status === "resolved")
      ? and(eq(conversations.workspaceId, workspaceId), eq(conversations.status, status))
      : eq(conversations.workspaceId, workspaceId);

  const searchCond =
    q.length >= 2
      ? or(
          ilike(contacts.displayName, `%${q}%`),
          ilike(contacts.externalContactId, `%${q}%`),
          ...(matchedConvIds.size > 0 ? [inArray(conversations.id, [...matchedConvIds])] : [])
        )
      : undefined;

  const rows = await db
    .select({
      id: conversations.id,
      status: conversations.status,
      mode: conversations.mode,
      lastMessageAt: conversations.lastMessageAt,
      assignedAgentUserId: conversations.assignedAgentUserId,
      snoozeUntil: conversations.snoozeUntil,
      contactName: contacts.displayName,
      contactExternalId: contacts.externalContactId,
      channelName: channels.displayName,
      channelType: channels.channelType,
    })
    .from(conversations)
    .innerJoin(contacts, eq(conversations.contactId, contacts.id))
    .innerJoin(channels, eq(conversations.channelId, channels.id))
    .where(searchCond ? and(baseCond, searchCond) : baseCond)
    .orderBy(desc(conversations.lastMessageAt))
    .limit(100);

  return NextResponse.json({ ok: true, conversations: rows });
}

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
