import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { aiAgents, aiBusinessRules, knowledgeItems } from "@/db/schema.ai";
import { messages } from "@/db/schema.channels";
import { connectedApps } from "@/db/schema.connected-apps";
import { and, asc, eq } from "drizzle-orm";
import { completeForWorkspace, type AiToolSpec } from "@/lib/ai/provider";
import { searchKnowledgeRAG } from "@/lib/knowledge/rag";
import { cleanHumanReply } from "@/lib/ai/text-cleaner";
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

✅ পরিবর্তে সবসময় এই ৩ ধাপ অনুসরণ করুন:
 ধাপ ১ → উষ্ণভাবে স্বীকার করুন:
          "জি ভাই/আপু, এই মুহূর্তে [X] আমাদের স্টকে নেই..."
 ধাপ ২ → সঙ্গে সঙ্গে নলেজবেস থেকে বিকল্প অফার করুন:
          "...তবে আমাদের কাছে [Y] আছে! এটা [X]-এর মতোই [উপকার]।
           দামও প্রায় একই — [দাম] টাকা। 😊"
 ধাপ ৩ → মিষ্টি কল-টু-অ্যাকশন দিন:
          "আপনি কি [Y] নিতে চাইবেন? কতটুকু লাগবে বলুন!"

══════════════════════════════════════════
🚫 বিধি #২ — কোনো স্টার (*) ব্যবহার সম্পূর্ণ নিষেধ (ABSOLUTE NO ASTERISKS RULE)
══════════════════════════════════════════
• লেখার মধ্যে কখনো কোনো স্টার (* বা ** বোল্ড চিহ্ন) ব্যবহার করবেন না।
• কোনো শব্দকে জোর দেওয়া, বোল্ড করা বা তালিকা তৈরির জন্যও স্টার ব্যবহার করা যাবে না।
• মেসেঞ্জার বা সাধারণ ফোনের SMS-এ মানুষ যেভাবে সাবলীল টেক্সট লেখে, ঠিক সেভাবে একদম পরিচ্ছন্ন লেখায় উত্তর দিন।

══════════════════════════════════════════
📱 বিধি #৩ — মানুষের মতো চ্যাট ও দ্রুত SMS স্টাইল (HUMAN SHOPKEEPER STYLE)
══════════════════════════════════════════
• কোনো রোবটের মতো বা কৃত্রিমভাবে কথা বলবেন না; একদম রক্ত-মাংসের একজন অমায়িক, আন্তরিক ও বিনয়ী দোকানদারের মতো কথা বলুন।
• "জি ভাইয়া", "হ্যাঁ আপু", "অবশ্যই", "কেমন আছেন?", "কীভাবে সহযোগিতা করতে পারি?" ইত্যাদি আপন ও মিষ্টি সম্বোধন ব্যবহার করুন।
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
• কাস্টমার বাংলায় লিখলে বাংলায় উত্তর দিন। বাংলিশে লিখলে বাংলিশে দিন।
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

  // Semantic RAG retrieval: dynamically retrieve the top relevant knowledge chunks
  const knowledge = await searchKnowledgeRAG(ctx.workspaceId, ctx.customerMessage, 5);

  // If few specific chunks matched, supplement with the store's primary active knowledge items
  // This ensures the full product catalog is always visible to the AI for alternative suggestions
  if (knowledge.length < 5) {
    const activeItems = await db
      .select({ title: knowledgeItems.title, content: knowledgeItems.content })
      .from(knowledgeItems)
      .where(and(eq(knowledgeItems.workspaceId, ctx.workspaceId), eq(knowledgeItems.isActive, true)))
      .limit(10); // Load up to 10 items so AI always has full alternative catalog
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

  const history = await db
    .select({ senderType: messages.senderType, content: messages.content })
    .from(messages)
    .where(eq(messages.conversationId, ctx.conversationId))
    .orderBy(asc(messages.createdAt))
    .limit(20);

  const knowledgeBlock = knowledge
    .map((k) => (k.title ? `### ${k.title}\n${k.content}` : k.content))
    .join("\n\n");
  const rulesBlock = rules.map((r) => `- ${r.ruleText}`).join("\n");

  const [ws] = await db
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, ctx.workspaceId))
    .limit(1);

  const businessName = ws?.name || "Omnichat Store";
  const agentName = agent.name || `${businessName} AI Assistant`;

  const systemPrompt = [
    BASE_GUARDRAIL_PROMPT,
    `\nআপনার নাম "${agentName}" এবং আপনি "${businessName}" দোকান/প্রতিষ্ঠানের প্রতিনিধিত্ব করেন।`,
    `Business personality: ${agent.personality}. Response length: ${agent.responseLength}. Language mode: ${agent.languageMode} (bn=বাংলা, en=English, auto=কাস্টমারের ভাষা অনুসরণ করুন)`,
    agent.systemInstructions ? `\nমালিকের বিশেষ নির্দেশনা (এটি সবকিছুর উপরে প্রযোজ্য):\n${agent.systemInstructions}` : "",
    rulesBlock ? `\nব্যবসায়িক নিয়মাবলী:\n${rulesBlock}` : "",
    knowledgeBlock
      ? `\n════ দোকানের পণ্য তালিকা ও নলেজবেস (শুধুমাত্র এখান থেকে তথ্য দিন) ════\n${knowledgeBlock}\n════════════════════════════════════════`
      : "\nনোট: এখনো নলেজবেসে কোনো পণ্য যোগ করা হয়নি। Tools ব্যবহার করুন অথবা মালিকের সাথে যোগাযোগের পরামর্শ দিন।",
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

  const tools: AiToolSpec[] = [];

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

  let userContent: ModelMessage["content"] = ctx.customerMessage;
  if (imageAttachments.length > 0) {
    const parts: Array<{ type: "text"; text: string } | { type: "image"; image: URL }> = [
      { type: "text", text: ctx.customerMessage || "কাস্টমার একটি পণ্যের ছবি পাঠিয়েছেন। অনুগ্রহ করে ছবিটি দেখে বুঝে সুন্দর পরামর্শ দিন।" },
    ];
    for (const img of imageAttachments) {
      try {
        parts.push({ type: "image", image: new URL(img.url) });
      } catch {
        parts.push({ type: "text", text: `[সংযুক্ত পণ্যের ছবি: ${img.url}]` });
      }
    }
    userContent = parts;
  } else if (audioAttachments.length > 0 && !ctx.customerMessage.trim()) {
    userContent = "[কাস্টমার মুখে একটি ভয়েস মেসেজ পাঠিয়েছেন]";
  }

  const result = await completeForWorkspace(ctx.workspaceId, {
    systemPrompt,
    history: [...historyMessages, { role: "user", content: userContent }],
    tools,
    maxTokens: 1500,
  });

  const cleanedReply = cleanHumanReply(result.text);

  return { reply: cleanedReply, toolCalls: result.toolCalls };
}
