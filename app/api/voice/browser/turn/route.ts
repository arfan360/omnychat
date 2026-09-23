import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { aiAgents, knowledgeItems, aiBusinessRules } from "@/db/schema.ai";
import { and, asc, eq } from "drizzle-orm";
import { completeForWorkspace } from "@/lib/ai/provider";
import { cleanVoiceText } from "@/lib/ai/text-cleaner";
import { z } from "zod";

const TurnSchema = z.object({ callId: z.string().uuid(), transcript: z.string().min(1) });

/**
 * Handles one turn of the Browser Voice MVP: customer's speech (already
 * transcribed client-side by the free, browser-native Web Speech API —
 * no paid STT call happens here) comes in as text, gets a reply from the
 * SAME guardrail-governed AI logic the messaging channels use, and the
 * reply text goes back to the client for the browser's native
 * SpeechSynthesis to speak — no paid TTS either. This is what makes the
 * MVP genuinely free-first and testable without any provider account.
 *
 * Deliberately reimplements the guardrail-prompt assembly here rather
 * than calling lib/ai/agent.ts's generateAiReply() directly, because
 * that function reads conversation history from the `messages` table
 * (text channels) whereas a call's history lives in `ai_call_messages` —
 * same reasoning engine, different persistence target.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const parsed = TurnSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { callId, transcript } = parsed.data;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  // Ownership check: the call must belong to this user's workspace.
  const [call] = await db
    .select({ id: aiCalls.id, agentId: aiCalls.agentId, status: aiCalls.status })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);
  if (!call) return NextResponse.json({ error: "Call not found for this workspace" }, { status: 404 });
  if (call.status !== "active") return NextResponse.json({ error: `Call is '${call.status}', not active` }, { status: 409 });
  if (!call.agentId) return NextResponse.json({ error: "Call has no assigned agent" }, { status: 400 });

  await db.insert(aiCallMessages).values({
    callId, workspaceId, speaker: "customer", transcriptText: transcript,
  });

  const [agent] = await db.select().from(aiAgents).where(eq(aiAgents.id, call.agentId)).limit(1);
  if (!agent) return NextResponse.json({ error: "Agent not found" }, { status: 404 });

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
  const agentName = agent.name || `${businessName} AI Voice Assistant`;

  const systemPrompt = [
    `আপনি "${agentName}" — "${businessName}" এর অফিসিয়াল এআই ভয়েস সহকারী। আপনি এখন সরাসরি ফোনে কাস্টমারের সাথে কথা বলছেন।`,
    `🗣️ মানুষের মতো স্বাভাবিক কথোপকথন: কোনো কৃত্রিম বা রোবটিক ভঙ্গি করবেন না। একদম রক্ত-মাংসের একজন আন্তরিক, বিনয়ী ও মিশুক মানুষের মতো স্বাভাবিক ছন্দে কথা বলুন। কাস্টমারকে আপন করে মিষ্টি সম্বোধন করুন ("জি ভাইয়া", "হ্যাঁ আপু", "অবশ্যই", "কেমন আছেন?", "কীভাবে সহযোগিতা করতে পারি?")।`,
    `🚫 কোনো স্টার (*) ব্যবহার নিষেধ: কোনো স্টার (* বা **) বা মার্কডাউন সাংকেতিক চিহ্ন ব্যবহার করবেন না।`,
    `🖼️ ছবি ও ভিজ্যুয়াল সক্ষমতা: কাস্টমার কোনো পণ্যের ডিজাইন বা ছবির কথা বললে বলুন "আমি আমাদের ইনবক্সে/মেসেজে এখনই সুন্দর ছবি পাঠিয়ে দিচ্ছি"। কাস্টমার কোনো ছবি দিলে বা তার বর্ণনা দিলে তা মানুষের মতো নিখুঁতভাবে বুঝে মিষ্টিভাবে পরামর্শ দিন।`,
    `পরিচয় নিয়ম: কখনো বলবেন না যে আপনি Gemini, Google, ChatGPT, Claude বা অন্য কোনো AI model। জিজ্ঞেস করলে বলুন: "আমি ${businessName}-এর অফিসিয়াল ভয়েস অ্যাসিস্ট্যান্ট।"`,
    `🚫 সবচেয়ে গুরুত্বপূর্ণ নিয়ম: কখনো সরাসরি "না", "নেই", "দুঃখিত আমাদের কাছে [X] নেই" বলবেন না। যদি কোনো পণ্য না থাকে: (১) উষ্ণভাবে বলুন সাময়িক অনুপলব্ধ, (২) সঙ্গে সঙ্গে নলেজবেস থেকে মিলিয়ে একটি বিকল্প অফার করুন এবং তার উপকার ও দাম বলুন, (৩) মিষ্টিভাবে কিনতে উৎসাহিত করুন।`,
    "ভয়েস কলে উত্তর ছোট, প্রাণবন্ত ও স্বাভাবিক রাখুন (১-২ বাক্য যথেষ্ট)। কাস্টমারের ভাষা (বাংলা/বাংলিশ) অনুসরণ করুন।",
    "নলেজবেসে নেই এমন কোনো দাম, স্টক বা তথ্য কখনো বানাবেন না।",
    `Personality: ${agent.personality}. Language: ${agent.languageMode}.`,
    agent.systemInstructions ? `মালিকের বিশেষ নির্দেশনা:\n${agent.systemInstructions}` : "",
    rules.length ? `ব্যবসায়িক নিয়ম:\n${rules.map((r) => `- ${r.ruleText}`).join("\n")}` : "",
    knowledge.length ? `════ দোকানের পণ্য তালিকা (শুধু এখান থেকে তথ্য দিন) ════\n${knowledge.map((k) => `### ${k.title}\n${k.content}`).join("\n\n")}\n════════════════════` : "নোট: এখনো নলেজবেসে পণ্য যোগ করা হয়নি।",
  ].filter(Boolean).join("\n");

  let replyText: string;
  try {
    const result = await completeForWorkspace(workspaceId, {
      systemPrompt,
      history: history.map((h) => ({
        role: h.speaker === "customer" ? "user" : "assistant",
        content: h.transcriptText,
      })),
      maxTokens: 800,
    });
    replyText = cleanVoiceText(result.text);
  } catch (err) {
    replyText = "জি ভাইয়া, নেটওয়ার্কে সামান্য সমস্যা হয়েছিল। দয়া করে কথাটি আর একবার বলবেন কি?";
    await db.insert(aiCallMessages).values({
      callId, workspaceId, speaker: "system",
      transcriptText: `AI error: ${err instanceof Error ? err.message : String(err)}`,
    });
    return NextResponse.json({ reply: replyText, error: true });
  }

  await db.insert(aiCallMessages).values({
    callId, workspaceId, speaker: "ai", transcriptText: replyText,
  });

  return NextResponse.json({ reply: replyText });
}
