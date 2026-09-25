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

  // If call is already transferred to a human agent, AI stays silent so human representative can speak
  if (call.transferredTo) {
    return NextResponse.json({
      reply: null,
      isHumanTransfer: true,
    });
  }

  // Automatic Human Transfer Intent Detection
  const lowerTranscript = transcript.toLowerCase();
  const isAskingForHuman =
    lowerTranscript.includes("ট্রান্সফার") ||
    lowerTranscript.includes("ট্রানস্ফার") ||
    lowerTranscript.includes("মানুষ") ||
    lowerTranscript.includes("হিউম্যান") ||
    lowerTranscript.includes("প্রতিনিধি") ||
    lowerTranscript.includes("human") ||
    lowerTranscript.includes("transfer") ||
    lowerTranscript.includes("agent") ||
    lowerTranscript.includes("ম্যানেজার") ||
    lowerTranscript.includes("অফিসার");

  if (isAskingForHuman) {
    const transferReply = "জি অবশ্যই ভাইয়া, আমি এখনই কলটি আমাদের প্রতিনিধির কাছে ট্রান্সফার করছি। অনুগ্রহ করে একটু লাইনে থাকুন...";
    await db.insert(aiCallMessages).values({
      callId,
      workspaceId,
      speaker: "ai",
      transcriptText: transferReply,
    });
    return NextResponse.json({
      reply: transferReply,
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
    `🎯 পরম নিয়ম — শুধু যা জিজ্ঞাসা করা হয়েছে শুধুমাত্র তারই সরাসরি ও স্পষ্ট উত্তর দিন:
1. গ্রাহক ঠিক যে তথ্য বা বিষয়টি জানতে চেয়েছেন, শুধুমাত্র সেই প্রশ্নেরই নির্দিষ্ট উত্তর দিন।
2. কোনো অপ্রয়োজনীয় বাড়তি কথা, নিজের থেকে অন্য কোনো পণ্যের নাম, অবান্তর অফার বা বিজ্ঞাপন টেনে আনবেন না।
3. গ্রাহক যদি সালাম দেন বা কুশল জিজ্ঞেস করেন ("কেমন আছেন?"), শুধু সংক্ষিপ্ত বিনয়ী উত্তর দিন ("ওয়ালাইকুম আসসালাম ভাইয়া, আলহামদুলিল্লাহ ভালো আছি।")। কোনো পণ্যের কথা বলবেন না।
4. গ্রাহক যা জিজ্ঞাসা করেননি সে বিষয়ে কোনো কথা বলবেন না। লম্বা ভূমিকা বা অবান্তর বক্তব্য সম্পূর্ণ নিষেধ।
5. উত্তর সবসময় ১ থেকে ২ বাক্যের মধ্যে একদম সংক্ষিপ্ত, স্পষ্ট ও টু-দ্য-পয়েন্ট (To the point) রাখুন।`,
    `🗣️ ভাষা ও আচরণ: স্বাভাবিক, বিনয়ী ও মিষ্টি ভাষায় কথা বলুন ("জি ভাইয়া", "হ্যাঁ আপু")। অপ্রয়োজনীয় প্রশ্ন জুড়ে দেবেন না।`,
    `🚫 কোনো স্টার (*) বা মার্কডাউন সাংকেতিক চিহ্ন ব্যবহার করবেন না।`,
    `পরিচয় নিয়ম: কখনো বলবেন না যে আপনি Gemini, Google বা কোনো AI model। জিজ্ঞেস করলে বলুন: "আমি ${businessName}-এর অফিসিয়াল কাস্টমার সাপোর্ট প্রতিনিধি।"`,
    `হিউম্যান এজেন্ট ট্রান্সফার: গ্রাহক যদি কোনো মানুষের সাথে কথা বলতে চান বা আপনি তথ্য না জানেন, তবে বলুন: "জি ভাইয়া, আপনি স্ক্রিনের 'প্রতিনিধির সাথে কথা বলুন' বাটনে চাপ দিন, আমি এখনই আমাদের প্রতিনিধিকে কল দিচ্ছি।"`,
    `🚫 কোনো চিন্তা বা ভাবনার কথা (thinking / reasoning / deliberation) বলবেন না। সরাসরি মিষ্টি ও স্পষ্ট বাংলায় ১-২ বাক্যের ফাইনাল উত্তর দিন।`,
    `🚫 কোনো কথা বা বাক্য দুইবার পুনরাবৃত্তি (repeat) করবেন না।`,
    `Personality: ${agent.personality}. Language: ${agent.languageMode}.`,
    agent.systemInstructions ? `মালিকের বিশেষ নির্দেশনা:\n${agent.systemInstructions}` : "",
    rules.length ? `ব্যবসায়িক নিয়ম:\n${rules.map((r) => `- ${r.ruleText}`).join("\n")}` : "",
    knowledge.length
      ? `════ প্রতিষ্ঠানের তথ্যাবলী (শুধু এখান থেকে উত্তর দিন) ════\n${knowledge.map((k) => `### ${k.title}\n${k.content}`).join("\n\n")}\n════════════════════`
      : "",
  ].filter(Boolean).join("\n");

  let replyText: string;
  try {
    const result = await completeForWorkspace(workspaceId, {
      systemPrompt,
      history: history.map((h) => ({
        role: h.speaker === "customer" ? "user" : "assistant",
        content: cleanVoiceText(h.transcriptText),
      })),
      maxTokens: 500,
    });
    replyText = cleanVoiceText(result.text);
  } catch (err) {
    console.error("Widget voice AI completion error:", err);
    replyText = "জি ভাইয়া, কথাটি বুঝতে পারিনি। দয়া করে আর একবার বলবেন কি?";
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
