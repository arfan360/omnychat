import { NextRequest, NextResponse } from "next/server";
import { verifyFacebookSignature, verifySubscriptionChallenge } from "@/lib/facebook/webhook-verify";
import { resolveWorkspaceByExternalChannelId } from "@/lib/auth/tenant";
import { db } from "@/db";
import { contacts, conversations, messages } from "@/db/schema.channels";
import { aiAgents } from "@/db/schema.ai";
import { and, desc, eq } from "drizzle-orm";
import { enqueueMessageProcessing } from "@/lib/queue/events";

/**
 * Instagram Messaging webhook. Lives inside the same Meta App as
 * Messenger/WhatsApp once an Instagram professional account is linked to
 * a Facebook Page, and reuses the identical HMAC-SHA256 signature scheme
 * and `FACEBOOK_APP_SECRET` / `FACEBOOK_WEBHOOK_VERIFY_TOKEN` env vars.
 * Register this route's URL (…/api/webhooks/instagram) as the Instagram
 * product's webhook in the Meta App dashboard, separately from Messenger.
 *
 * Payload shape mirrors Messenger's (`entry[].messaging[]` with
 * `sender.id` as the Instagram-Scoped User ID / IGSID and
 * `message.text`), which is why this route is structurally almost
 * identical to the Facebook one — Meta deliberately kept the two
 * consistent for apps that handle both.
 */
export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const challenge = verifySubscriptionChallenge(
    searchParams.get("hub.mode"),
    searchParams.get("hub.verify_token"),
    searchParams.get("hub.challenge")
  );
  if (challenge) return new NextResponse(challenge, { status: 200 });
  return new NextResponse("Verification failed", { status: 403 });
}

export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");

  let signatureValid = false;
  try {
    signatureValid = verifyFacebookSignature(rawBody, signature);
  } catch (err) {
    console.error("Instagram webhook config error:", err);
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  }
  if (!signatureValid) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const payload = JSON.parse(rawBody);

  for (const entry of payload.entry ?? []) {
    const igAccountId: string = entry.id; // Instagram-scoped Page/Account ID

    let channel;
    try {
      channel = await resolveWorkspaceByExternalChannelId("instagram", igAccountId);
    } catch {
      continue; // Unknown IG account: acknowledge overall, skip this entry.
    }
    if (channel.status !== "connected") continue;

    for (const messagingEvent of entry.messaging ?? []) {
      const senderIgsid: string = messagingEvent.sender?.id;
      const recipientIgsid: string = messagingEvent.recipient?.id;
      const isEcho = Boolean(messagingEvent.message?.is_echo);
      let text: string = messagingEvent.message?.text || "";
      const extMsgId: string | null = messagingEvent.message?.mid ?? null;

      // Owner / moderator echo from Instagram/Business Suite: ONLY echoes may toggle AI/Human mode via "."
      if (isEcho) {
        if (!recipientIgsid) continue;
        const [echoContact] = await db
          .select({ id: contacts.id })
          .from(contacts)
          .where(
            and(
              eq(contacts.workspaceId, channel.workspaceId),
              eq(contacts.channelId, channel.id),
              eq(contacts.externalContactId, recipientIgsid)
            )
          )
          .limit(1);
        if (!echoContact) continue;
        const [echoConv] = await db
          .select({ id: conversations.id, mode: conversations.mode })
          .from(conversations)
          .where(
            and(
              eq(conversations.workspaceId, channel.workspaceId),
              eq(conversations.channelId, channel.id),
              eq(conversations.contactId, echoContact.id)
            )
          )
          .orderBy(desc(conversations.lastMessageAt))
          .limit(1);
        if (echoConv && text.trim() === ".") {
          const nextMode = echoConv.mode === "ai" ? "human" : "ai";
          await db.update(conversations).set({ mode: nextMode }).where(eq(conversations.id, echoConv.id));
        }
        continue;
      }

      const rawAttachments = messagingEvent.message?.attachments || [];
      const attachments: Array<{ type: "image" | "audio" | "file"; url: string; mimeType?: string }> = [];

      for (const att of rawAttachments) {
        if (att.type === "image" && att.payload?.url) {
          attachments.push({ type: "image", url: att.payload.url });
          if (!text) text = "কাস্টমার একটি পণ্যের ছবি পাঠিয়েছেন";
        } else if (att.type === "audio" && att.payload?.url) {
          attachments.push({ type: "audio", url: att.payload.url });
          if (!text) text = "কাস্টমার একটি ভয়েস মেসেজ পাঠিয়েছেন";
        }
      }

      if (!senderIgsid || (!text && attachments.length === 0)) continue;

      // Deduplicate retried webhook deliveries
      if (extMsgId) {
        const [dup] = await db
          .select({ id: messages.id })
          .from(messages)
          .where(and(eq(messages.workspaceId, channel.workspaceId), eq(messages.externalMessageId, extMsgId)))
          .limit(1);
        if (dup) continue;
      }

      const [contact] = await db
        .insert(contacts)
        .values({ workspaceId: channel.workspaceId, channelId: channel.id, externalContactId: senderIgsid })
        .onConflictDoUpdate({
          target: [contacts.workspaceId, contacts.channelId, contacts.externalContactId],
          set: { externalContactId: senderIgsid },
        })
        .returning({ id: contacts.id });
      if (!contact) continue;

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
      if (!conversationId) continue;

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

      if (!channel.aiReplyEnabled || mode === "human" || mode === "paused") continue;

      const [agent] = await db
        .select({ id: aiAgents.id })
        .from(aiAgents)
        .where(and(eq(aiAgents.workspaceId, channel.workspaceId), eq(aiAgents.isActive, true)))
        .limit(1);
      if (!agent) continue;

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
