import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { conversations, messages, channels, contacts } from "@/db/schema.channels";
import { eq, and, asc } from "drizzle-orm";
import { z } from "zod";
import { sendOutboundConversationMessage } from "@/lib/messaging/outbound";

const SendMessageSchema = z.object({
  conversationId: z.string().uuid(),
  content: z.string().min(1).max(4000),
});

/**
 * GET /api/inbox/messages?conversationId=...
 * Retrieves full chronological message history for a conversation.
 */
export async function GET(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  const { searchParams } = new URL(request.url);
  const conversationId = searchParams.get("conversationId");
  if (!conversationId) {
    return NextResponse.json({ error: "Missing conversationId" }, { status: 400 });
  }

  // Tenant check
  const [conv] = await db
    .select({
      id: conversations.id,
      mode: conversations.mode,
      status: conversations.status,
      contactName: contacts.displayName,
      contactExternalId: contacts.externalContactId,
      channelType: channels.channelType,
      channelDisplayName: channels.displayName,
    })
    .from(conversations)
    .innerJoin(channels, eq(conversations.channelId, channels.id))
    .innerJoin(contacts, eq(conversations.contactId, contacts.id))
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
    .limit(1);

  if (!conv) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  const rows = await db
    .select({
      id: messages.id,
      senderType: messages.senderType,
      content: messages.content,
      attachments: messages.attachments,
      deliveryStatus: messages.deliveryStatus,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(and(eq(messages.conversationId, conversationId), eq(messages.workspaceId, workspaceId)))
    .orderBy(asc(messages.createdAt))
    .limit(100);

  return NextResponse.json({
    conversation: conv,
    messages: rows,
  });
}

/**
 * POST /api/inbox/messages
 * Sends a human agent message into a conversation.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await request.json().catch(() => ({}));
  const parsed = SendMessageSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid message payload", details: parsed.error }, { status: 400 });
  }

  const { conversationId, content } = parsed.data;

  // Validate conversation belongs to this workspace
  const [conv] = await db
    .select({
      id: conversations.id,
      channelId: conversations.channelId,
      contactId: conversations.contactId,
      channelType: channels.channelType,
      externalAccountId: channels.externalAccountId,
    })
    .from(conversations)
    .innerJoin(channels, eq(conversations.channelId, channels.id))
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
    .limit(1);

  if (!conv) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  // Insert human message as queued first, then actually dispatch outbound over the real channel API
  const textToSend = content.trim();
  const [newMsg] = await db
    .insert(messages)
    .values({
      workspaceId,
      conversationId,
      senderType: "human",
      senderUserId: session.userId,
      content: textToSend,
      deliveryStatus: "queued",
    })
    .returning();

  const dispatch = await sendOutboundConversationMessage(workspaceId, conversationId, textToSend);
  const finalStatus = dispatch.ok ? "delivered" : "failed";

  await db
    .update(messages)
    .set({ deliveryStatus: finalStatus })
    .where(and(eq(messages.id, newMsg.id), eq(messages.workspaceId, workspaceId)));

  // Update conversation lastMessageAt and switch mode to human if agent manually replied
  await db
    .update(conversations)
    .set({
      lastMessageAt: new Date(),
      mode: "human",
    })
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)));

  return NextResponse.json({
    ok: true,
    delivered: dispatch.ok,
    sendError: dispatch.ok ? undefined : dispatch.error,
    message: { ...newMsg, deliveryStatus: finalStatus },
  });
}

/**
 * DELETE /api/inbox/messages?messageId=... or ?conversationId=...
 * Deletes a single message or clears message history for a conversation.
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
  const messageId = searchParams.get("messageId");
  const conversationId = searchParams.get("conversationId");

  if (!messageId && !conversationId) {
    return NextResponse.json({ error: "Provide either messageId or conversationId" }, { status: 400 });
  }

  if (messageId) {
    // Delete single message scoped to workspace
    await db
      .delete(messages)
      .where(and(eq(messages.id, messageId), eq(messages.workspaceId, workspaceId)));

    return NextResponse.json({ ok: true, message: "মেসেজ সফলভাবে মুছে ফেলা হয়েছে।" });
  }

  if (conversationId) {
    // Clear all messages in the conversation scoped to workspace
    await db
      .delete(messages)
      .where(and(eq(messages.conversationId, conversationId), eq(messages.workspaceId, workspaceId)));

    return NextResponse.json({ ok: true, message: "কনভারসেশনের মেসেজ হিস্ট্রি সফলভাবে ক্লিয়ার করা হয়েছে।" });
  }

  return NextResponse.json({ error: "Bad request" }, { status: 400 });
}
