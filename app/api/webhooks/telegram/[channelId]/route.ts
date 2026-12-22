import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { channels, contacts, conversations, messages } from "@/db/schema.channels";
import { aiAgents } from "@/db/schema.ai";
import { and, desc, eq } from "drizzle-orm";
import { getTelegramCredentials } from "@/lib/telegram/client";
import { verifyTelegramSecretToken } from "@/lib/telegram/webhook-verify";
import { enqueueMessageProcessing } from "@/lib/queue/events";

/**
 * Telegram webhook, one URL per channel (…/api/webhooks/telegram/{channelId}).
 * Unlike Meta's webhooks (one shared app-level signature for every
 * connected Page/number), Telegram bots each have their own token and
 * there's no equivalent "app secret" to resolve tenant from a shared
 * payload shape — so tenant is resolved directly from the channel ID in
 * the URL path, and the request is only trusted after the per-channel
 * secret token (see lib/telegram/webhook-verify.ts) matches. A guessed
 * or enumerated channelId with the wrong secret token is rejected before
 * any data is read from the payload.
 */
export async function POST(request: NextRequest, { params }: { params: Promise<{ channelId: string }> }) {
  const { channelId } = await params;

  const [channel] = await db
    .select({
      id: channels.id,
      workspaceId: channels.workspaceId,
      status: channels.status,
      aiReplyEnabled: channels.aiReplyEnabled,
      channelType: channels.channelType,
    })
    .from(channels)
    .where(and(eq(channels.id, channelId), eq(channels.channelType, "telegram")))
    .limit(1);

  if (!channel) {
    return NextResponse.json({ error: "Unknown channel" }, { status: 404 });
  }

  let secretToken: string;
  try {
    ({ secretToken } = await getTelegramCredentials(channelId));
  } catch {
    return NextResponse.json({ error: "Channel not configured" }, { status: 503 });
  }

  const headerValue = request.headers.get("x-telegram-bot-api-secret-token");
  if (!verifyTelegramSecretToken(headerValue, secretToken)) {
    return NextResponse.json({ error: "Invalid secret token" }, { status: 401 });
  }

  if (channel.status !== "connected") {
    return NextResponse.json({ received: true }); // acknowledge, do nothing
  }

  const update = await request.json();
  const message = update.message;
  const senderChatId: string | undefined = message?.chat?.id?.toString();
  let text: string = message?.text || message?.caption || "";
  const attachments: Array<{ type: "image" | "audio" | "file"; url: string; mimeType?: string }> = [];

  if (Array.isArray(message?.photo) && message.photo.length > 0) {
    const largestPhoto = message.photo[message.photo.length - 1];
    attachments.push({
      type: "image",
      url: `telegram:file:${largestPhoto.file_id}`,
    });
    if (!text) text = "কাস্টমার একটি পণ্যের ছবি পাঠিয়েছেন";
  } else if (message?.voice || message?.audio) {
    const audioObj = message.voice || message.audio;
    attachments.push({
      type: "audio",
      url: `telegram:file:${audioObj.file_id}`,
      mimeType: audioObj.mime_type,
    });
    if (!text) text = "কাস্টমার একটি ভয়েস মেসেজ পাঠিয়েছেন";
  }

  if (!senderChatId || (!text && attachments.length === 0)) {
    return NextResponse.json({ received: true });
  }

  const extMsgId: string | null = message.message_id?.toString() ?? null;
  if (extMsgId) {
    const [dup] = await db
      .select({ id: messages.id })
      .from(messages)
      .where(and(eq(messages.workspaceId, channel.workspaceId), eq(messages.externalMessageId, extMsgId)))
      .limit(1);
    if (dup) return NextResponse.json({ received: true });
  }

  const [contact] = await db
    .insert(contacts)
    .values({
      workspaceId: channel.workspaceId,
      channelId: channel.id,
      externalContactId: senderChatId,
      displayName: [message.from?.first_name, message.from?.last_name].filter(Boolean).join(" ") || null,
    })
    .onConflictDoUpdate({
      target: [contacts.workspaceId, contacts.channelId, contacts.externalContactId],
      set: { externalContactId: senderChatId },
    })
    .returning({ id: contacts.id });
  if (!contact) return NextResponse.json({ received: true });

  // Find latest conversation for this contact; auto-reopen if resolved
  const [existing] = await db
    .select({ id: conversations.id, mode: conversations.mode, status: conversations.status })
    .from(conversations)
    .where(
      and(
        eq(conversations.workspaceId, channel.workspaceId),
        eq(conversations.channelId, channel.id),
        eq(conversations.contactId, contact.id)
      )
    )
    .orderBy(desc(conversations.lastMessageAt))
    .limit(1);

  let conversationId = existing?.id;
  let mode = existing?.mode ?? "ai";

  if (!conversationId) {
    const [created] = await db
      .insert(conversations)
      .values({ workspaceId: channel.workspaceId, channelId: channel.id, contactId: contact.id })
      .returning({ id: conversations.id, mode: conversations.mode });
    conversationId = created?.id;
    mode = created?.mode ?? "ai";
  } else if (existing?.status === "resolved") {
    await db
      .update(conversations)
      .set({ status: "open", snoozeUntil: null })
      .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, channel.workspaceId)));
  }
  if (!conversationId) return NextResponse.json({ received: true });

  await db.insert(messages).values({
    workspaceId: channel.workspaceId,
    conversationId,
    senderType: "customer",
    content: text,
    attachments,
    externalMessageId: extMsgId,
  });

  await db
    .update(conversations)
    .set({ lastMessageAt: new Date() })
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, channel.workspaceId)));

  if (channel.aiReplyEnabled && mode !== "human" && mode !== "paused") {
    const [agent] = await db
      .select({ id: aiAgents.id })
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, channel.workspaceId), eq(aiAgents.isActive, true)))
      .limit(1);

    if (agent) {
      await enqueueMessageProcessing({
        workspaceId: channel.workspaceId,
        conversationId,
        agentId: agent.id,
        customerMessage: text,
        attachments,
      });
    }
  }

  return NextResponse.json({ received: true });
}
