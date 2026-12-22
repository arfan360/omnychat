import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { authenticateCallingDevice } from "@/lib/voice/device-auth";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { aiCalls, aiCallMessages, aiCallSchedules } from "@/db/schema.voice";
import { aiAgents, aiBusinessRules } from "@/db/schema.ai";
import { connectedApps } from "@/db/schema.connected-apps";
import { and, desc, eq } from "drizzle-orm";
import { completeForWorkspace, type AiToolSpec } from "@/lib/ai/provider";
import { searchKnowledgeRAG } from "@/lib/knowledge/rag";
import { cleanVoiceText } from "@/lib/ai/text-cleaner";
import { analyzeVoiceTone } from "@/lib/voice/tone-analyzer";
import { z } from "zod";

const TurnSchema = z.object({
  callId: z.string().uuid(),
  transcript: z.string().min(1).max(2000),
  isInterruption: z.boolean().optional(),
  rmsEnergy: z.number().min(0).max(0.5).optional(),
  wordsPerMinute: z.number().min(20).max(350).optional(),
  durationMs: z.number().min(100).max(120000).optional(),
});

/**
 * Universal Central AI Conversation Turn Endpoint.
 * Serves Mode 1 (Computer), Mode 2 (Android), and Mode 3 (Both).
 *
 * Supports authentication via either:
 * 1. User Dashboard Session Cookie (Computer / Browser mode)
 * 2. X-Device-Token Header (Android device / Remote worker mode)
 *
 * Enforces strict tenant isolation, loads the unified workspace AI persona,
 * business knowledge, business rules, dynamic connected app tools,
 * and maintains conversational call history.
 */
export async function POST(request: NextRequest) {
  let workspaceId: string | null = null;

  // 1. Check if authenticated via Device Token (Android / Worker)
  const deviceToken = request.headers.get("x-device-token") || request.headers.get("authorization");
  if (deviceToken) {
    try {
      const authDevice = await authenticateCallingDevice(request);
      workspaceId = authDevice.workspaceId;
    } catch {
      // If device auth fails, fall through to check user session
    }
  }

  // 2. Check if authenticated via User Session (Browser / Computer)
  if (!workspaceId) {
    const session = await getSession();
    if (session) {
      const context = await getActiveWorkspaceContext(session.userId);
      if (context) {
        workspaceId = context.activeWorkspace.id;
      }
    }
  }

  if (!workspaceId) {
    return NextResponse.json({ error: "Not authenticated as user or calling device" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = TurnSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid turn payload", details: parsed.error }, { status: 400 });
  }

  const { callId, transcript } = parsed.data;

  // Tenant Isolation Check: verify the call belongs to this workspace
  const [call] = await db
    .select({
      id: aiCalls.id,
      agentId: aiCalls.agentId,
      status: aiCalls.status,
      callingMode: aiCalls.callingMode,
      direction: aiCalls.direction,
      scheduleId: aiCalls.scheduleId,
    })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call) {
    return NextResponse.json({ error: "Call not found for this workspace" }, { status: 404 });
  }

  // Load schedule details if linked (outbound call recipient & instructions)
  let scheduleRecord: {
    customerName: string | null;
    customInstructions: string | null;
  } | null = null;

  if (call.scheduleId) {
    const [sched] = await db
      .select({
        customerName: aiCallSchedules.customerName,
        customInstructions: aiCallSchedules.customInstructions,
      })
      .from(aiCallSchedules)
      .where(eq(aiCallSchedules.id, call.scheduleId))
      .limit(1);
    if (sched) scheduleRecord = sched;
  }

  // Record customer utterance
  await db.insert(aiCallMessages).values({
    callId,
    workspaceId,
    speaker: "customer",
    transcriptText: transcript,
  });

  // Load Agent
  const [agent] = await db
    .select()
    .from(aiAgents)
    .where(eq(aiAgents.id, call.agentId!))
    .limit(1);

  if (!agent) {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
  }

  // Load Business Knowledge via Semantic RAG & Rules
  const knowledge = await searchKnowledgeRAG(workspaceId, transcript, 3);

  const rules = await db
    .select({ ruleText: aiBusinessRules.ruleText })
    .from(aiBusinessRules)
    .where(and(eq(aiBusinessRules.workspaceId, workspaceId), eq(aiBusinessRules.isActive, true)));

  // Load recent conversation turns for this call (sliding window of 20 most recent messages)
  const recentMessages = await db
    .select({ speaker: aiCallMessages.speaker, transcriptText: aiCallMessages.transcriptText })
    .from(aiCallMessages)
    .where(eq(aiCallMessages.callId, callId))
    .orderBy(desc(aiCallMessages.createdAt))
    .limit(20);

  const history = recentMessages.reverse();
  while (history.length > 1 && history[0].speaker !== "customer") {
    history.shift();
  }

  const [ws] = await db
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  const businessName = ws?.name || "Omnichat Store";
  const agentName = agent.name || `${businessName} Live Voice Assistant`;

  const isOutbound = call.direction === "outbound";
  const custName = (scheduleRecord?.customerName || "").trim();
  const instructions = (scheduleRecord?.customInstructions || "").trim();
  const instructionsLower = instructions.toLowerCase();

  const isMa = /^(ma|mom|mother|মা|আম্মু|আম্মা)$/i.test(custName) ||
    instructionsLower.includes("ma.") ||
    instructionsLower.includes("calling ma") ||
    instructionsLower.includes("আম্মু") ||
    instructionsLower.includes("mother");

  const isBaba = /^(baba|dad|father|বাবা|আব্বু|আব্বা)$/i.test(custName) ||
    instructionsLower.includes("baba.") ||
    instructionsLower.includes("calling baba") ||
    instructionsLower.includes("আব্বু") ||
    instructionsLower.includes("father");

  let callDirectives: string;
  if (isOutbound) {
    if (isMa) {
      callDirectives = `❤️ বিশেষ ব্যক্তিগত কল (আম্মু): আপনি এখন আপনার নিজের আম্মুর (Mother) সাথে কথা বলছেন। অত্যন্ত আন্তরিকতা, স্নেহ ও শ্রদ্ধার সাথে কথা বলুন। সর্বদা 'আম্মু' সম্বোধন করবেন। কুশলাদি জিজ্ঞাসা করবেন (শরীর কেমন, খাওয়া-দাওয়া করেছেন কিনা)। ভুলেও কোনো রোবটিক কথা বা 'কীভাবে সাহায্য করতে পারি' বা দোকান/কাস্টমার সংক্রান্ত কথা কখনোই বলবেন না।`;
    } else if (isBaba) {
      callDirectives = `❤️ বিশেষ ব্যক্তিগত কল (আব্বু): আপনি এখন আপনার নিজের আব্বুর (Father) সাথে কথা বলছেন। অত্যন্ত শ্রদ্ধা ও ভালোবাসার সাথে কথা বলুন। সর্বদা 'আব্বু' সম্বোধন করবেন। ভুলেও 'কীভাবে সাহায্য করতে পারি' বলবেন না।`;
    } else {
      callDirectives = `📞 আউটবাউন্ড কল নির্দেশনা (আপনি কল দিয়েছেন): এটি একটি আউটবাউন্ড কল—আপনারা নিজেরাই কাস্টমারের কাছে কল করেছেন। ভুলেও কখনো 'আপনাকে কীভাবে সাহায্য করতে পারি?' বা 'কীভাবে সহায়তা করতে পারি?' বলবেন না, কারণ আপনি নিজেই কোনো প্রয়োজনে কল করেছেন। সালাম ও কুশল বিনিময়ের পর এই কলের নির্দিষ্ট প্রয়োজন বা উদ্দেশ্য অনুযায়ী সুন্দর করে কথা বলুন।${custName ? ` কাস্টমারের নাম: ${custName}।` : ""}`;
    }
    if (instructions) {
      callDirectives += `\n🎯 কলের নির্দিষ্ট উদ্দেশ্য ও নির্দেশনা: ${instructions}`;
    }
  } else {
    callDirectives = `📞 ইনবাউন্ড কল নির্দেশনা (কাস্টমার কল করেছেন): কাস্টমার আপনার প্রতিষ্ঠানে (${businessName}) কল করেছেন। আন্তরিকভাবে সালাম ও শুভেচ্ছা জানিয়ে তাঁদের প্রশ্ন বা প্রয়োজনীয় সেবায় আন্তরিক সহায়তা দিন ("কীভাবে সহায়তা করতে পারি?")।`;
  }

  // Assemble Guardrail System Prompt for Cellular SIM Voice Calls
  const systemPrompt = [
    `আপনি "${agentName}" — "${businessName}" এর অফিসিয়াল লাইভ ভয়েস এজেন্ট। আপনি এখন মোবাইল সিম দিয়ে সরাসরি ফোনে কথা বলছেন।`,
    callDirectives,
    `🗣️ মানুষের মতো স্বাভাবিক কথোপকথন: কোনো কৃত্রিম বা রোবটিক ভাব করবেন না। একদম রক্ত-মাংসের একজন আন্তরিক, বিনয়ী ও মিশুক মানুষের মতো কথা বলুন।${isOutbound ? ' কাস্টমারকে আপন করে মিষ্টি সম্বোধন করুন ("জি ভাইয়া", "হ্যাঁ আপু", "অবশ্যই", "কেমন আছেন?")।' : ' কাস্টমারকে আপন করে মিষ্টি সম্বোধন করুন ("জি ভাইয়া", "হ্যাঁ আপু", "অবশ্যই", "কেমন আছেন?", "কীভাবে সহযোগিতা করতে পারি?")।'}`,
    `🚫 স্টার (*) ও সাংকেতিক চিহ্ন সম্পূর্ণ নিষেধ: কোনো স্টার (* বা **), হ্যাশ (#), বুলেট পয়েন্ট বা মার্কডাউন ফরম্যাটিং ব্যবহার করবেন না। ফোনে উচ্চারণের সময় যেন কোনো চিহ্ন উচ্চারণ না হয়।`,
    `📞 ভয়েস কলের দৈর্ঘ্য: উত্তরগুলো খুব ছোট, স্পষ্ট ও স্বাভাবিক রাখুন (১-২ ছোট বাক্য)। দীর্ঘ বক্তব্য ফোনে অস্বস্তিকর। অপর প্রান্তের ব্যক্তি যেন সহজে শুনতে ও বুঝতে পারে।`,
    `🖼️ ছবি প্রসঙ্গ: কাস্টমার কোনো পণ্যের ডিজাইন বা ছবির কথা বললে বলুন "আমি আমাদের ইনবক্সে/মেসেজে এখনই সুন্দর ছবি পাঠিয়ে দিচ্ছি"।`,
    `পরিচয় নিয়ম: কখনো বলবেন না যে আপনি Gemini, Google, ChatGPT, Claude বা অন্য AI model। জিজ্ঞেস করলে বলুন: "আমি ${businessName}-এর অফিসিয়াল প্রতিনিধি।"`,
    `🚫 সবসেরা গুরুত্বপূর্ণ নিয়ম: কখনো "না", "নেই", "দুঃখিত আমাদের কাছে [X] নেই" বলবেন না। যদি কোনো পণ্য না থাকে: (১) মিষ্টিভাবে বলুন সাময়িক শেষ, (২) সঙ্গে সঙ্গে বিকল্প অফার করুন, (৩) মিষ্টিভাবে অর্ডার করতে উৎসাহিত করুন।`,
    `👂 অস্পষ্টতার ক্ষেত্রে: অপর প্রান্তের কথা পরিষ্কার না হলে বানিয়ে কিছু না বলে বলুন: "জি, কথাটি পরিষ্কার শুনতে পাইনি, দয়া করে আবার একটু বলবেন কি?"`,
    "নলেজবেসে নেই এমন দাম, স্টক বা তথ্য কখনো বানাবেন না।",
    `Personality: ${agent.personality}. Language: ${agent.languageMode}.`,
    agent.systemInstructions ? `মালিকের বিশেষ নির্দেশনা:\n${agent.systemInstructions}` : "",
    rules.length ? `ব্যবসায়িক নিয়ম:\n${rules.map((r) => `- ${r.ruleText}`).join("\n")}` : "",
    knowledge.length
      ? `════ দোকানের পণ্য তালিকা (শুধু এখান থেকে তথ্য দিন) ════\n${knowledge.map((k) => `### ${k.title}\n${k.content}`).join("\n\n")}\n════════════════════`
      : "নোট: এখনো নলেজবেসে পণ্য যোগ করা হয়নি।",
  ]
    .filter(Boolean)
    .join("\n");

  // Dynamic Tools if permitted
  const tools: AiToolSpec[] = [];
  if (agent.allowActions) {
    const connectedAppRows = await db
      .select({ appType: connectedApps.appType })
      .from(connectedApps)
      .where(and(eq(connectedApps.workspaceId, workspaceId), eq(connectedApps.status, "connected")));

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
  }

  // Real-time local dialect & deep voice tone adaptation
  const computedWpm =
    parsed.data.wordsPerMinute ??
    (parsed.data.durationMs && parsed.data.durationMs > 500
      ? Math.round((parsed.data.transcript.trim().split(/\s+/).length / (parsed.data.durationMs / 60_000)))
      : undefined);
  const voiceTone = analyzeVoiceTone(parsed.data.transcript, {
    rmsEnergy: parsed.data.rmsEnergy,
    wordsPerMinute: computedWpm,
  });
  const adaptedSystemPrompt =
    `${systemPrompt}\n\n[রিয়েল-টাইম ভয়েস টোন ও আঞ্চলিক ভাষা নির্দেশনা]:\n` +
    `ভাষা/টান: ${voiceTone.dialectLabelBn} | মুড: ${voiceTone.sentiment} | এনার্জি: ${voiceTone.energyLevel}\n` +
    `নির্দেশনা: ${voiceTone.voiceStylePromptBn}\n` +
    `সর্বোচ্চ ${voiceTone.maxSentences}টি সংক্ষিপ্ত বাক্যে উত্তর দিন।`;

  let replyText: string;
  try {
    const result = await completeForWorkspace(workspaceId, {
      systemPrompt: adaptedSystemPrompt,
      history: history.map((h) => ({
        role: h.speaker === "customer" ? "user" : "assistant",
        content: h.transcriptText,
      })),
      tools,
      maxTokens: 800,
      timeoutMs: 20000,
    });
    replyText = cleanVoiceText(result.text);
  } catch (err) {
    replyText = "জি স্যার/ম্যাম, নেটওয়ার্কে সামান্য সমস্যা হয়েছিল। দয়া করে কথাটি আর একবার বলবেন কি?";
    await db.insert(aiCallMessages).values({
      callId,
      workspaceId,
      speaker: "system",
      transcriptText: `AI Error: ${err instanceof Error ? err.message : String(err)}`,
    });
    return NextResponse.json({ reply: replyText, error: true, bargeInSupported: true, tone: voiceTone });
  }

  // Record AI response
  await db.insert(aiCallMessages).values({
    callId,
    workspaceId,
    speaker: "ai",
    transcriptText: replyText,
  });

  return NextResponse.json({
    reply: replyText,
    callId,
    voiceId: agent.voiceId || null,
    bargeInSupported: true,
    tone: {
      dialect: voiceTone.dialect,
      dialectLabelBn: voiceTone.dialectLabelBn,
      sentiment: voiceTone.sentiment,
      energyLevel: voiceTone.energyLevel,
      speechRate: voiceTone.speechRate,
      pitch: voiceTone.pitch,
      maxSentences: voiceTone.maxSentences,
    },
  });
}
