import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { aiAgents } from "@/db/schema.ai";
import { contacts, conversations, messages, channels } from "@/db/schema.channels";
import { generateAiReply } from "@/lib/ai/agent";
import { executeAndFormatAiToolCalls } from "@/lib/ai/process-message-job";
import { getWorkspaceProviderKeys } from "@/lib/ai/provider";
import { recordAiReplyCharge, shouldBlockForLowBalance } from "@/lib/billing/metering";
import { eq, and, asc, gt } from "drizzle-orm";
import { z } from "zod";
import { throttle } from "@/lib/rate-limit";
import { fireAndForget, notifyWorkspace } from "@/lib/notifications/notify";

/**
 * GET /api/widget/chat?workspaceId=...&conversationId=...&after=<iso>
 * Lets the embedded website widget poll for human moderator replies.
 */
export async function GET(req: NextRequest) {
  const { searchParams } = new URL(req.url);
  const workspaceId = searchParams.get("workspaceId") || "";
  const conversationId = searchParams.get("conversationId") || "";
  const after = searchParams.get("after");

  if (!z.string().uuid().safeParse(workspaceId).success || !z.string().uuid().safeParse(conversationId).success) {
    return NextResponse.json({ error: "Invalid workspaceId or conversationId" }, { status: 400 });
  }

  const throttled = throttle(req, "widget:poll", 120, 60_000, conversationId);
  if (throttled) return throttled;

  const [conv] = await db
    .select({ id: conversations.id, mode: conversations.mode, status: conversations.status })
    .from(conversations)
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
    .limit(1);

  if (!conv) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  const afterDate = after && !Number.isNaN(new Date(after).getTime()) ? new Date(after) : null;
  const rows = await db
    .select({
      id: messages.id,
      senderType: messages.senderType,
      content: messages.content,
      attachments: messages.attachments,
      createdAt: messages.createdAt,
    })
    .from(messages)
    .where(
      afterDate
        ? and(
            eq(messages.conversationId, conversationId),
            eq(messages.workspaceId, workspaceId),
            gt(messages.createdAt, afterDate)
          )
        : and(eq(messages.conversationId, conversationId), eq(messages.workspaceId, workspaceId))
    )
    .orderBy(asc(messages.createdAt))
    .limit(50);

  return NextResponse.json({
    ok: true,
    mode: conv.mode,
    isHuman: conv.mode === "human" || conv.mode === "paused",
    messages: rows,
  });
}

const WidgetChatSchema = z.object({
  workspaceId: z.string().uuid(),
  message: z.string().max(2000).optional().default(""),
  conversationId: z.string().uuid().optional(),
  customerName: z.string().optional(),
  attachments: z
    .array(
      z.object({
        type: z.enum(["image", "audio", "file"]),
        url: z.string(),
        mimeType: z.string().optional(),
      })
    )
    .optional(),
});

export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = WidgetChatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { workspaceId, message: rawCustomerText, customerName, attachments = [] } = parsed.data;
  const customerText = rawCustomerText.trim() || (attachments.length > 0 ? "কাস্টমার একটি ছবি পাঠিয়েছেন" : "");

  if (!customerText && attachments.length === 0) {
    return NextResponse.json({ error: "Message or attachment required" }, { status: 400 });
  }

  // Validate workspace
  const [workspace] = await db
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  if (!workspace) {
    return NextResponse.json({ error: "Invalid workspace ID" }, { status: 404 });
  }

  // Find or auto-create active AI agent so fresh workspaces work out-of-the-box
  let [agent] = await db
    .select()
    .from(aiAgents)
    .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.isActive, true)))
    .limit(1);

  if (!agent) {
    [agent] = await db
      .insert(aiAgents)
      .values({ workspaceId, name: `${workspace.name} AI Assistant`, isActive: true })
      .returning();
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
  let convMode: "ai" | "human" | "paused" = "ai";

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
      .select({ id: conversations.id, contactId: conversations.contactId, mode: conversations.mode, status: conversations.status })
      .from(conversations)
      .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
      .limit(1);

    if (!existingConv) {
      return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
    }
    contactId = existingConv.contactId;
    convMode = (existingConv.mode as "ai" | "human" | "paused") || "ai";
    if (existingConv.status === "resolved") {
      await db
        .update(conversations)
        .set({ status: "open", snoozeUntil: null })
        .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)));
    }
  }

  // Save customer message
  await db.insert(messages).values({
    workspaceId,
    conversationId,
    senderType: "customer",
    content: customerText,
    attachments,
    deliveryStatus: "delivered",
  });

  // Respect Human / Paused takeover mode — do NOT let AI talk over a human moderator
  if (convMode === "human" || convMode === "paused") {
    await db
      .update(conversations)
      .set({ lastMessageAt: new Date() })
      .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)));
    fireAndForget(
      notifyWorkspace({
        workspaceId,
        type: "customer_message",
        title: `💬 ${customerName || "ওয়েবসাইট ভিজিটর"} নতুন মেসেজ পাঠিয়েছেন`,
        body: customerText.slice(0, 180),
        linkUrl: "/inbox",
        urgent: true,
      })
    );
    return NextResponse.json({
      ok: true,
      conversationId,
      isHuman: true,
      reply: "",
    });
  }

  // Generate AI reply using the Central Brain + execute real order/coupon/tracking/card tools
  let aiReplyText = "";
  let laneUsed: string | undefined;
  let routingMeta: { provider: string; model: string; tier: "fast" | "balanced" | "power" } | undefined;
  let dispatchedCards: Array<{ title: string; subtitle: string; imageUrl?: string; productUrl?: string }> = [];
  let quickReplySpec: { promptText: string; options: string[] } | null = null;
  let orderNumber: string | undefined;
  let trackingUrl: string | undefined;
  try {
    const ownKeys = await getWorkspaceProviderKeys(workspaceId);
    const hasOwnKey = ownKeys.length > 0;
    if (await shouldBlockForLowBalance(workspaceId, hasOwnKey)) {
      aiReplyText = "ধন্যবাদ আপনার বার্তার জন্য। আমাদের টিম খুব দ্রুতই আপনার সাথে সরাসরি যোগাযোগ করবে।";
    } else {
      const aiResult = await generateAiReply({
        workspaceId,
        conversationId,
        agentId: agent.id,
        customerMessage: customerText,
        attachments,
      });
      laneUsed = aiResult.laneUsed;
      routingMeta = aiResult.routingMeta;

      const toolOutcome =
        aiResult.toolCalls && aiResult.toolCalls.length > 0
          ? await executeAndFormatAiToolCalls(workspaceId, conversationId, aiResult.toolCalls)
          : null;

      dispatchedCards = toolOutcome?.dispatchedCards ?? [];
      quickReplySpec = toolOutcome?.quickReplySpec ?? null;
      orderNumber = toolOutcome?.orderNumber;
      trackingUrl = toolOutcome?.trackingUrl;

      const extraNotes =
        toolOutcome && toolOutcome.extraToolNotes.length > 0
          ? `\n\n${toolOutcome.extraToolNotes.join("\n")}`
          : "";
      aiReplyText = `${aiResult.reply}${extraNotes}${toolOutcome?.orderConfirmationNote ?? ""}`.trim();

      if (!aiReplyText && dispatchedCards.length > 0) {
        aiReplyText = "নিচে আমাদের পণ্যগুলো দেখুন — কোনোটি নিতে চাইলে জানাবেন।";
      }

      await recordAiReplyCharge({
        workspaceId,
        conversationId,
        channelType: "widget",
        laneUsed,
        routingMeta,
        hasOwnKey,
      });
    }
  } catch (err) {
    console.error("Widget chat AI generation error:", err);
    aiReplyText = `ধন্যবাদ আপনার বার্তার জন্য। আমরা শীঘ্রই আপনার সাথে যোগাযোগ করব।`;
  }

  // Detect if AI provided or recommended a product image
  const imgMatch = aiReplyText.match(/https?:\/\/\S+\.(?:png|jpe?g|webp|gif)(?:\?\S*)?/i);
  const productImageUrl = imgMatch ? imgMatch[0] : dispatchedCards[0]?.imageUrl;
  const aiAttachments =
    dispatchedCards.length > 0
      ? dispatchedCards
          .filter((c) => Boolean(c.imageUrl))
          .slice(0, 10)
          .map((c) => ({ type: "image", url: c.imageUrl as string, title: c.title, subtitle: c.subtitle }))
      : productImageUrl
      ? [{ type: "image", url: productImageUrl }]
      : [];

  // Save AI message
  await db.insert(messages).values({
    workspaceId,
    conversationId,
    senderType: "ai",
    content: aiReplyText,
    attachments: aiAttachments,
    deliveryStatus: "delivered",
  });

  // Bump conversation timestamp so it appears at top of dashboard inbox
  await db
    .update(conversations)
    .set({ lastMessageAt: new Date() })
    .where(eq(conversations.id, conversationId));

  return NextResponse.json({
    ok: true,
    conversationId,
    reply: aiReplyText,
    imageUrl: productImageUrl,
    attachments: aiAttachments,
    ...(dispatchedCards.length > 0 ? { cards: dispatchedCards } : {}),
    ...(quickReplySpec ? { quickReplies: quickReplySpec } : {}),
    ...(orderNumber ? { orderNumber, trackingUrl } : {}),
    ...(laneUsed ? { laneUsed } : {}),
    ...(routingMeta ? { routingMeta } : {}),
  });
}
