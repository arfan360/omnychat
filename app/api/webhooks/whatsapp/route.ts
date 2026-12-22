import { NextRequest, NextResponse } from "next/server";
import { verifyFacebookSignature, verifySubscriptionChallenge } from "@/lib/facebook/webhook-verify";
import { resolveWorkspaceByExternalChannelId } from "@/lib/auth/tenant";
import { db } from "@/db";
import { contacts, conversations, messages } from "@/db/schema.channels";
import { aiAgents } from "@/db/schema.ai";
import { and, eq } from "drizzle-orm";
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
        let text: string = waMessage.text?.body || "";
        const attachments: Array<{ type: "image" | "audio" | "file"; url: string; mimeType?: string }> = [];

        if (waMessage.type === "image" && waMessage.image) {
          text = waMessage.image.caption || text || "কাস্টমার একটি ছবি পাঠিয়েছেন";
          attachments.push({
            type: "image",
            url: waMessage.image.id ? `whatsapp:media:${waMessage.image.id}` : "",
            mimeType: waMessage.image.mime_type,
          });
        } else if ((waMessage.type === "audio" || waMessage.type === "voice") && (waMessage.audio || waMessage.voice)) {
          const audioObj = waMessage.audio || waMessage.voice;
          text = text || "কাস্টমার একটি ভয়েস মেসেজ পাঠিয়েছেন";
          attachments.push({
            type: "audio",
            url: audioObj.id ? `whatsapp:media:${audioObj.id}` : "",
            mimeType: audioObj.mime_type,
          });
        }

        if (!senderPhone || (!text && attachments.length === 0)) continue;

        const contactProfile = (value.contacts ?? []).find((c: { wa_id: string }) => c.wa_id === senderPhone);

        const [contact] = await db
          .insert(contacts)
          .values({
            workspaceId: channel.workspaceId,
            channelId: channel.id,
            externalContactId: senderPhone,
            displayName: contactProfile?.profile?.name ?? null,
          })
          .onConflictDoUpdate({
            target: [contacts.workspaceId, contacts.channelId, contacts.externalContactId],
            set: { displayName: contactProfile?.profile?.name ?? null },
          })
          .returning({ id: contacts.id });

        if (!contact) continue;

        const [existing] = await db
          .select({ id: conversations.id, mode: conversations.mode })
          .from(conversations)
          .where(
            and(
              eq(conversations.workspaceId, channel.workspaceId),
              eq(conversations.channelId, channel.id),
              eq(conversations.contactId, contact.id),
              eq(conversations.status, "open")
            )
          )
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
        }
        if (!conversationId) continue;

        await db.insert(messages).values({
          workspaceId: channel.workspaceId,
          conversationId,
          senderType: "customer",
          content: text,
          attachments,
          externalMessageId: waMessage.id ?? null,
        });

        await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conversationId));

        // Dot (.) Quick Human Takeover Toggle (matches Facebook Messenger flow)
        if (text.trim() === ".") {
          const nextMode = mode === "ai" ? "human" : "ai";
          await db.update(conversations).set({ mode: nextMode }).where(eq(conversations.id, conversationId));
          continue;
        }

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
