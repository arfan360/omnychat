import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { channels, contacts, conversations } from "@/db/schema.channels";
import { sendFacebookMessage, sendInstagramMessage, sendWhatsAppMessage } from "@/lib/meta/client";
import { sendTelegramMessage } from "@/lib/telegram/client";

export type OutboundResult = { ok: true; channelType: string } | { ok: false; channelType: string; error: string };

/**
 * Unified tenant-scoped outbound message dispatcher used by:
 *   - AI queue worker (`lib/ai/process-message-job.ts`)
 *   - Human inbox replies (`app/api/inbox/messages/route.ts`)
 *   - Auto-review on delivery (`app/api/orders/[id]/status/route.ts`)
 *   - Scheduled follow-up dispatcher (`app/api/inbox/follow-up/route.ts`)
 */
export async function sendOutboundConversationMessage(
  workspaceId: string,
  conversationId: string,
  text: string,
  imageUrl?: string
): Promise<OutboundResult> {
  const [row] = await db
    .select({
      channelId: conversations.channelId,
      channelType: channels.channelType,
      externalContactId: contacts.externalContactId,
    })
    .from(conversations)
    .innerJoin(channels, eq(conversations.channelId, channels.id))
    .innerJoin(contacts, eq(conversations.contactId, contacts.id))
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
    .limit(1);

  if (!row) {
    return { ok: false, channelType: "unknown", error: "Conversation not found for workspace" };
  }

  let res: { ok: true } | { ok: false; error: string } | null = null;
  if (row.channelType === "facebook" || row.channelType === "messenger") {
    res = await sendFacebookMessage(row.channelId, row.externalContactId, text, imageUrl);
  } else if (row.channelType === "whatsapp") {
    res = await sendWhatsAppMessage(row.channelId, row.externalContactId, text, imageUrl);
  } else if (row.channelType === "instagram") {
    res = await sendInstagramMessage(row.channelId, row.externalContactId, text, imageUrl);
  } else if (row.channelType === "telegram") {
    res = await sendTelegramMessage(row.channelId, row.externalContactId, text, imageUrl);
  } else {
    // Website chat / internal channels are delivered via inbox/widget DB rows directly
    return { ok: true, channelType: row.channelType };
  }

  if (!res.ok) {
    return { ok: false, channelType: row.channelType, error: res.error };
  }
  return { ok: true, channelType: row.channelType };
}
