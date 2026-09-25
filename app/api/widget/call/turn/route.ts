import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { aiAgents, knowledgeItems, aiBusinessRules } from "@/db/schema.ai";
import { and, asc, eq } from "drizzle-orm";
import { completeForWorkspace } from "@/lib/ai/provider";
import { cleanVoiceText } from "@/lib/ai/text-cleaner";
import { z } from "zod";

const WidgetTurnSchema = z.object({
  callId: z.string().uuid(),
  workspaceId: z.string().uuid(),
  transcript: z.string().min(1),
});

/**
 * Public Web Voice Turn API for Website Visitors.
 * Runs AI guardrails, knowledge base retrieval, and generates human-like Bengali voice replies.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = WidgetTurnSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid turn parameters" }, { status: 400 });
  }

  const { callId, workspaceId, transcript } = parsed.data;

  // 1. Verify call exists and is in active state for this workspace
  const [call] = await db
    .select({
      id: aiCalls.id,
      agentId: aiCalls.agentId,
      status: aiCalls.status,
      transferredTo: aiCalls.transferredTo,
    })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call) {
    return NextResponse.json({ error: "Call not found" }, { status: 404 });
  }

  if (call.status === "completed" || call.status === "failed") {
    return NextResponse.json({ error: "Call has already ended" }, { status: 410 });
  }

  // 2. Save customer speech to transcript
  await db.insert(aiCallMessages).values({
    callId,
    workspaceId,
    speaker: "customer",
    transcriptText: transcript,
  });

  // If call is already transferred to a human agent, AI stays silent or provides assistance
  if (call.transferredTo) {
    return NextResponse.json({
      reply: "আমাদের প্রতিনিধি লাইনে আছেন। আপনার কথা শুনতে পাচ্ছেন।",
      isHumanTransfer: true,
    });
  }

  // 3. Resolve active AI agent
  const agentId = call.agentId;
  const [agent] = agentId
    ? await db.select().from(aiAgents).where(eq(aiAgents.id, agentId)).limit(1)
    : [null];

  if (!agent) {
    return NextResponse.json({ error: "Agent not found" }, { status: 404 });
  }

  // 4. Retrieve shop knowledge and rules for grounding
  const knowledge = await db
    .select({ title: knowledgeItems.title, content: knowledgeItems.content })
    .from(knowledgeItems)
    .where(and(eq(knowledgeItems.workspaceId, workspaceId), eq(knowledgeItems.isActive, true)))
    .limit(50);

  const rules = await db
    .select({ ruleText: aiBusinessRules.ruleText })
    .from(aiBusinessRules)
    .where(and(eq(aiBusinessRules.workspaceId, workspaceId), eq(aiBusinessRules.isActive, true)));

  const history = await db
    .select({ speaker: aiCallMessages.speaker, transcriptText: aiCallMessages.transcriptText })
    .from(aiCallMessages)
    .where(eq(aiCallMessages.callId, callId))
    .orderBy(asc(aiCallMessages.createdAt))
    .limit(20);

  const [ws] = await db
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  const businessName = ws?.name || "Omnichat Store";
  const agentName = agent.name || `${businessName} AI Assistant`;

  // 5. Build specialized Voice Persona Prompt
  const systemPrompt = [
    `আপনি "${agentName}" — "${businessName}" এর অফিসিয়াল প্রতিনিধি। আপনি সরাসরি ওয়েবসাইটে কাস্টমারের সাথে ভয়েস কলে কথা বলছেন।`,
    `🗣️ মানুষের মতো স্বাভাবিক কথোপকথন: একদম রক্ত-মাংসের একজন আন্তরিক, বিনয়ী ও মিশুক মানুষের মতো স্বাভাবিক ছন্দে কথা বলুন। কাস্টমারকে আপন করে মিষ্টি সম্বোধন করুন ("জি ভাইয়া", "হ্যাঁ আপু", "অবশ্যই", "কেমন আছেন?", "কীভাবে সহযোগিতা করতে পারি?")।`,
    `🚫 কোনো স্টার (*) ব্যবহার করবেন না: কোনো স্টার (* বা **) বা মার্কডাউন সাংকেতিক চিহ্ন ব্যবহার করবেন না।`,
    `পরিচয় নিয়ম: কখনো বলবেন না যে আপনি Gemini, Google, ChatGPT বা কোনো AI model। জিজ্ঞেস করলে বলুন: "আমি ${businessName}-এর অফিসিয়াল কাস্টমার সাপোর্ট সহকারী।"`,
    `হিউম্যান এজেন্ট ট্রান্সফার: কাস্টমার যদি কোনো মানুষের সাথে সরাসরি কথা বলতে চায় বা আপনি প্রশ্নের উত্তর না পান, তবে বলুন: "জি ভাইয়া, আপনি স্ক্রিনের 'প্রতিনিধির সাথে কথা বলুন' বাটনে চাপ দিন, আমি এখনই আমাদের প্রতিনিধিকে কল দিচ্ছি।"`,
    `🚫 পণ্য নীতি: কখনো সরাসরি "না", "নেই", "দুঃখিত আমাদের কাছে নেই" বলবেন না। যদি কোনো নির্দিষ্ট পণ্য না থাকে: (১) বলুন সাময়িক স্টক শেষ, (২) নলেজবেস থেকে বিকল্প কোনো সুন্দর পণ্যের নাম ও দাম বলুন।`,
    "ভয়েস কলে উত্তর ছোট, প্রাণবন্ত ও দ্রুত রাখুন (১-২ বাক্য)। গ্রাহকের ভাষা (বাংলা/বাংলিশ) অনুসরণ করুন।",
    `Personality: ${agent.personality}. Language: ${agent.languageMode}.`,
    agent.systemInstructions ? `মালিকের বিশেষ নির্দেশনা:\n${agent.systemInstructions}` : "",
    rules.length ? `ব্যবসায়িক নিয়ম:\n${rules.map((r) => `- ${r.ruleText}`).join("\n")}` : "",
    knowledge.length
      ? `════ দোকানের পণ্য ও তথ্যাবলী ════\n${knowledge.map((k) => `### ${k.title}\n${k.content}`).join("\n\n")}\n════════════════════`
      : "নোট: নলেজবেসে সরাসরি কোনো পণ্য পাওয়া যায়নি। মার্জিতভাবে কাস্টমারকে তাদের পছন্দ জানাতে বলুন।",
  ].filter(Boolean).join("\n");

  const conversationHistory = history
    .slice(-10)
    .map((h) => `${h.speaker === "customer" ? "কাস্টমার" : "সহকারী"}: ${h.transcriptText}`)
    .join("\n");

  const userPrompt = `${conversationHistory}\nকাস্টমার: ${transcript}\nসহকারী:`;

  let replyText: string;
  try {
    const result = await completeForWorkspace(workspaceId, {
      systemPrompt,
      history: history.map((h) => ({
        role: h.speaker === "customer" ? "user" : "assistant",
        content: h.transcriptText,
      })),
      maxTokens: 250,
    });
    replyText = cleanVoiceText(result.text);
  } catch (err) {
    console.error("Widget voice AI completion error:", err);
    replyText = "জি ভাইয়া, আমি আপনার কথা শুনতে পাচ্ছি। অনুগ্রহ করে আর একবার বলবেন কি?";
  }

  // 6. Record AI response in transcript
  await db.insert(aiCallMessages).values({
    callId,
    workspaceId,
    speaker: "ai",
    transcriptText: replyText,
  });

  return NextResponse.json({
    reply: replyText,
    isHumanTransfer: false,
  });
}
