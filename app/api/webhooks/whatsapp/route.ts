import { NextRequest, NextResponse } from "next/server";
import { verifyFacebookSignature, verifySubscriptionChallenge } from "@/lib/facebook/webhook-verify";
import { resolveWorkspaceByExternalChannelId } from "@/lib/auth/tenant";
import { db } from "@/db";
import { contacts, conversations, messages } from "@/db/schema.channels";
import { aiAgents } from "@/db/schema.ai";
import { and, desc, eq } from "drizzle-orm";
import { enqueueMessageProcessing } from "@/lib/queue/events";

/**
 * WhatsApp Business Cloud API webhook. Lives inside the same Meta App as
 * Messenger, so it reuses the identical HMAC-SHA256 signature scheme and
 * `FACEBOOK_APP_SECRET` / `FACEBOOK_WEBHOOK_VERIFY_TOKEN` env vars — Meta
 * doesn't issue separate secrets per product within one App. Register
 * this route's URL (…/api/webhooks/whatsapp) separately from the
 * Messenger one in the Meta App's WhatsApp product configuration.
 *
 * Tenant is resolved from the WhatsApp phone_number_id in the payload
 * (stored as `channels.external_account_id` for channel_type='whatsapp'),
 * the same pattern as Facebook's Page ID.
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
    console.error("WhatsApp webhook config error:", err);
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  }
  if (!signatureValid) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const payload = JSON.parse(rawBody);

  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      const value = change.value;
      const phoneNumberId: string | undefined = value?.metadata?.phone_number_id;
      if (!phoneNumberId) continue;

      let channel;
      try {
        channel = await resolveWorkspaceByExternalChannelId("whatsapp", phoneNumberId);
      } catch {
        continue; // Unknown phone-number-id: acknowledge overall, skip this entry.
      }
      if (channel.status !== "connected") continue;

      for (const waMessage of value.messages ?? []) {
        const senderPhone: string | undefined = waMessage.from;
        const extMsgId: string | null = waMessage.id ?? null;
        let text: string = waMessage.text?.body || "";
        const attachments: Array<{ type: "image" | "audio" | "file"; url: string; mimeType?: string }> = [];

        if (waMessage.type === "interactive" && waMessage.interactive) {
          text =
            waMessage.interactive.button_reply?.title ||
            waMessage.interactive.list_reply?.title ||
            text;
        } else if (waMessage.type === "image" && waMessage.image) {
          text = waMessage.image.caption || text || "কাস্টমার একটি ছবি পাঠিয়েছেন";
          if (waMessage.image.id) {
            attachments.push({
              type: "image",
              url: `whatsapp:media:${waMessage.image.id}`,
              mimeType: waMessage.image.mime_type,
            });
          }
        } else if ((waMessage.type === "audio" || waMessage.type === "voice") && (waMessage.audio || waMessage.voice)) {
          const audioObj = waMessage.audio || waMessage.voice;
          text = text || "কাস্টমার একটি ভয়েস মেসেজ পাঠিয়েছেন";
          if (audioObj.id) {
            attachments.push({
              type: "audio",
              url: `whatsapp:media:${audioObj.id}`,
              mimeType: audioObj.mime_type,
            });
          }
        }

        if (!senderPhone || (!text && attachments.length === 0)) continue;

        // Deduplicate retried webhook deliveries
        if (extMsgId) {
          const [dup] = await db
            .select({ id: messages.id })
            .from(messages)
            .where(and(eq(messages.workspaceId, channel.workspaceId), eq(messages.externalMessageId, extMsgId)))
            .limit(1);
          if (dup) continue;
        }

        const contactProfile = (value.contacts ?? []).find((c: { wa_id: string }) => c.wa_id === senderPhone);
        const profileName: string | undefined = contactProfile?.profile?.name || undefined;

        const [contact] = await db
          .insert(contacts)
          .values({
            workspaceId: channel.workspaceId,
            channelId: channel.id,
            externalContactId: senderPhone,
            displayName: profileName ?? null,
          })
          .onConflictDoUpdate({
            target: [contacts.workspaceId, contacts.channelId, contacts.externalContactId],
            set: profileName ? { displayName: profileName } : { externalContactId: senderPhone },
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
  }

  return NextResponse.json({ received: true });
}
