import { NextRequest, NextResponse } from "next/server";
import { verifyFacebookSignature, verifySubscriptionChallenge } from "@/lib/facebook/webhook-verify";
import { resolveWorkspaceByExternalChannelId } from "@/lib/auth/tenant";
import { db } from "@/db";
import { contacts, conversations, messages } from "@/db/schema.channels";
import { aiAgents, knowledgeItems } from "@/db/schema.ai";
import { and, desc, eq } from "drizzle-orm";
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
      // Handle owner/moderator "." handover command sent as an echo from Meta Business Suite / Messenger
      if (messagingEvent.message?.is_echo) {
        const echoText: string = (messagingEvent.message?.text || "").trim();
        const recipientPsid: string | undefined = messagingEvent.recipient?.id;
        if (echoText === "." && recipientPsid) {
          const [echoContact] = await db
            .select({ id: contacts.id })
            .from(contacts)
            .where(
              and(
                eq(contacts.workspaceId, channel.workspaceId),
                eq(contacts.channelId, channel.id),
                eq(contacts.externalContactId, recipientPsid)
              )
            )
            .limit(1);
          if (echoContact) {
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
            if (echoConv) {
              const nextMode = echoConv.mode === "ai" ? "human" : "ai";
              await db
                .update(conversations)
                .set({ mode: nextMode })
                .where(and(eq(conversations.id, echoConv.id), eq(conversations.workspaceId, channel.workspaceId)));
            }
          }
        }
        // Ignore all other echo messages sent by our own Page so AI never loops on itself
        continue;
      }

      const senderPsid: string = messagingEvent.sender?.id;
      let text: string = messagingEvent.message?.text || "";
      const rawAttachments = messagingEvent.message?.attachments || [];
      const attachments: Array<{ type: "image" | "audio" | "file"; url: string; mimeType?: string }> = [];

      // Handle clicking Product Card '🛒 এটি নিতে চাই' postback button
      const postbackPayload: string = messagingEvent.postback?.payload || "";
      if (postbackPayload && !text) {
        if (postbackPayload.startsWith("BUY_PRODUCT_")) {
          const prodTitle = postbackPayload.replace(/^BUY_PRODUCT_/, "").trim();
          text = `আমি "${prodTitle}" অর্ডার করতে চাই। দাম, সাইজ ও অর্ডার করার তথ্য দিন।`;
        } else {
          text = messagingEvent.postback?.title || postbackPayload;
        }
      }

      // Handle clicking Quick Reply Size / Color buttons
      const quickReplyPayload: string = messagingEvent.message?.quick_reply?.payload || "";
      if (quickReplyPayload && !text) {
        text = messagingEvent.message?.text || quickReplyPayload;
      }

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

      const extMsgId: string | null = messagingEvent.message?.mid ?? null;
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
        .values({ workspaceId: channel.workspaceId, channelId: channel.id, externalContactId: senderPsid })
        .onConflictDoUpdate({
          target: [contacts.workspaceId, contacts.channelId, contacts.externalContactId],
          set: { externalContactId: senderPsid },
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

    // ─── Smart Product-Aware Facebook Post Comment to Inbox Automation ───
    // Matches products from post caption + comment text using the cached catalog,
    // replies publicly with exact product/price range, and sends rich product cards in DM.
    for (const change of entry.changes ?? []) {
      if (change.field === "feed" && change.value?.item === "comment" && change.value?.verb === "add") {
        const commentId: string = change.value.comment_id;
        const postId: string | undefined = change.value.post_id;
        const commentMessage: string = String(change.value.message || "").trim();
        const senderName: string = change.value.sender_name || "Customer";
        const senderId: string = change.value.sender_id;

        if (senderId === pageId || !commentId) continue;

        if (channel.encryptedCredentials && channel.credentialsIv && channel.credentialsTag) {
          const { decryptSecret } = await import("@/lib/security/encryption");
          const {
            replyToFacebookComment,
            sendPrivateReplyToComment,
            sendFacebookProductCards,
          } = await import("@/lib/meta/client");
          const { getCachedWorkspaceCatalog, selectRelevantProducts } = await import(
            "@/lib/ai/memory-cache"
          );

          const pageAccessToken = decryptSecret({
            ciphertext: channel.encryptedCredentials,
            iv: channel.credentialsIv,
            tag: channel.credentialsTag,
          });

          // Best-effort fetch of the post caption so we know which product(s) the post is about
          let postCaption = "";
          if (postId) {
            try {
              const postRes = await fetch(
                `https://graph.facebook.com/v21.0/${encodeURIComponent(postId)}?fields=message&access_token=${encodeURIComponent(pageAccessToken)}`,
                { signal: AbortSignal.timeout(2500) }
              );
              if (postRes.ok) {
                const postJson = (await postRes.json()) as { message?: string };
                postCaption = postJson.message?.trim() || "";
              }
            } catch {
              // Non-fatal: continue with comment text only
            }
          }

          const combinedQuery = `${postCaption} ${commentMessage}`.trim();
          const [catalog, kbRows] = await Promise.all([
            getCachedWorkspaceCatalog(channel.workspaceId).catch(() => null),
            db
              .select({ content: knowledgeItems.content })
              .from(knowledgeItems)
              .where(and(eq(knowledgeItems.workspaceId, channel.workspaceId), eq(knowledgeItems.isActive, true)))
              .limit(10)
              .catch(() => []),
          ]);

          // Resolve the store's official website link (or fallback to Facebook Page link)
          let websiteUrl = "";
          for (const row of kbRows) {
            const urls = (row.content || "").match(/https?:\/\/[^\s)\]]+/gi) || [];
            for (const rawUrl of urls) {
              const cleaned = rawUrl.replace(/[.,;>]+$/, "");
              try {
                const h = new URL(cleaned).hostname.toLowerCase();
                if (
                  !h.includes("localhost") &&
                  !h.startsWith("127.") &&
                  !h.includes("facebook.com") &&
                  !h.includes("instagram.com") &&
                  !h.includes("tiktok.com") &&
                  !h.includes("twitter.com") &&
                  !h.includes("x.com") &&
                  !h.includes("wa.me") &&
                  !h.includes("youtube.com")
                ) {
                  websiteUrl = cleaned;
                  break;
                }
              } catch {
                // ignore malformed URL
              }
            }
            if (websiteUrl) break;
          }

          const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
          const fbPageUrl = `https://www.facebook.com/${encodeURIComponent(pageId)}`;
          const storeUrl = websiteUrl || fbPageUrl;

          const allProducts = catalog?.products ?? [];
          const inStockProducts = allProducts.filter((p) => p.stockQuantity > 0);
          const matchedProducts =
            allProducts.length > 0 && combinedQuery.length >= 2
              ? selectRelevantProducts(allProducts, combinedQuery, 5).filter((p) => {
                  const qLow = combinedQuery.toLowerCase();
                  const words = p.name
                    .toLowerCase()
                    .replace(/[^\p{L}\p{N}\s]/gu, " ")
                    .split(/\s+/)
                    .filter((w) => w.length >= 2);
                  return words.some((w) => qLow.includes(w));
                })
              : [];

          // Detect customer's question intent — only share a link when the customer
          // actually asks for a link, wants to browse more, or is ready to order!
          const qText = commentMessage.toLowerCase();
          const askedSize = /(সাইজ|size|সিজ|m\b|l\b|xl\b|xxl\b)/i.test(qText);
          const askedColor = /(কালার|color|colour|রং|রঙ)/i.test(qText);
          const askedDelivery = /(ডেলিভারি|delivery|কুরিয়ার|কত দিন|চার্জ)/i.test(qText);
          const askedOrder = /(অর্ডার|order|নিতে চাই|কিনতে চাই|বুক|লিংক|link|কিনব|নিব)/i.test(qText);
          const askedBrowseMore = /(আরও|আরো|সব|কালেকশন|collection|website|ওয়েবসাইট|ওয়েবসাইট|দেখব|দেখতে চাই|দেখান|দেখাও|সবগুলো|catalog)/i.test(qText);
          const shouldShareStoreLink = askedOrder || askedBrowseMore;

          const browseLine = shouldShareStoreLink
            ? `\nসবগুলো দেখতে চাইলে: ${storeUrl}`
            : "";

          // Pick helpful in-stock alternatives whenever something is out of stock or unmatched
          const pickAlternatives = (excludeIds: Set<string>, preferCategory?: string | null) => {
            const sameCat = preferCategory
              ? inStockProducts.filter((p) => !excludeIds.has(p.id) && p.category === preferCategory)
              : [];
            const others = inStockProducts.filter(
              (p) => !excludeIds.has(p.id) && (!preferCategory || p.category !== preferCategory)
            );
            return [...sameCat, ...others].slice(0, 3);
          };

          let publicReply = "";
          let privateReply = "";
          let cardsToSend = matchedProducts.slice(0, 5);

          if (matchedProducts.length === 1) {
            const p = matchedProducts[0];
            const productPageLink = appUrl ? `${appUrl}/p/${p.slug}` : storeUrl;
            const extraBits: string[] = [];
            if (askedSize && p.sizes.length > 0) extraBits.push(`সাইজ: ${p.sizes.join(", ")}`);
            if (askedColor && p.colors.length > 0) extraBits.push(`কালার: ${p.colors.join(", ")}`);
            if (askedDelivery) extraBits.push(`সারা দেশে হোম ডেলিভারি আছে`);
            const extraInline = extraBits.length > 0 ? ` (${extraBits.join(", ")})` : "";

            if (p.stockQuantity > 0) {
              publicReply = askedOrder
                ? `জি ${senderName}, ${p.name}-এর দাম ৳${p.price}। ইনবক্সে অর্ডার লিংক পাঠিয়েছি।`
                : `জি ${senderName}, ${p.name}-এর দাম ৳${p.price}${extraInline}। ইনবক্সে দেখে নিতে পারেন।`;
              privateReply = askedOrder
                ? `জি ${senderName}, ${p.name} — ৳${p.price}${extraInline}। অর্ডার করতে সরাসরি এখানে ক্লিক করতে পারেন: ${productPageLink}\nঅথবা এখানে নাম, ফোন ও ঠিকানা লিখে দিলেই হবে।`
                : `জি ${senderName}, ${p.name} — ৳${p.price} (স্টকে আছে)${extraInline}।${shouldShareStoreLink ? `\nদেখতে পারেন: ${productPageLink}` : ""}`;
            } else {
              const alts = pickAlternatives(new Set([p.id]), p.category);
              cardsToSend = alts;
              const firstAlt = alts[0];
              publicReply = firstAlt
                ? `জি ${senderName}, ${p.name} এখন স্টকে নেই, তবে ${firstAlt.name} (৳${firstAlt.price}) এভেলেবল আছে।`
                : `জি ${senderName}, ${p.name} এখন স্টকে নেই। রিস্টক হলে জানিয়ে দেবো।`;
              privateReply = firstAlt
                ? `জি ${senderName}, ${p.name} এখন স্টকে নেই। তবে এর মতোই ${firstAlt.name} (৳${firstAlt.price}) এখন আছে।${browseLine}`
                : `জি ${senderName}, ${p.name} এই মুহূর্তে স্টকে নেই।${browseLine}`;
            }
          } else if (matchedProducts.length > 1) {
            const availableMatched = matchedProducts.filter((p) => p.stockQuantity > 0);
            const listPool = availableMatched.length > 0 ? availableMatched : matchedProducts;
            cardsToSend = listPool.slice(0, 5);
            const prices = listPool.map((p) => Number(p.price)).filter((n) => Number.isFinite(n));
            const minPrice = Math.min(...prices);
            const maxPrice = Math.max(...prices);
            const rangeText =
              Number.isFinite(minPrice) && Number.isFinite(maxPrice)
                ? minPrice === maxPrice
                  ? `৳${minPrice}`
                  : `৳${minPrice}–৳${maxPrice}`
                : "";
            const listLines = listPool.slice(0, 5).map((p) => `• ${p.name} — ৳${p.price}`).join("\n");
            publicReply = `জি ${senderName}, এগুলোর দাম ${rangeText ? `${rangeText}। ` : ""}ইনবক্সে বিস্তারিত পাঠিয়েছি।`;
            privateReply = `জি ${senderName}, এই পোস্টের পণ্যগুলো:\n${listLines}${askedDelivery ? "\nসারা দেশে হোম ডেলিভারি আছে।" : ""}${browseLine}`;
          } else {
            const alts = pickAlternatives(new Set());
            cardsToSend = askedBrowseMore ? alts : [];
            const firstAlt = alts[0];
            publicReply = `জি ${senderName}, ইনবক্সে জানিয়ে দিচ্ছি।`;
            privateReply = askedBrowseMore && firstAlt
              ? `জি ${senderName}, আমাদের কাছে এখন ${alts.map((a) => `${a.name} (৳${a.price})`).join(", ")} আছে।${browseLine}`
              : `জি ${senderName}, আপনার কমেন্টটি পেয়েছি। কোন পণ্যটি খুঁজছেন জানালে দাম জানিয়ে দেবো।${browseLine}`;
          }

          await replyToFacebookComment(pageAccessToken, commentId, publicReply);
          await sendPrivateReplyToComment(pageAccessToken, commentId, privateReply);

          // Send Messenger product cards only when matched or when customer asked to browse more
          if (cardsToSend.length > 0 && senderId) {
            await sendFacebookProductCards(
              channel.id,
              senderId,
              cardsToSend.slice(0, 5).map((p) => ({
                title: p.name,
                subtitle: `৳${p.price} · ${p.stockQuantity > 0 ? "স্টকে আছে" : "স্টক শেষ"}`,
                imageUrl: p.images[0] || undefined,
                productUrl: appUrl ? `${appUrl}/p/${p.slug}` : storeUrl,
              }))
            ).catch(() => {});
          }
        }
      }
    }
  }

  // Always acknowledge quickly regardless of per-message outcome, per Meta's webhook requirements.
  return NextResponse.json({ received: true });
}
