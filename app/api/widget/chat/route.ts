import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { aiAgents } from "@/db/schema.ai";
import { contacts, conversations, messages, channels } from "@/db/schema.channels";
import { generateAiReply } from "@/lib/ai/agent";
import { eq, and } from "drizzle-orm";
import { z } from "zod";

const WidgetChatSchema = z.object({
  workspaceId: z.string().uuid(),
  message: z.string().min(1).max(2000),
  conversationId: z.string().uuid().optional(),
  customerName: z.string().optional(),
});

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = WidgetChatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { workspaceId, message: customerText, customerName } = parsed.data;

  // Validate workspace
  const [workspace] = await db
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  if (!workspace) {
    return NextResponse.json({ error: "Invalid workspace ID" }, { status: 404 });
  }

  // Find active AI agent
  const [agent] = await db
    .select()
    .from(aiAgents)
    .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.isActive, true)))
    .limit(1);

  if (!agent) {
    return NextResponse.json({ error: "No AI agent configured for this workspace" }, { status: 400 });
  }

  // Find or create web chat channel
  let [channel] = await db
    .select({ id: channels.id })
    .from(channels)
    .where(and(eq(channels.workspaceId, workspaceId), eq(channels.channelType, "website_chat")))
    .limit(1);

  if (!channel) {
    [channel] = await db
      .insert(channels)
      .values({
        workspaceId,
        channelType: "website_chat",
        displayName: `${workspace.name} Web Chat`,
        status: "connected",
      })
      .returning({ id: channels.id });
  }

  // Find or create conversation
  let conversationId = parsed.data.conversationId;
  let contactId: string;

  if (!conversationId) {
    // Create anonymous web contact
    const [contact] = await db
      .insert(contacts)
      .values({
        workspaceId,
        channelId: channel.id,
        externalContactId: `web_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        displayName: customerName || "Website Visitor",
      })
      .returning({ id: contacts.id });

    contactId = contact.id;

    const [conv] = await db
      .insert(conversations)
      .values({
        workspaceId,
        channelId: channel.id,
        contactId,
        mode: "ai",
        status: "open",
      })
      .returning({ id: conversations.id });

    conversationId = conv.id;
  } else {
    const [existingConv] = await db
      .select({ id: conversations.id, contactId: conversations.contactId })
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
      .limit(1);

    if (!existingConv) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }
    contactId = existingConv.contactId;
  }

  // Save customer message
  await db.insert(messages).values({
    workspaceId,
    conversationId,
    senderType: "customer",
    content: customerText,
    deliveryStatus: "delivered",
  });

  // Generate AI reply using the Central Brain
  let aiReplyText = "";
  try {
    const aiResult = await generateAiReply({
      workspaceId,
      conversationId,
      agentId: agent.id,
      customerMessage: customerText,
    });
    aiReplyText = aiResult.reply;
  } catch {
    aiReplyText = `ধন্যবাদ আপনার বার্তার জন্য। আমরা শীঘ্রই আপনার সাথে যোগাযোগ করব।`;
  }

  // Save AI message
  await db.insert(messages).values({
    workspaceId,
    conversationId,
    senderType: "ai",
    content: aiReplyText,
    deliveryStatus: "delivered",
  });

  // Bump conversation timestamp so it appears at top of dashboard inbox
  await db
    .update(conversations)
    .set({ lastMessageAt: new Date(), updatedAt: new Date() })
    .where(eq(conversations.id, conversationId));

  return NextResponse.json({
    ok: true,
    conversationId,
    reply: aiReplyText,
  });
}
