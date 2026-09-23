import { NextRequest, NextResponse } from "next/server";
import { verifyFacebookSignature, verifySubscriptionChallenge } from "@/lib/facebook/webhook-verify";
import { resolveWorkspaceByExternalChannelId } from "@/lib/auth/tenant";
import { db } from "@/db";
import { contacts, conversations, messages } from "@/db/schema.channels";
import { aiAgents } from "@/db/schema.ai";
import { and, eq } from "drizzle-orm";
import { enqueueMessageProcessing } from "@/lib/queue/events";

/** Meta's one-time GET verification handshake when registering the webhook URL. */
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

/**
 * Incoming Facebook Page / Messenger events. Per the spec:
 *   Verify -> Resolve Tenant -> Save Message -> Queue Event -> (ack)
 * AI processing happens in the queue worker (lib/ai/process-message-job.ts),
 * NOT inline in this handler — this route does the minimum synchronous
 * work needed for correctness, then acknowledges.
 */
export async function POST(request: NextRequest) {
  const rawBody = await request.text();
  const signature = request.headers.get("x-hub-signature-256");

  let signatureValid = false;
  try {
    signatureValid = verifyFacebookSignature(rawBody, signature);
  } catch (err) {
    console.error("Facebook webhook config error:", err);
    return NextResponse.json({ error: "Webhook not configured" }, { status: 503 });
  }
  if (!signatureValid) {
    return NextResponse.json({ error: "Invalid signature" }, { status: 401 });
  }

  const payload = JSON.parse(rawBody);

  for (const entry of payload.entry ?? []) {
    const pageId: string = entry.id;

    let channel;
    try {
      channel = await resolveWorkspaceByExternalChannelId("facebook", pageId);
    } catch {
      continue; // Unknown page: acknowledge overall request, skip this entry.
    }
    if (channel.status !== "connected") continue;

    for (const messagingEvent of entry.messaging ?? []) {
      const senderPsid: string = messagingEvent.sender?.id;
      let text: string = messagingEvent.message?.text || "";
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

      if (!senderPsid || (!text && attachments.length === 0)) continue;

      const [contact] = await db
        .insert(contacts)
        .values({ workspaceId: channel.workspaceId, channelId: channel.id, externalContactId: senderPsid })
        .onConflictDoUpdate({
          target: [contacts.workspaceId, contacts.channelId, contacts.externalContactId],
          set: { externalContactId: senderPsid },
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
        externalMessageId: messagingEvent.message?.mid ?? null,
      });

      await db.update(conversations).set({ lastMessageAt: new Date() }).where(eq(conversations.id, conversationId));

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

  // Always acknowledge quickly regardless of per-message outcome, per Meta's webhook requirements.
  return NextResponse.json({ received: true });
}
