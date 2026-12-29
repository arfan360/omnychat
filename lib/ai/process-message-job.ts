import { db } from "@/db";
import { messages, aiActivityLog, conversations, contacts, channels } from "@/db/schema.channels";
import { generateAiReply } from "@/lib/ai/agent";
import { lookupOrder, lookupProduct } from "@/lib/connectors/ecommerce/client";
import { lookupStudent, checkAttendance, checkFeeStatus } from "@/lib/connectors/rahmania/client";
import { connectedApps } from "@/db/schema.connected-apps";
import { products } from "@/db/schema.ecommerce";
import { and, eq, inArray } from "drizzle-orm";
import type { MessageProcessingJob } from "@/lib/queue/events";
import {
  sendFacebookMessage,
  sendFacebookProductCards,
  sendFacebookQuickReplies,
  sendWhatsAppMessage,
  sendInstagramMessage,
} from "@/lib/meta/client";
import { sendTelegramMessage } from "@/lib/telegram/client";
import { evaluateOrderRisk } from "@/lib/ecommerce/risk-rules";
import { getWorkspaceProviderKeys } from "@/lib/ai/provider";
import { recordAiReplyCharge, shouldBlockForLowBalance } from "@/lib/billing/metering";

/**
 * This is the body of what a QStash callback hits at
 * /api/queue/process-message, factored out so the no-queue-configured
 * fallback in lib/queue/events.ts can call the identical logic inline.
 */
export async function processMessageJob(job: MessageProcessingJob) {
  try {
    // 1. Pre-resolve conversation & contact to trigger seen & typing indicators immediately
    const [conv] = await db
      .select({ channelId: conversations.channelId, contactId: conversations.contactId })
      .from(conversations)
      .where(eq(conversations.id, job.conversationId))
      .limit(1);

    if (conv) {
      const [chMeta] = await db
        .select({ channelType: channels.channelType })
        .from(channels)
        .where(eq(channels.id, conv.channelId))
        .limit(1);

      if (chMeta?.channelType === "facebook") {
        const [contactRow] = await db
          .select({ externalContactId: contacts.externalContactId })
          .from(contacts)
          .where(eq(contacts.id, conv.contactId))
          .limit(1);

        if (contactRow) {
          // Send human-like seen checkmark & typing indicator (...) on Facebook Messenger only
          const { sendSeenAndTyping } = await import("@/lib/meta/client");
          await sendSeenAndTyping(conv.channelId, contactRow.externalContactId).catch(() => {});
        }
      }
    }

    const ownKeys = await getWorkspaceProviderKeys(job.workspaceId);
    const hasOwnKey = ownKeys.length > 0;
    if (await shouldBlockForLowBalance(job.workspaceId, hasOwnKey)) {
      await db.insert(aiActivityLog).values({
        workspaceId: job.workspaceId,
        conversationId: job.conversationId,
        actionLabel: `ব্যালেন্স শেষ থাকায় AI উত্তর বিরতি`,
        toolName: "metering_low_balance",
        status: "needs_approval",
        detail: { reason: "Wallet balance <= 0 and blockWhenZero is enabled" },
      }).catch(() => {});
      return;
    }

    const { reply, toolCalls, transcript, suggestedAction, laneUsed, routingMeta } = await generateAiReply({
      workspaceId: job.workspaceId,
      conversationId: job.conversationId,
      agentId: job.agentId,
      customerMessage: job.customerMessage,
      attachments: job.attachments,
    });

    // Spam / irrelevant messages: pause immediately WITHOUT charging wallet or replying to spammer
    if (suggestedAction === "pause_spam") {
      await db
        .update(conversations)
        .set({ mode: "paused" })
        .where(and(eq(conversations.id, job.conversationId), eq(conversations.workspaceId, job.workspaceId)));
      await db.insert(aiActivityLog).values({
        workspaceId: job.workspaceId,
        conversationId: job.conversationId,
        actionLabel: `স্প্যাম/অপ্রাসঙ্গিক চ্যাটে AI পজ করা হয়েছে (০ টাকা চার্জ)`,
        toolName: "pause_spam",
        status: "success",
        detail: { message: job.customerMessage.slice(0, 120) },
      }).catch(() => {});
      return;
    }

    await recordAiReplyCharge({
      workspaceId: job.workspaceId,
      conversationId: job.conversationId,
      channelType: "chat",
      laneUsed,
      routingMeta,
      hasOwnKey,
    });

    if (laneUsed && laneUsed.startsWith("zero_token:")) {
      await db.insert(aiActivityLog).values({
        workspaceId: job.workspaceId,
        conversationId: job.conversationId,
        actionLabel: `০-টোকেন ফাস্ট-পাথ উত্তর (${laneUsed.replace("zero_token:", "")})`,
        toolName: "zero_token_fast_path",
        status: "success",
        detail: {
          lane: laneUsed,
          tokensUsed: 0,
          message: job.customerMessage.slice(0, 120),
        },
      }).catch(() => {});
    } else if (routingMeta) {
      await db.insert(aiActivityLog).values({
        workspaceId: job.workspaceId,
        conversationId: job.conversationId,
        actionLabel: `AI রাউটিং: ${routingMeta.provider}/${routingMeta.model} (${routingMeta.tier})`,
        toolName: "ai_model_routing",
        status: "success",
        detail: {
          lane: laneUsed || "smart_cached_llm",
          provider: routingMeta.provider,
          model: routingMeta.model,
          tier: routingMeta.tier,
        },
      }).catch(() => {});
    }

    if (transcript) {
      await db.insert(aiActivityLog).values({
        workspaceId: job.workspaceId,
        conversationId: job.conversationId,
        actionLabel: `ভয়েস মেসেজ বোঝা হয়েছে`,
        toolName: "voice_transcribe",
        status: "success",
        detail: { transcript: transcript.slice(0, 500) },
      }).catch(() => {});
    }

    if (suggestedAction === "escalate_human") {
      await db
        .update(conversations)
        .set({ mode: "human" })
        .where(eq(conversations.id, job.conversationId));
      await db.insert(aiActivityLog).values({
        workspaceId: job.workspaceId,
        conversationId: job.conversationId,
        actionLabel: `সাপোর্ট টিকিট / মানুষের হস্তক্ষেপ প্রয়োজন`,
        toolName: "escalate_human",
        status: "needs_approval",
        detail: { reason: "Customer complaint / refund / return detected", message: job.customerMessage.slice(0, 200) },
      }).catch(() => {});
    }

    const {
      extraToolNotes,
      orderConfirmationNote,
      dispatchedCards,
      quickReplySpec,
    } = await executeAndFormatAiToolCalls(job.workspaceId, job.conversationId, toolCalls);

    const extraNotesText = extraToolNotes.length > 0 ? `\n\n${extraToolNotes.join("\n")}` : "";
    const finalReply = `${reply}${extraNotesText}${orderConfirmationNote}`.trim();

    // Detect if the AI suggested a product image URL in the response
    const imageUrlMatch = finalReply.match(/https?:\/\/\S+\.(?:png|jpe?g|webp|gif)(?:\?\S*)?/i);
    const productImageUrl = imageUrlMatch ? imageUrlMatch[0] : dispatchedCards[0]?.imageUrl;
    const aiAttachments =
      dispatchedCards.length > 0
        ? dispatchedCards
            .filter((c) => Boolean(c.imageUrl))
            .slice(0, 10)
            .map((c) => ({ type: "image", url: c.imageUrl as string, title: c.title, subtitle: c.subtitle }))
        : productImageUrl
        ? [{ type: "image", url: productImageUrl }]
        : [];

    const [savedMessage] = await db
      .insert(messages)
      .values({
        workspaceId: job.workspaceId,
        conversationId: job.conversationId,
        senderType: "ai",
        content: finalReply,
        attachments: aiAttachments,
        deliveryStatus: "queued",
      })
      .returning({ id: messages.id });

    // Deliver back out over the channel the conversation came in on.
    // Facebook supports rich Carousel Product Cards + Quick Reply buttons natively.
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
          sendResult = await sendFacebookMessage(conv.channelId, contactRow.externalContactId, finalReply, dispatchedCards.length === 0 ? productImageUrl : undefined);
          if (dispatchedCards.length > 0) {
            await sendFacebookProductCards(conv.channelId, contactRow.externalContactId, dispatchedCards).catch(() => {});
          }
          if (quickReplySpec && quickReplySpec.options.length >= 2) {
            await sendFacebookQuickReplies(
              conv.channelId,
              contactRow.externalContactId,
              quickReplySpec.promptText,
              quickReplySpec.options
            ).catch(() => {});
          }
        } else if (channelRow.channelType === "whatsapp") {
          const waText =
            dispatchedCards.length > 0
              ? `${finalReply}\n\n${dispatchedCards.map((c, idx) => `${idx + 1}. ${c.title} — ${c.subtitle}${c.productUrl ? `\n${c.productUrl}` : ""}`).join("\n\n")}`
              : finalReply;
          const waFinal = quickReplySpec ? `${waText}\n\nঅপশন: ${quickReplySpec.options.join(" | ")}` : waText;
          sendResult = await sendWhatsAppMessage(conv.channelId, contactRow.externalContactId, waFinal, productImageUrl);
        } else if (channelRow.channelType === "instagram") {
          const igBase =
            dispatchedCards.length > 0
              ? `${finalReply}\n\n${dispatchedCards.map((c, idx) => `${idx + 1}. ${c.title} — ${c.subtitle}${c.productUrl ? `\n${c.productUrl}` : ""}`).join("\n")}`
              : finalReply;
          const igText = quickReplySpec ? `${igBase}\n\nঅপশন: ${quickReplySpec.options.join(" | ")}` : igBase;
          sendResult = await sendInstagramMessage(conv.channelId, contactRow.externalContactId, igText, productImageUrl);
        } else if (channelRow.channelType === "telegram") {
          const tgBase =
            dispatchedCards.length > 0
              ? `${finalReply}\n\n${dispatchedCards.map((c, idx) => `${idx + 1}. ${c.title} — ${c.subtitle}${c.productUrl ? `\n${c.productUrl}` : ""}`).join("\n")}`
              : finalReply;
          const tgText = quickReplySpec ? `${tgBase}\n\nঅপশন: ${quickReplySpec.options.join(" | ")}` : tgBase;
          sendResult = await sendTelegramMessage(conv.channelId, contactRow.externalContactId, tgText, productImageUrl);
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

export interface DispatchedToolSummary {
  extraToolNotes: string[];
  orderConfirmationNote: string;
  orderNumber?: string;
  trackingUrl?: string;
  dispatchedCards: Array<{ title: string; subtitle: string; imageUrl?: string; productUrl?: string }>;
  quickReplySpec: { promptText: string; options: string[] } | null;
}

/**
 * Shared AI tool execution + Bengali customer-facing formatting helper.
 * Used by BOTH social channel queue jobs (FB/WA/IG/TG) AND Website Chat Widget
 * so orders, coupons, tracking, product cards, and quick replies work identically everywhere!
 */
export async function executeAndFormatAiToolCalls(
  workspaceId: string,
  conversationId: string,
  toolCalls: Array<{ name: string; arguments: Record<string, unknown> }>
): Promise<DispatchedToolSummary> {
  const dispatchedCards: Array<{ title: string; subtitle: string; imageUrl?: string; productUrl?: string }> = [];
  let quickReplySpec: { promptText: string; options: string[] } | null = null;
  let orderConfirmationNote = "";
  let orderNumber: string | undefined;
  let trackingUrl: string | undefined;
  const extraToolNotes: string[] = [];

  for (const call of toolCalls) {
    const outcome = await dispatchToolCall(workspaceId, conversationId, call);
    if (call.name === "create_order" && outcome && typeof outcome === "object") {
      if ("orderNumber" in outcome) {
        const ord = outcome as {
          orderNumber: string;
          totalAmount: number;
          trackingUrl: string;
          riskMessage?: string;
          couponError?: string | null;
        };
        const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
        const fullTrackUrl = appUrl ? `${appUrl}${ord.trackingUrl}` : ord.trackingUrl;
        orderNumber = ord.orderNumber;
        trackingUrl = fullTrackUrl;
        orderConfirmationNote =
          `\n\n✅ অর্ডার কনফার্ম হয়েছে!\n` +
          `অর্ডার কোড: ${ord.orderNumber}\n` +
          `মোট বিল: ৳${ord.totalAmount}\n` +
          `ট্র্যাকিং লিংক: ${fullTrackUrl}` +
          (ord.couponError ? `\nℹ️ কুপন নোট: ${ord.couponError}` : "") +
          (ord.riskMessage ? `\n⚠️ ${ord.riskMessage}` : "");
      } else if ("ok" in outcome && outcome.ok === false && "error" in outcome) {
        extraToolNotes.push(`⚠️ অর্ডারটি সম্পন্ন করা যায়নি: ${String(outcome.error)}`);
      }
    } else if (call.name === "track_order") {
      if (outcome && typeof outcome === "object" && "order" in outcome && outcome.order) {
        const tr = outcome as {
          order: {
            orderNumber: string;
            status: string;
            courierTrackingCode?: string | null;
            totalAmount?: string | number;
            estimatedDeliveryDate?: string | null;
          };
          liveCourierStatus?: string | null;
        };
        const statusLabelMap: Record<string, string> = {
          pending: "অর্ডার গ্রহণ করা হয়েছে (Pending)",
          on_hold: "যাচাইয়ের অপেক্ষায় (On Hold)",
          approved: "অনুমোদিত (Approved)",
          processing: "প্যাকিং চলছে (Processing)",
          ready_to_ship: "পাঠানোর জন্য প্রস্তুত",
          in_transit: "কুরিয়ারে ট্রানজিটে আছে",
          delivered: "ডেলিভারি সম্পন্ন",
          cancelled: "বাতিল করা হয়েছে",
          returned: "রিটার্ন হয়েছে",
          flagged: "রিভিউয়ের অপেক্ষায়",
        };
        const statusText =
          tr.liveCourierStatus || statusLabelMap[tr.order.status] || tr.order.status || "pending";
        extraToolNotes.push(
          `📦 অর্ডার #${tr.order.orderNumber} স্ট্যাটাস: ${statusText}` +
            (tr.order.courierTrackingCode ? `\nট্র্যাকিং কোড: ${tr.order.courierTrackingCode}` : "") +
            (tr.order.estimatedDeliveryDate ? `\nসম্ভাব্য ডেলিভারি: ${tr.order.estimatedDeliveryDate}` : "")
        );
      } else {
        extraToolNotes.push("এই অর্ডার নম্বর বা ফোন নম্বরে কোনো অর্ডার পাওয়া যায়নি। সঠিক নম্বর দিয়ে আবার চেষ্টা করুন।");
      }
    } else if (call.name === "apply_coupon" && outcome && typeof outcome === "object") {
      const cp = outcome as { valid?: boolean; message?: string; code?: string; discount?: number };
      if (cp.message) extraToolNotes.push(cp.message);
      else if (cp.valid && cp.code) extraToolNotes.push(`🎟️ কুপন ${cp.code} প্রযোজ্য (ছাড়: ৳${cp.discount ?? 0})`);
    } else if (call.name === "send_product_cards" && Array.isArray(outcome)) {
      dispatchedCards.push(
        ...(outcome as Array<{ title: string; subtitle: string; imageUrl?: string; productUrl?: string }>)
      );
    } else if (call.name === "send_size_buttons" && outcome && typeof outcome === "object" && "options" in outcome) {
      quickReplySpec = outcome as { promptText: string; options: string[] };
    }
  }

  return {
    extraToolNotes,
    orderConfirmationNote,
    orderNumber,
    trackingUrl,
    dispatchedCards,
    quickReplySpec,
  };
}

async function dispatchToolCall(
  workspaceId: string,
  conversationId: string,
  call: { name: string; arguments: Record<string, unknown> }
) {
  const ctx = { workspaceId, conversationId };

  // ─── Interactive Product Cards (Messenger Carousel / Rich Fallback) ───
  if (call.name === "send_product_cards") {
    const args = call.arguments as {
      productIds?: string[];
      items?: Array<{ title: string; subtitle: string; imageUrl?: string; productUrl?: string }>;
    };
    const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
    const cards: Array<{ title: string; subtitle: string; imageUrl?: string; productUrl?: string }> = [];

    if (Array.isArray(args.productIds) && args.productIds.length > 0) {
      const validIds = args.productIds.filter((id) => /^[0-9a-f-]{36}$/i.test(id)).slice(0, 10);
      if (validIds.length > 0) {
        const dbProds = await db
          .select({
            id: products.id,
            name: products.name,
            price: products.price,
            stockQuantity: products.stockQuantity,
            slug: products.slug,
            images: products.images,
          })
          .from(products)
          .where(and(eq(products.workspaceId, workspaceId), inArray(products.id, validIds)));

        for (const p of dbProds) {
          cards.push({
            title: p.name.slice(0, 80),
            subtitle: `৳${p.price} • ${p.stockQuantity > 0 ? "স্টকে আছে" : "স্টক শেষ"}`,
            imageUrl: Array.isArray(p.images) && p.images[0] ? p.images[0] : undefined,
            productUrl: appUrl ? `${appUrl}/p/${p.slug}` : undefined,
          });
        }
      }
    }

    if (cards.length === 0 && Array.isArray(args.items)) {
      for (const item of args.items.slice(0, 10)) {
        if (!item?.title) continue;
        cards.push({
          title: String(item.title).slice(0, 80),
          subtitle: String(item.subtitle || "").slice(0, 80),
          imageUrl: item.imageUrl && /^https?:\/\//i.test(item.imageUrl) ? item.imageUrl : undefined,
          productUrl: item.productUrl && /^https?:\/\//i.test(item.productUrl) ? item.productUrl : undefined,
        });
      }
    }

    if (cards.length > 0) {
      await db.insert(aiActivityLog).values({
        workspaceId,
        conversationId,
        actionLabel: `${cards.length}টি প্রোডাক্ট কার্ড পাঠানো হয়েছে`,
        toolName: "send_product_cards",
        status: "success",
        detail: { count: cards.length, titles: cards.map((c) => c.title) },
      }).catch(() => {});
    }
    return cards;
  }

  // ─── Quick Reply Size / Color Buttons ───
  if (call.name === "send_size_buttons") {
    const args = call.arguments as { promptText?: string; options?: string[] };
    const options = Array.isArray(args.options)
      ? args.options.map((o) => String(o).trim()).filter(Boolean).slice(0, 11)
      : [];
    if (options.length >= 2) {
      await db.insert(aiActivityLog).values({
        workspaceId,
        conversationId,
        actionLabel: `কুইক বাটন পাঠানো হয়েছে (${options.join(", ")})`,
        toolName: "send_size_buttons",
        status: "success",
        detail: { options },
      }).catch(() => {});
      return {
        promptText: String(args.promptText || "অনুগ্রহ করে একটি অপশন বেছে নিন:").slice(0, 200),
        options,
      };
    }
    return null;
  }

  // ─── Native OMS In-Chat Order Creation ───
  if (call.name === "create_order") {
    try {
      const { createDirectOrder } = await import("@/lib/ecommerce/orders");
      const args = call.arguments as Record<string, unknown>;
      const [convInfo] = await db
        .select({
          contactId: conversations.contactId,
          channelType: channels.channelType,
        })
        .from(conversations)
        .innerJoin(channels, eq(conversations.channelId, channels.id))
        .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
        .limit(1);

      // Resolve productId by name if AI omitted it so stock decrements accurately
      const rawItems = Array.isArray(args.items)
        ? (args.items as Array<{ productId?: string; productName: string; quantity: number; unitPrice: number; size?: string; color?: string }>)
        : [];
      const wsProds = await db
        .select({ id: products.id, name: products.name, images: products.images })
        .from(products)
        .where(and(eq(products.workspaceId, workspaceId), eq(products.isActive, true)))
        .limit(60);

      const resolvedItems = rawItems.map((it) => {
        const isUuid = typeof it.productId === "string" && /^[0-9a-f-]{36}$/i.test(it.productId.trim());
        const itemNameLow = String(it.productName || "").trim().toLowerCase();
        const matched =
          (isUuid && wsProds.find((p) => p.id === it.productId!.trim())) ||
          (itemNameLow
            ? wsProds.find((p) => {
                const pn = p.name.toLowerCase();
                return pn.includes(itemNameLow) || itemNameLow.includes(pn);
              })
            : undefined);
        return {
          ...it,
          // Never pass a non-UUID string from LLM straight into Postgres uuid column
          productId: matched?.id ?? (isUuid ? it.productId!.trim() : undefined),
          productImage: matched && Array.isArray(matched.images) ? matched.images[0] : undefined,
        };
      });

      const phone = String(args.customerPhone || "").trim();
      const city = args.deliveryCity ? String(args.deliveryCity).trim() : "Dhaka";
      const isOutsideDhaka = /outside|বাইরে|চট্টগ্রাম|সিলেট|রাজশাহী|খুলনা|বরিশাল|রংপুর|ময়মনসিংহ|ময়মনসিংহ|কুমিল্লা|গাজীপুর/i.test(city);
      const feeNum =
        args.deliveryFee !== undefined && args.deliveryFee !== null && Number.isFinite(Number(args.deliveryFee))
          ? Math.max(0, Number(args.deliveryFee))
          : isOutsideDhaka
          ? 130
          : 70;

      const result = await createDirectOrder({
        workspaceId,
        conversationId,
        contactId: convInfo?.contactId,
        channelType: convInfo?.channelType || "facebook",
        customerName: String(args.customerName || "Customer").trim(),
        customerPhone: phone,
        deliveryAddress: String(args.deliveryAddress || "").trim(),
        deliveryCity: city || "Dhaka",
        items: resolvedItems,
        couponCode: args.couponCode ? String(args.couponCode) : undefined,
        deliveryFee: feeNum,
        strictDbPrices: true,
      });

      // Check Partial COD risk rule cleanly
      let riskMessage = "";
      if (phone.replace(/\D/g, "").length >= 8) {
        const risk = await evaluateOrderRisk(workspaceId, phone).catch(() => null);
        if (risk?.decision === "partial_cod") {
          riskMessage = risk.customerMessageBn;
        }
      }

      await db.insert(aiActivityLog).values({
        workspaceId,
        conversationId,
        actionLabel: `অর্ডার কনফার্ম হয়েছে: ${result.orderNumber} (৳${result.totalAmount})`,
        toolName: "create_order",
        status: "success",
        detail: { orderNumber: result.orderNumber, totalAmount: result.totalAmount, riskMessage: riskMessage || undefined },
      });
      return { ...result, riskMessage };
    } catch (e) {
      const errMsg = e instanceof Error ? e.message : String(e);
      console.error("Order tool execution error:", errMsg);
      await db.insert(aiActivityLog).values({
        workspaceId,
        conversationId,
        actionLabel: `অর্ডার তৈরি ব্যর্থ`,
        toolName: "create_order",
        status: "failed",
        detail: { error: errMsg },
      }).catch(() => {});
      return { ok: false, error: errMsg };
    }
  }

  // ─── Native OMS Coupon Validation ───
  if (call.name === "apply_coupon") {
    try {
      const { coupons } = await import("@/db/schema.ecommerce");
      const code = String(call.arguments.couponCode || "").toUpperCase().trim();
      const subtotal = Number(call.arguments.subtotal || 0);
      const [coupon] = await db
        .select()
        .from(coupons)
        .where(and(eq(coupons.workspaceId, workspaceId), eq(coupons.code, code), eq(coupons.isActive, true)))
        .limit(1);
      if (coupon) {
        const now = new Date();
        if (coupon.expiryDate && new Date(coupon.expiryDate) <= now) {
          return { valid: false, code, message: `দুঃখিত, ${code} কুপনটির মেয়াদ শেষ হয়ে গেছে।` };
        }
        if (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit) {
          return { valid: false, code, message: `দুঃখিত, ${code} কুপনটির ব্যবহারের সীমা শেষ।` };
        }
        if (coupon.minOrderAmount && subtotal > 0 && subtotal < Number(coupon.minOrderAmount)) {
          return {
            valid: false,
            code,
            message: `${code} কুপনের জন্য ন্যূনতম ৳${coupon.minOrderAmount} টাকার অর্ডার প্রয়োজন।`,
          };
        }

        let discount = 0;
        let message = "";
        if (coupon.discountType === "percentage") {
          discount = (subtotal * Number(coupon.discountValue)) / 100;
          if (coupon.maxDiscountAmount) discount = Math.min(discount, Number(coupon.maxDiscountAmount));
          discount = Math.min(subtotal, Math.round(discount * 100) / 100);
          message = `🎟️ কুপন ${code} প্রযোজ্য (${coupon.discountValue}% ছাড়: ৳${discount.toFixed(0)})`;
        } else if (coupon.discountType === "fixed") {
          discount = Math.min(subtotal > 0 ? subtotal : Number(coupon.discountValue), Number(coupon.discountValue));
          message = `🎟️ কুপন ${code} প্রযোজ্য (৳${discount.toFixed(0)} ছাড়)`;
        } else if (coupon.discountType === "free_delivery") {
          // Do NOT hardcode 70 or subtract from subtotal — delivery charge is waived at checkout
          discount = 0;
          message = `🚚 কুপন ${code} প্রযোজ্য — ডেলিভারি চার্জ সম্পূর্ণ ফ্রি!`;
        }
        await db.insert(aiActivityLog).values({
          workspaceId,
          conversationId,
          actionLabel: `কুপন যাচাই সফল: ${code}`,
          toolName: "apply_coupon",
          status: "success",
          detail: { code, subtotal, discount, discountType: coupon.discountType },
        });
        return { valid: true, code, discount, message };
      }
      return { valid: false, code, message: `দুঃখিত, ${code} কুপন কোডটি সঠিক নয় বা নিষ্ক্রিয়।` };
    } catch (e) {
      console.error("Coupon tool execution error:", e);
    }
  }

  // ─── Native OMS Order & Courier Tracking ───
  if (call.name === "track_order") {
    try {
      const { lookupOrderStatus } = await import("@/lib/ecommerce/orders");
      const query = String(call.arguments.orderNumberOrPhone || "");
      const res = await lookupOrderStatus(workspaceId, query);

      await db.insert(aiActivityLog).values({
        workspaceId,
        conversationId,
        actionLabel: `অর্ডার বা কুরিয়ার পার্সেল ট্র্যাকিং চেক: ${query}`,
        toolName: "track_order",
        status: "success",
        detail: { query, found: !!res },
      });
      return res;
    } catch (e) {
      console.error("Tracking tool execution error:", e);
    }
  }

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
