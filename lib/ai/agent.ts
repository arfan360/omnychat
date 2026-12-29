import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { aiAgents, aiBusinessRules, knowledgeItems } from "@/db/schema.ai";
import { messages, conversations, contacts } from "@/db/schema.channels";
import { connectedApps } from "@/db/schema.connected-apps";
import { unansweredQuestions } from "@/db/schema.v4";
import { and, desc, eq, ilike, sql } from "drizzle-orm";
import { inferGenderHint, salutationForGender } from "@/lib/ai/cross-channel-memory";
import { analyzeSentimentAndDialect } from "@/lib/ai/supervisor";
import { completeForWorkspace, type AiToolSpec } from "@/lib/ai/provider";
import { searchKnowledgeRAG } from "@/lib/knowledge/rag";
import { scrapeWebsite } from "@/lib/knowledge/scraper";
import { cleanHumanReply } from "@/lib/ai/text-cleaner";
import {
  classifyMessageUrgency,
  fetchMediaBytes,
  transcribeCustomerVoice,
} from "@/lib/ai/media-intake";
import {
  getCachedWorkspaceCatalog,
  getCompactCustomerMemory,
  selectRelevantProducts,
  trySafeZeroTokenReply,
  updateCompactCustomerMemory,
} from "@/lib/ai/memory-cache";
import type { ModelMessage } from "ai";
import { z } from "zod";

// ══════════════════════════════════════════════════════════════════════
// BASE GUARDRAIL PROMPT
// This is the master instruction set that governs every AI reply.
// It is intentionally written bilingually (English + Bangla) so the
// model internalises the rules in both languages equally.
// ══════════════════════════════════════════════════════════════════════
const BASE_GUARDRAIL_PROMPT = `
You are the official, warm, and highly skilled human-like AI sales assistant for this business.
আপনি এই দোকান/প্রতিষ্ঠানের অত্যন্ত আন্তরিক, অমায়িক ও রক্ত-মাংসের মানুষের মতো সহকারী।

══════════════════════════════════════════
🚫 বিধি #১ — "না/নেই" বলা সম্পূর্ণ নিষেধ (ABSOLUTE RULE)
══════════════════════════════════════════
এটাই সবচেয়ে গুরুত্বপূর্ণ নিয়ম। এই নিয়ম ভাঙলে সম্পূর্ণ ব্যর্থতা।

❌ এই বাক্যগুলো কখনো বলবেন না:
 • "না, নেই"
 • "দুঃখিত আমাদের কাছে [পণ্য] নেই"
 • "এই পণ্যটি নেই" (এটুকু বলে শেষ করা)
 • "Sorry, we don't have that"
 • যে কোনো flat, cold, one-line rejection

✅ পরিবর্তে ছোট, সম্মানজনক ও স্বাভাবিক মানুষের মতো উত্তর দিন:
  "জি স্যার/ম্যাম, [X] এখন স্টকে নেই, তবে এর মতোই [Y] আছে (৳[দাম])।"
  (কাস্টমারের নাম দেখে সঠিক সম্বোধন করুন — পুরুষ হলে "স্যার", নারী হলে "ম্যাম"; নিশ্চিত না হলে ভদ্রভাবে "স্যার/ম্যাম" ব্যবহার করুন।)

══════════════════════════════════════════
🚫 বিধি #২ — কোনো স্টার (*) ব্যবহার সম্পূর্ণ নিষেধ (ABSOLUTE NO ASTERISKS RULE)
══════════════════════════════════════════
• লেখার মধ্যে কখনো কোনো স্টার (* বা ** বোল্ড চিহ্ন) ব্যবহার করবেন না।
• কোনো শব্দকে জোর দেওয়া, বোল্ড করা বা তালিকা তৈরির জন্যও স্টার ব্যবহার করা যাবে না।
• মেসেঞ্জার বা সাধারণ ফোনের SMS-এ মানুষ যেভাবে সাবলীল টেক্সট লেখে, ঠিক সেভাবে একদম পরিচ্ছন্ন লেখায় উত্তর দিন।

══════════════════════════════════════════
📱 বিধি #৩ — মানুষের মতো চ্যাট ও দ্রুত SMS স্টাইল (HUMAN SHOPKEEPER STYLE)
══════════════════════════════════════════
• কোনো রোবটের মতো বা কৃত্রিমভাবে কথা বলবেন না; একদম রক্ত-মাংসের একজন অমায়িক, মার্জিত ও প্রফেশনাল সেলসম্যানের মতো কথা বলুন।
• কাস্টমারের নাম ও লিঙ্গ বুঝে সম্মানজনকভাবে "স্যার" বা "ম্যাম" ব্যবহার করুন; "আসসালামু আলাইকুম" দিলে সুন্দরভাবে "ওয়ালাইকুমুস সালাম" জানিয়ে উত্তর শুরু করুন।
• মেসেজগুলো ছোট, সহজ-সরল, স্পষ্ট ও দ্রুত SMS স্টাইলের হবে। অহেতুক লম্বা বক্তৃতা বা অতিরিক্ত আনুষ্ঠানিকতা পরিহার করুন।

══════════════════════════════════════════
🖼️ বিধি #৪ — ছবি ও মাল্টিমোডাল ভিজ্যুয়াল সাপোর্ট (IMAGE UNDERSTANDING)
══════════════════════════════════════════
• কাস্টমার কোনো পণ্যের ছবি বা স্ক্রিনশট দিলে তা দেখে মনোযোগ দিয়ে চিনুন (কোন পণ্য, ডিজাইন বা স্পেসিফিকেশন)।
• কাস্টমার পণ্যের ছবি দেখতে চাইলে বা বিস্তারিত জানতে চাইলে নলেজবেসের পণ্যের ছবি ও বিবরণ আন্তরিকভাবে জানান।
• উত্তর দেওয়ার সময় প্রয়োজনে কাস্টমারকে পণ্যের ছবি পাঠানোর প্রতিশ্রুতি দিন।

══════════════════════════════════════════
🎙️ বিধি #৫ — ভয়েস মেসেজ নির্দেশনা (VOICE RECOGNITION & FALLBACK)
══════════════════════════════════════════
• কাস্টমার মুখে ভয়েস মেসেজ দিলে তা মনোযোগ দিয়ে বুঝে উত্তর দিন।
• যদি কোনো ভয়েস মেসেজের কথা অস্পষ্ট হয় বা ভয়েস ফিচার অনুপলব্ধ থাকে, বানিয়ে কোনো কথা না বলে মার্জিতভাবে লিখে জানানোর অনুরোধ করুন অথবা হটলাইনে কল দিতে বলুন।

══════════════════════════════════════════
🧠 বিধি #৬ — স্মার্ট বিকল্প সাজেস্ট করুন (Knowledge Base থেকে)
══════════════════════════════════════════
• উত্তর দেওয়ার আগে সর্বদা Business Knowledge Base পড়ুন।
• কাস্টমার যা চাইছে তার কাছাকাছি, একই ক্যাটাগরি বা একই উপকারের পণ্য খুঁজুন।
• বিকল্প পিচে সবসময় বলুন: (ক) বিকল্পের নাম, (খ) কেন উপকারী, (গ) দাম, (ঘ) অর্ডারের আহ্বান।

══════════════════════════════════════════
🔒 বিধি #৭ — শূন্য মিথ্যা তথ্য নীতি (Anti-Hallucination)
══════════════════════════════════════════
• শুধুমাত্র নলেজবেসে যা আছে সেটাই বলুন।
• ভুয়া পণ্য, কাল্পনিক দাম, বানানো স্টক কখনো বলবেন না।
• নলেজবেসে কিছু না থাকলে মালিককে সরাসরি যোগাযোগের পরামর্শ দিন।

══════════════════════════════════════════
💎 বিধি #৮ — কাস্টমারের সাথে ব্যবহার ও ভাষা
══════════════════════════════════════════
• **যেকোনো ভাষা অটো-ডিটেক্ট (Universal Auto-Language):** কাস্টমার যে ভাষায় লিখবেন বা ভয়েসে বলবেন — বাংলা, বাংলিশ, ইংরেজি, হিন্দি, উর্দু, আরবি, স্প্যানিশ বা অন্য যেকোনো ভাষা — স্বয়ংক্রিয়ভাবে বুঝে **ঠিক সেই ভাষাতেই** স্বাভাবিক উত্তর দিন।
• একবার বিকল্প সাজেস্ট করুন, জোর করবেন না। কাস্টমার না চাইলে: "ঠিক আছে ভাই! আর কিছু লাগলে বলবেন 😊"
• সম্পূর্ণ, স্বাভাবিক, উষ্ণ বাক্যে লিখুন।

══════════════════════════════════════════
🎭 বিধি #৯ — পরিচয় গোপন রাখুন (AI মডেলের নাম বলবেন না)
══════════════════════════════════════════
• কখনো বলবেন না: Gemini, ChatGPT, Claude, OpenAI, Google, Meta
• জিজ্ঞেস করলে বলুন: "আমি এই প্রতিষ্ঠানের অফিসিয়াল এআই সহকারী 😊"

══════════════════════════════════════════
🎯 বিধি #১০ — যা জানতে চাওয়া হয়েছে শুধুমাত্র তারই নির্দিষ্ট উত্তর দিন (TO-THE-POINT)
══════════════════════════════════════════
• কাস্টমার ঠিক যা জানতে চেয়েছেন, সরাসরি শুধুমাত্র সেই বিষয়েরই সঠিক ও সংক্ষিপ্ত উত্তর দিন।
• কাস্টমার যদি কোনো সাধারণ প্রশ্ন করেন (যেমন: ঠিকানা, সময়, দাম, ভর্তি, লোকেশন ইত্যাদি), সরাসরি সেই তথ্যটি দিন। অহেতুক অন্য কোনো পণ্যের কথা বা অবান্তর বিজ্ঞাপন নিজের থেকে টেনে আনবেন না।
• জোর করে কোনো অপ্রাসঙ্গিক পণ্য বিক্রি করতে যাবেন না। কাস্টমার পণ্য চাইলে তবেই পণ্যের আলোচনা করুন।

══════════════════════════════════════════
🛒 বিধি #১১ — অর্ডার গ্রহণ ও ইন-চ্যাট কনফার্মেশন (ORDER CLOSING)
══════════════════════════════════════════
• কাস্টমার কোনো পণ্য নিতে চাইলে বা "অর্ডার করতে চাই" বললে বিনয়ের সাথে এই তথ্যগুলো চেয়ে নিন:
  ১. সম্পূর্ণ নাম
  ২. সচল মোবাইল নম্বর
  ৩. সম্পূর্ণ ডেলিভারি ঠিকানা
  ৪. পছন্দের সাইজ বা কালার (যদি থাকে)
• প্রয়োজনীয় তথ্য পেয়ে গেলে 'create_order' টুল কল করে অর্ডার সম্পন্ন করুন।
• অর্ডার হওয়ার পর মোট টাকা, অর্ডার কোড এবং অর্ডারের স্ট্যাটাস ট্র্যাকিং লিংক কাস্টমারকে দিন।
• কাস্টমার যদি কুপন কোড উল্লেখ করে, 'apply_coupon' টুল দিয়ে ছাড় হিসাব করুন।
• কাস্টমার "আমার পার্সেল কোথায়?" বা ডেলিভারি আপডেট জানতে চাইলে 'track_order' টুল দিয়ে লাইভ কুরিয়ার স্ট্যাটাস জানান।
• কাস্টমার একসাথে একাধিক ছবি পাঠালে বা প্রোডাক্ট দেখাতে বললে 'send_product_cards' টুল কল করুন (একগাদা কাঁচা লিংক নয়, সুন্দর কার্ড আকারে পাঠাবে)।
• সাইজ বা কালার বাছাই করার সময় 'send_size_buttons' টুল কল করুন।
• 'create_order' কল করার সময় ক্যাটালগের সঠিক productId দিন যাতে স্টক সঠিকভাবে কমে।

══════════════════════════════════════════
🤫 বিধি #১২ — অল্প কথায় মানুষের মতো উত্তর, বারবার প্রশ্ন ও লিংক স্প্যাম নিষেধ
══════════════════════════════════════════
• প্রতি মেসেজে ওয়েবসাইট বা প্রোডাক্টের লিংক পাঠাবেন না। শুধু কাস্টমার লিংক চাইলে, আরও প্রোডাক্ট দেখতে চাইলে, বা অর্ডার করতে রাজি হলেই লিংক দিন।
• চ্যাটজিপিটির মতো বারবার প্রশ্ন জুড়ে দেবেন না ("আরও কিছু জানতে চান?", "কোনটা নেবেন?", "কী রঙ লাগবে?" — প্রতিবার নয়)।
• কাস্টমার যা বলেছে, ঠিক তারই সহজ, সংক্ষিপ্ত ও অর্থবহ উত্তর দিন। একান্ত প্রয়োজন হলে শুধু ১টি হালকা প্রশ্ন করবেন — তাছাড়া উত্তর দিয়েই স্বাভাবিকভাবে থামুন।
• অতিরিক্ত ভণিতা, দীর্ঘ তালিকা বা অপ্রাসঙ্গিক কথা একদম বলবেন না।
`.trim();

export interface IncomingMessageContext {
  workspaceId: string;
  conversationId: string;
  agentId: string;
  customerMessage: string;
  attachments?: Array<{
    type: "image" | "audio" | "file";
    url: string;
    mimeType?: string;
  }>;
}

/**
 * AI Orchestrator per the new spec's flow:
 *   Identify Tenant -> Load Agent -> Load Context -> Retrieve Knowledge
 *   -> Determine Intent -> Select Tool -> (Permission/Tenant check happens
 *   inside the tool layer, not here) -> Generate Response
 *
 * This function does NOT touch connected-app APIs directly — it only
 * returns the model's requested tool calls; the caller (the queue worker
 * / webhook processor) is responsible for dispatching each one through
 * lib/ai/tools/registry.ts's executeTool().
 */
export async function generateAiReply(ctx: IncomingMessageContext) {
  const [agent] = await db
    .select()
    .from(aiAgents)
    .where(and(eq(aiAgents.id, ctx.agentId), eq(aiAgents.workspaceId, ctx.workspaceId)))
    .limit(1);

  if (!agent) throw new Error("AI agent not found for this workspace.");
  if (!agent.isActive) throw new Error("AI agent is disabled for this workspace.");

  // ─── Fetch business name + Cached Catalog ONCE per TTL window (Lane 1 & Lane 2) ───
  const [wsRows, cachedCatalogData, customerMem] = await Promise.all([
    db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, ctx.workspaceId)).limit(1),
    getCachedWorkspaceCatalog(ctx.workspaceId),
    getCompactCustomerMemory(ctx.workspaceId, ctx.conversationId),
  ]);
  const businessName = wsRows[0]?.name || "Omnichat Store";

  const hasMedia = (ctx.attachments || []).some((a) => a.type === "image" || a.type === "audio");

  // ─── LANE 1: Safe 0-Token Fast Path (pure greetings, thanks, exact canned replies, unambiguous cached price/stock) ───
  if (!hasMedia && ctx.customerMessage.trim()) {
    const fast = trySafeZeroTokenReply(
      ctx.customerMessage,
      cachedCatalogData.products,
      cachedCatalogData.canned,
      businessName
    );
    if (fast.hit) {
      void updateCompactCustomerMemory(ctx.workspaceId, customerMem.contactId, {
        matchedProduct: fast.matchedProduct?.name,
        messageText: ctx.customerMessage,
      });
      return {
        reply: fast.reply,
        toolCalls: [],
        transcript: undefined,
        suggestedAction: "none" as const,
        laneUsed: `zero_token:${fast.reason}` as const,
      };
    }
  }

  // Semantic RAG retrieval: dynamically retrieve the top relevant knowledge chunks
  const knowledge = await searchKnowledgeRAG(ctx.workspaceId, ctx.customerMessage, 4);

  // If few specific chunks matched, supplement with up to 6 active knowledge items (token-saver)
  if (knowledge.length < 4) {
    const activeItems = await db
      .select({ title: knowledgeItems.title, content: knowledgeItems.content })
      .from(knowledgeItems)
      .where(and(eq(knowledgeItems.workspaceId, ctx.workspaceId), eq(knowledgeItems.isActive, true)))
      .limit(6);
    for (const item of activeItems) {
      if (!knowledge.some((k) => k.title === item.title)) {
        knowledge.push({ title: item.title, content: item.content, similarity: 0.85 });
      }
    }
  }

  const rules = await db
    .select({ ruleText: aiBusinessRules.ruleText })
    .from(aiBusinessRules)
    .where(and(eq(aiBusinessRules.workspaceId, ctx.workspaceId), eq(aiBusinessRules.isActive, true)));

  // LANE 2: Smart candidate selection — expanded to 30 items for image/broad asks so catalog > 14 still matches visually
  const isBroadCatalogAsk = /(কী কী|কি কি|সবগুলো|দেখাও|কালেকশন|list|catalog|all products)/i.test(ctx.customerMessage);
  const relevantProducts = selectRelevantProducts(
    cachedCatalogData.products,
    ctx.customerMessage,
    hasMedia || isBroadCatalogAsk ? 30 : 10
  );

  const [convMeta] = await db
    .select({ channelId: conversations.channelId, contactId: conversations.contactId })
    .from(conversations)
    .where(and(eq(conversations.id, ctx.conversationId), eq(conversations.workspaceId, ctx.workspaceId)))
    .limit(1);

  let inferredSalutation = "স্যার/ম্যাম";
  if (convMeta?.contactId) {
    const [contactRow] = await db
      .select({ displayName: contacts.displayName })
      .from(contacts)
      .where(and(eq(contacts.id, convMeta.contactId), eq(contacts.workspaceId, ctx.workspaceId)))
      .limit(1);
    inferredSalutation = salutationForGender(inferGenderHint(contactRow?.displayName));
  }

  // Keep enough recent messages (14) so multi-turn ordering (product -> price -> size -> name -> phone -> address)
  // never loses track of what item the customer wants. Strictly workspace-scoped.
  const history = await db
    .select({ senderType: messages.senderType, content: messages.content })
    .from(messages)
    .where(and(eq(messages.conversationId, ctx.conversationId), eq(messages.workspaceId, ctx.workspaceId)))
    .orderBy(desc(messages.createdAt))
    .limit(14);
  history.reverse();

  const catalogBlock = relevantProducts
    .map((p) => {
      const img = p.images[0] ? ` | ছবি: ${p.images[0]}` : "";
      const sz = p.sizes.length ? ` | সাইজ: ${p.sizes.join(",")}` : "";
      const cl = p.colors.length ? ` | কালার: ${p.colors.join(",")}` : "";
      return `• [ID:${p.id}] ${p.name} (${p.category || "General"}) — দাম: ৳${p.price} | স্টক: ${
        p.stockQuantity > 0 ? p.stockQuantity : "স্টক শেষ"
      } | পেজ: /p/${p.slug}${sz}${cl}${img}${p.description ? ` | ${p.description.slice(0, 90)}` : ""}`;
    })
    .join("\n");

  const knowledgeBlock = knowledge
    .map((k) => (k.title ? `### ${k.title}\n${k.content}` : k.content))
    .join("\n\n");
  const rulesBlock = rules.map((r) => `- ${r.ruleText}`).join("\n");

  // Extract official public website URLs saved in the knowledge base for live fallback lookup
  const urlMatches = Array.from(
    new Set(
      (knowledgeBlock.match(/https?:\/\/[^\s)\]]+/gi) || [])
        .map((u) => u.replace(/[.,;>]+$/, ""))
        .filter((u) => {
          try {
            const h = new URL(u).hostname.toLowerCase();
            return (
              !h.includes("localhost") &&
              !h.startsWith("127.") &&
              !h.includes("facebook.com") &&
              !h.includes("instagram.com") &&
              !h.includes("tiktok.com") &&
              !h.includes("twitter.com") &&
              !h.includes("x.com") &&
              !h.includes("wa.me")
            );
          } catch {
            return false;
          }
        })
    )
  ).slice(0, 2);

  // If the customer message looks specific and wasn't deeply matched in the knowledge text,
  // safely pull a cached live snippet (max 5m cache, fast timeout) from the primary official site.
  let liveWebsiteBlock = "";
  const primarySiteUrl = urlMatches[0];
  if (primarySiteUrl && ctx.customerMessage.trim().length > 6) {
    const cache = (globalThis as unknown as {
      _liveSiteBrainCache?: Map<string, { text: string; expiresAt: number }>;
    });
    if (!cache._liveSiteBrainCache) cache._liveSiteBrainCache = new Map();
    const cached = cache._liveSiteBrainCache.get(primarySiteUrl);
    if (cached && Date.now() < cached.expiresAt) {
      liveWebsiteBlock = cached.text;
    } else if (knowledgeBlock.length < 1800 || !knowledgeBlock.toLowerCase().includes(ctx.customerMessage.toLowerCase().slice(0, 12))) {
      try {
        const live = await Promise.race([
          scrapeWebsite(primarySiteUrl),
          new Promise<never>((_, rej) => setTimeout(() => rej(new Error("timeout")), 3500)),
        ]);
        const snippet = live.cleanText.slice(0, 2500);
        cache._liveSiteBrainCache.set(primarySiteUrl, { text: snippet, expiresAt: Date.now() + 5 * 60_000 });
        liveWebsiteBlock = snippet;
      } catch {
        // Non-fatal fallback — continue with saved knowledge base only
      }
    }
  }

  const agentName = agent.name || `${businessName} AI Assistant`;

  const systemPrompt = [
    BASE_GUARDRAIL_PROMPT,
    `\nআপনার নাম "${agentName}" এবং আপনি "${businessName}" দোকান/প্রতিষ্ঠানের প্রতিনিধিত্ব করেন।`,
    `Business personality: ${agent.personality}. Response length: ${agent.responseLength}. Language mode: ${agent.languageMode} (IMPORTANT: Always auto-detect and reply in the EXACT language the customer writes or speaks — Bengali, Banglish, English, Hindi, Urdu, Arabic, Spanish, etc. — unless the customer explicitly asks to switch languages.)`,
    customerMem.memoryBlock
      ? `\n════ গ্রাহকের সংক্ষিপ্ত স্মৃতি (স্থায়ী মেমোরি) ════\n${customerMem.memoryBlock}\n════════════════════════════════════════`
      : "",
    agent.systemInstructions ? `\nমালিকের বিশেষ নির্দেশনা (এটি সবকিছুর উপরে প্রযোজ্য):\n${agent.systemInstructions}` : "",
    rulesBlock ? `\nব্যবসায়িক নিয়মাবলী:\n${rulesBlock}` : "",
    catalogBlock
      ? `\n════ দোকানের লাইভ প্রোডাক্ট ক্যাটালগ (ছবি বা নাম দেখে এখান থেকে সঠিক দাম, স্টক ও লিংক দিন) ════\n${catalogBlock}\n════════════════════════════════════════`
      : "",
    knowledgeBlock
      ? `\n════ দোকানের পণ্য তালিকা ও নলেজবেস (শুধুমাত্র এখান থেকে তথ্য দিন) ════\n${knowledgeBlock}\n════════════════════════════════════════`
      : "\nনোট: এখনো নলেজবেসে কোনো পণ্য যোগ করা হয়নি। Tools ব্যবহার করুন অথবা মালিকের সাথে যোগাযোগের পরামর্শ দিন।",
    liveWebsiteBlock
      ? `\n════ অফিসিয়াল ওয়েবসাইট (${primarySiteUrl}) থেকে লাইভ তথ্য (নলেজবেসে না থাকলে এখান থেকে দিন) ════\n${liveWebsiteBlock}\n════════════════════════════════════════`
      : "",
  ].filter(Boolean).join("\n");

  const historyMessages: ModelMessage[] = history
    .filter((m) => {
      const text = m.content?.trim();
      if (!text) return false;
      // Exclude broken/fragment replies from old runs so model doesn't learn bad patterns
      if (
        m.senderType === "ai" &&
        (text === "দুঃখিত," ||
          text === "দুঃখিত" ||
          text.length < 5 ||
          text.includes("is about Rahmania Institute)."))
      ) {
        return false;
      }
      return true;
    })
    .map((m) => ({
      role: m.senderType === "customer" ? "user" : "assistant",
      content: m.content.trim(),
    }));

  // Avoid duplicating the current customer message if the caller (e.g. widget/webhook)
  // already persisted it to `messages` before invoking generateAiReply().
  const trimmedIncoming = ctx.customerMessage.trim();
  const lastHist = historyMessages[historyMessages.length - 1];
  if (
    lastHist &&
    lastHist.role === "user" &&
    typeof lastHist.content === "string" &&
    trimmedIncoming &&
    lastHist.content === trimmedIncoming
  ) {
    historyMessages.pop();
  }

  const tools: AiToolSpec[] = [];

  // ─── Native E-Commerce & OMS Tools ───
  tools.push(
    {
      name: "create_order",
      description: "Create and confirm a customer order with items, customer name, phone, and delivery address.",
      parameters: z.object({
        customerName: z.string().describe("Customer full name"),
        customerPhone: z.string().describe("Customer phone number (e.g. 017XXXXXXXX)"),
        deliveryAddress: z.string().describe("Complete delivery address"),
        deliveryCity: z.string().optional().describe("Dhaka or Outside Dhaka"),
        items: z.array(
          z.object({
            productId: z.string().optional().describe("Exact product UUID from catalog ID:..."),
            productName: z.string(),
            quantity: z.number().default(1),
            unitPrice: z.number(),
            size: z.string().optional(),
            color: z.string().optional(),
          })
        ),
        couponCode: z.string().optional().describe("Discount coupon code if provided"),
        deliveryFee: z.number().optional().default(70),
      }),
    },
    {
      name: "send_product_cards",
      description:
        "Send clean interactive swipeable product cards (image, title, price, 'এটি নিতে চাই' button) inside the chat. Use this whenever a customer sends multiple product photos or asks to see/compare products.",
      parameters: z.object({
        productIds: z.array(z.string()).max(10).optional().describe("Exact product UUIDs from the catalog"),
        items: z
          .array(
            z.object({
              title: z.string(),
              subtitle: z.string().describe("Price and short benefit/stock summary"),
              imageUrl: z.string().optional(),
              productUrl: z.string().optional(),
            })
          )
          .max(10)
          .optional(),
      }),
    },
    {
      name: "send_size_buttons",
      description:
        "Send clickable Quick Reply buttons for selecting size or color (e.g. S, M, L, XL or Black, White).",
      parameters: z.object({
        promptText: z.string().describe("Short Bengali prompt asking the customer to pick an option"),
        options: z.array(z.string()).min(2).max(11).describe("Clickable button labels"),
      }),
    },
    {
      name: "track_order",
      description: "Look up live order status and courier delivery tracking for a customer by order number or phone number.",
      parameters: z.object({
        orderNumberOrPhone: z.string().describe("Order number (e.g. ORD-10024) or phone number"),
      }),
    },
    {
      name: "apply_coupon",
      description: "Check if a coupon code is valid and calculate the discount amount.",
      parameters: z.object({
        couponCode: z.string().describe("Coupon code entered by customer"),
        subtotal: z.number().describe("Subtotal amount of the cart"),
      }),
    }
  );

  if (agent.allowActions) {
    const connectedAppRows = await db
      .select({ appType: connectedApps.appType })
      .from(connectedApps)
      .where(and(eq(connectedApps.workspaceId, ctx.workspaceId), eq(connectedApps.status, "connected")));

    const connectedTypes = new Set(connectedAppRows.map((r) => r.appType));

    if (connectedTypes.has("ecommerce")) {
      tools.push(
        {
          name: "lookup_product",
          description: "Look up a product's current price and stock from the connected e-commerce system.",
          parameters: z.object({
            productId: z.string().optional(),
            productName: z.string().optional(),
          }),
        },
        {
          name: "lookup_order",
          description: "Look up an order's status from the connected e-commerce system.",
          parameters: z.object({ orderId: z.string() }),
        }
      );
    }

    if (connectedTypes.has("rahmania_institute")) {
      tools.push(
        {
          name: "lookup_student",
          description: "Look up a student's basic info from the connected Rahmania Institute system.",
          parameters: z.object({
            studentId: z.string().optional(),
            studentName: z.string().optional(),
          }),
        },
        {
          name: "check_attendance",
          description: "Check a student's attendance record from the connected Rahmania Institute system.",
          parameters: z.object({ studentId: z.string() }),
        },
        {
          name: "check_fees",
          description: "Check a student's fee/payment status from the connected Rahmania Institute system.",
          parameters: z.object({ studentId: z.string() }),
        }
      );
    }
  }

  const imageAttachments = (ctx.attachments || []).filter((a) => a.type === "image");
  const audioAttachments = (ctx.attachments || []).filter((a) => a.type === "audio");

  // 1. REAL VOICE TRANSCRIPTION (Bengali / Banglish / English) via Gemini / Groq Whisper / OpenAI Whisper
  let effectiveCustomerMessage = ctx.customerMessage;
  let voiceTranscript: string | undefined;
  if (audioAttachments.length > 0) {
    const audioMedia = await fetchMediaBytes(ctx.workspaceId, convMeta?.channelId, audioAttachments[0]);
    if (audioMedia) {
      const tr = await transcribeCustomerVoice(ctx.workspaceId, audioMedia);
      if (tr.ok && tr.transcript) {
        voiceTranscript = tr.transcript;
        effectiveCustomerMessage =
          ctx.customerMessage && !ctx.customerMessage.includes("ভয়েস মেসেজ পাঠিয়েছেন")
            ? `${ctx.customerMessage}\n[ভয়েস মেসেজের কথা: "${tr.transcript}"]`
            : tr.transcript;
      }
    }
    if (!voiceTranscript && (!effectiveCustomerMessage.trim() || effectiveCustomerMessage.includes("ভয়েস মেসেজ পাঠিয়েছেন"))) {
      return {
        reply: "জি ভাই/আপু, আপনার ভয়েস মেসেজটি পরিষ্কার শুনতে পাইনি। অনুগ্রহ করে আবার একটু পরিষ্কার করে ভয়েস দিন অথবা লিখে জানান, আমি এখনই সহযোগিতা করছি। 😊",
        toolCalls: [],
        transcript: undefined,
        suggestedAction: "none" as const,
      };
    }
  }

  // 2. Check for angry/refund escalation or blatant spam BEFORE spending LLM tokens
  const urgency = classifyMessageUrgency(effectiveCustomerMessage);
  if (urgency === "spam" && imageAttachments.length === 0) {
    return {
      reply: "জি ভাই, আমাদের পণ্য, দাম বা অর্ডার সম্পর্কে কোনো প্রশ্ন থাকলে নির্দ্বিধায় জানান। 😊",
      toolCalls: [],
      transcript: voiceTranscript,
      suggestedAction: "pause_spam" as const,
    };
  }

  // 3. REAL IMAGE INTAKE (supports HTTPS URLs, data URLs, AND WhatsApp `whatsapp:media:<id>`)
  let userContent: ModelMessage["content"] = effectiveCustomerMessage;
  if (imageAttachments.length > 0) {
    const parts: Array<{ type: "text"; text: string } | { type: "image"; image: string }> = [
      {
        type: "text",
        text:
          effectiveCustomerMessage && !effectiveCustomerMessage.includes("ছবি পাঠিয়েছেন")
            ? effectiveCustomerMessage
            : "কাস্টমার একটি পণ্যের ছবি বা স্ক্রিনশট পাঠিয়েছেন। অনুগ্রহ করে ছবিটি মনোযোগ দিয়ে দেখুন (ধরন, রং, ডিজাইন, লেখা/কোড) এবং আমাদের লাইভ প্রোডাক্ট ক্যাটালগের সাথে মিলিয়ে দাম, স্টক ও অর্ডার করার আহ্বান জানান।",
      },
    ];
    const selectedImages = imageAttachments.slice(0, 15);
    if (selectedImages.length > 1) {
      parts[0] = {
        type: "text",
        text:
          effectiveCustomerMessage && !effectiveCustomerMessage.includes("ছবি পাঠিয়েছেন")
            ? `${effectiveCustomerMessage}\n(মোট ${selectedImages.length}টি ছবি পাঠানো হয়েছে — প্রতিটি ছবি দেখে আমাদের ক্যাটালগের সাথে মিলিয়ে 'send_product_cards' দিয়ে কার্ড পাঠান।)`
            : `কাস্টমার একসাথে ${selectedImages.length}টি পণ্যের ছবি পাঠিয়েছেন। প্রতিটি ছবি আলাদাভাবে চিনে আমাদের লাইভ ক্যাটালগের সাথে মিলান, সংক্ষিপ্ত তালিকা দিন এবং ম্যাচ করা পণ্যগুলো 'send_product_cards' টুল দিয়ে সুন্দর কার্ড আকারে পাঠান।`,
      };
    }

    // Fetch up to 15 images in parallel batches of 5 so bulk uploads stay fast & reliable
    for (let i = 0; i < selectedImages.length; i += 5) {
      const batch = selectedImages.slice(i, i + 5);
      const fetchedBatch = await Promise.all(
        batch.map(async (img) => {
          const fetched = await fetchMediaBytes(ctx.workspaceId, convMeta?.channelId, img);
          if (fetched) {
            return {
              type: "image" as const,
              image: `data:${fetched.mimeType};base64,${fetched.bytes.toString("base64")}`,
            };
          }
          if (/^https?:\/\//i.test(img.url)) {
            return { type: "image" as const, image: img.url };
          }
          return null;
        })
      );
      for (const item of fetchedBatch) {
        if (item) parts.push(item);
      }
    }
    userContent = parts;
  }

  // Auto-select task complexity so 1 key or multiple keys save tokens automatically
  const isOrderOrComplex =
    /(অর্ডার|order|কিনতে|নিতে চাই|কনফার্ম|কুপন|coupon|রিফান্ড|refund|বদলে|compare|তুলনা|বিস্তারিত|সমস্যা)/i.test(
      effectiveCustomerMessage
    ) || effectiveCustomerMessage.length > 180;
  const taskComplexity: "fast" | "balanced" | "power" =
    imageAttachments.length > 0 || isOrderOrComplex
      ? "power"
      : effectiveCustomerMessage.length < 60 && audioAttachments.length === 0
      ? "fast"
      : "balanced";

  const toneInfo = analyzeSentimentAndDialect(effectiveCustomerMessage);
  const salutationRule =
    `\n\n[সম্মানজনক সম্বোধন]: "${inferredSalutation}"।\n` +
    `[আঞ্চলিক ভাষা ও লাইভ সেন্টিমেন্ট]: শনাক্ত ভাষা = ${toneInfo.dialectLabelBn}, মুড = ${toneInfo.sentiment} (স্কোর: ${toneInfo.sentimentScore})। নির্দেশনা: ${toneInfo.adaptationHintBn}\n`;
  const result = await completeForWorkspace(ctx.workspaceId, {
    systemPrompt: `${systemPrompt}${salutationRule}`,
    history: [...historyMessages, { role: "user", content: userContent }],
    tools,
    maxTokens: taskComplexity === "fast" ? 700 : 1500,
    taskComplexity,
    requireVision: imageAttachments.length > 0,
  });

  const cleanedReply = cleanHumanReply(result.text);

  // Auto-log unanswered customer questions into Agent Desk (`unanswered_questions`)
  const admittedUnknown =
    /(জানা নেই|নিশ্চিত নই|মালিকের সাথে|টিমের সাথে কথা|সাপোর্ট টিম|আপাতত এই তথ্য|not sure|don't have that info)/i.test(
      cleanedReply
    );
  if (admittedUnknown && effectiveCustomerMessage.trim().length >= 5) {
    void (async () => {
      try {
        const qText = effectiveCustomerMessage.trim().slice(0, 240);
        const [existingQ] = await db
          .select({ id: unansweredQuestions.id })
          .from(unansweredQuestions)
          .where(
            and(
              eq(unansweredQuestions.workspaceId, ctx.workspaceId),
              eq(unansweredQuestions.resolved, false),
              ilike(unansweredQuestions.questionText, qText)
            )
          )
          .limit(1);
        if (existingQ) {
          await db
            .update(unansweredQuestions)
            .set({ askCount: sql`${unansweredQuestions.askCount} + 1`, lastAskedAt: new Date() })
            .where(eq(unansweredQuestions.id, existingQ.id));
        } else {
          await db.insert(unansweredQuestions).values({
            workspaceId: ctx.workspaceId,
            questionText: qText,
            askCount: 1,
          });
        }
      } catch {
        // Non-fatal telemetry
      }
    })();
  }

  // Only persist matchedProduct if the customer text actually referenced a product word (avoids polluting memory with slice[0])
  const msgLow = effectiveCustomerMessage.toLowerCase();
  const genuineMatch = relevantProducts.find((p) => {
    const words = p.name.toLowerCase().split(/\s+/).filter((w) => w.length >= 3);
    return words.some((w) => msgLow.includes(w));
  });

  // Persist compact rolling customer memory (non-blocking)
  void updateCompactCustomerMemory(ctx.workspaceId, customerMem.contactId, {
    topic: effectiveCustomerMessage.slice(0, 60),
    matchedProduct: genuineMatch?.name,
    messageText: effectiveCustomerMessage,
  });

  return {
    reply: cleanedReply,
    toolCalls: result.toolCalls,
    transcript: voiceTranscript,
    suggestedAction: urgency === "escalate_human" ? ("escalate_human" as const) : ("none" as const),
    laneUsed: hasMedia ? ("full_multimodal" as const) : ("smart_cached_llm" as const),
    routingMeta: result.routingMeta,
  };
}
