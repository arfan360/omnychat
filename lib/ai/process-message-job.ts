import { db } from "@/db";
import { messages, aiActivityLog, conversations, contacts, channels } from "@/db/schema.channels";
import { generateAiReply } from "@/lib/ai/agent";
import { lookupOrder, lookupProduct } from "@/lib/connectors/ecommerce/client";
import { lookupStudent, checkAttendance, checkFeeStatus } from "@/lib/connectors/rahmania/client";
import { connectedApps } from "@/db/schema.connected-apps";
import { and, eq } from "drizzle-orm";
import type { MessageProcessingJob } from "@/lib/queue/events";
import { sendFacebookMessage, sendWhatsAppMessage, sendInstagramMessage } from "@/lib/meta/client";
import { sendTelegramMessage } from "@/lib/telegram/client";

/**
 * This is the body of what a QStash callback hits at
 * /api/queue/process-message, factored out so the no-queue-configured
 * fallback in lib/queue/events.ts can call the identical logic inline.
 */
export async function processMessageJob(job: MessageProcessingJob) {
  try {
    const { reply, toolCalls } = await generateAiReply({
      workspaceId: job.workspaceId,
      conversationId: job.conversationId,
      agentId: job.agentId,
      customerMessage: job.customerMessage,
      attachments: job.attachments,
    });

    for (const call of toolCalls) {
      await dispatchToolCall(job.workspaceId, job.conversationId, call);
    }

    // Detect if the AI suggested a product image URL in the response
    const imageUrlMatch = reply.match(/https?:\/\/\S+\.(?:png|jpe?g|webp|gif)(?:\?\S*)?/i);
    const productImageUrl = imageUrlMatch ? imageUrlMatch[0] : undefined;
    const aiAttachments = productImageUrl ? [{ type: "image", url: productImageUrl }] : [];

    const [savedMessage] = await db
      .insert(messages)
      .values({
        workspaceId: job.workspaceId,
        conversationId: job.conversationId,
        senderType: "ai",
        content: reply,
        attachments: aiAttachments,
        deliveryStatus: "queued",
      })
      .returning({ id: messages.id });

    // Deliver back out over the channel the conversation came in on.
    // Facebook, WhatsApp, Instagram, and Telegram support rich media & text.
    const [conv] = await db
      .select({ channelId: conversations.channelId, contactId: conversations.contactId })
      .from(conversations)
      .where(eq(conversations.id, job.conversationId))
      .limit(1);

    if (conv) {
      const [channelRow] = await db
        .select({ channelType: channels.channelType })
        .from(channels)
        .where(eq(channels.id, conv.channelId))
        .limit(1);

      const [contactRow] = await db
        .select({ externalContactId: contacts.externalContactId })
        .from(contacts)
        .where(eq(contacts.id, conv.contactId))
        .limit(1);

      if (contactRow && savedMessage && channelRow) {
        let sendResult: { ok: true } | { ok: false; error: string } | null = null;

        if (channelRow.channelType === "facebook") {
          sendResult = await sendFacebookMessage(conv.channelId, contactRow.externalContactId, reply, productImageUrl);
        } else if (channelRow.channelType === "whatsapp") {
          sendResult = await sendWhatsAppMessage(conv.channelId, contactRow.externalContactId, reply, productImageUrl);
        } else if (channelRow.channelType === "instagram") {
          sendResult = await sendInstagramMessage(conv.channelId, contactRow.externalContactId, reply, productImageUrl);
        } else if (channelRow.channelType === "telegram") {
          sendResult = await sendTelegramMessage(conv.channelId, contactRow.externalContactId, reply, productImageUrl);
        }

        if (sendResult) {
          await db
            .update(messages)
            .set({ deliveryStatus: sendResult.ok ? "delivered" : "failed" })
            .where(eq(messages.id, savedMessage.id));

          if (!sendResult.ok) {
            await db.insert(aiActivityLog).values({
              workspaceId: job.workspaceId,
              conversationId: job.conversationId,
              actionLabel: `Reply could not be delivered to ${channelRow.channelType}`,
              status: "failed",
              detail: { error: sendResult.error },
            });
          }
        }
      }
    }
  } catch (err) {
    await db.insert(aiActivityLog).values({
      workspaceId: job.workspaceId,
      conversationId: job.conversationId,
      actionLabel: "AI reply failed",
      status: "failed",
      detail: { error: err instanceof Error ? err.message : String(err) },
    });
    throw err;
  }
}

async function dispatchToolCall(
  workspaceId: string,
  conversationId: string,
  call: { name: string; arguments: Record<string, unknown> }
) {
  const ctx = { workspaceId, conversationId };

  const [ecommerceApp] = await db
    .select({ id: connectedApps.id })
    .from(connectedApps)
    .where(
      and(
        eq(connectedApps.workspaceId, workspaceId),
        eq(connectedApps.appType, "ecommerce"),
        eq(connectedApps.status, "connected")
      )
    )
    .limit(1);

  if (ecommerceApp) {
    if (call.name === "lookup_product") {
      await lookupProduct(ctx, ecommerceApp.id, call.arguments as { productId?: string; productName?: string });
      return;
    }
    if (call.name === "lookup_order") {
      await lookupOrder(ctx, ecommerceApp.id, String(call.arguments.orderId));
      return;
    }
  }

  const [rahmaniaApp] = await db
    .select({ id: connectedApps.id })
    .from(connectedApps)
    .where(
      and(
        eq(connectedApps.workspaceId, workspaceId),
        eq(connectedApps.appType, "rahmania_institute"),
        eq(connectedApps.status, "connected")
      )
    )
    .limit(1);

  if (rahmaniaApp) {
    if (call.name === "lookup_student") {
      await lookupStudent(ctx, rahmaniaApp.id, call.arguments as { studentId?: string; studentName?: string });
      return;
    }
    if (call.name === "check_attendance") {
      await checkAttendance(ctx, rahmaniaApp.id, String(call.arguments.studentId));
      return;
    }
    if (call.name === "check_fees") {
      await checkFeeStatus(ctx, rahmaniaApp.id, String(call.arguments.studentId));
      return;
    }
  }
}
