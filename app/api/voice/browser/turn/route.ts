import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { aiAgents, knowledgeItems, aiBusinessRules } from "@/db/schema.ai";
import { and, desc, eq } from "drizzle-orm";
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
  const recentHistory = await db
    .select({ speaker: aiCallMessages.speaker, transcriptText: aiCallMessages.transcriptText })
    .from(aiCallMessages)
    .where(eq(aiCallMessages.callId, callId))
    .orderBy(desc(aiCallMessages.createdAt))
    .limit(20);
  const history = recentHistory.reverse();
  while (history.length > 1 && history[0].speaker !== "customer") history.shift();

  const [ws] = await db
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  const businessName = ws?.name || "Omnichat Store";
  const agentName = agent.name || `${businessName} AI Voice Assistant`;

  const systemPrompt = [
    `আপনি "${agentName}" — "${businessName}" এর অফিসিয়াল প্রতিনিধি। আপনি সরাসরি ফোনে কাস্টমারের সাথে কথা বলছেন।`,
    `🎯 পরম নিয়ম — শুধু যা জিজ্ঞাসা করা হয়েছে শুধুমাত্র তারই সরাসরি ও স্পষ্ট উত্তর দিন:
1. গ্রাহক ঠিক যে তথ্য বা বিষয়টি জানতে চেয়েছেন, শুধুমাত্র সেই প্রশ্নেরই নির্দিষ্ট উত্তর দিন।
2. কোনো অপ্রয়োজনীয় বাড়তি কথা, নিজের থেকে অন্য কোনো পণ্যের নাম, অবান্তর অফার বা বিজ্ঞাপন টেনে আনবেন না।
3. গ্রাহক যদি সালাম দেন বা কুশল জিজ্ঞেস করেন ("কেমন আছেন?"), শুধু সংক্ষিপ্ত বিনয়ী উত্তর দিন ("ওয়ালাইকুম আসসালাম ভাইয়া, আলহামদুলিল্লাহ ভালো আছি।")। কোনো পণ্যের কথা বলবেন না।
4. গ্রাহক যা জিজ্ঞাসা করেননি সে বিষয়ে কোনো কথা বলবেন না। লম্বা ভূমিকা বা অবান্তর বক্তব্য সম্পূর্ণ নিষেধ।
5. উত্তর সবসময় ১ থেকে ২ বাক্যের মধ্যে একদম সংক্ষিপ্ত, স্পষ্ট ও টু-দ্য-পয়েন্ট (To the point) রাখুন।`,
    `🗣️ ভাষা ও আচরণ: স্বাভাবিক, বিনয়ী ও মিষ্টি ভাষায় কথা বলুন ("জি ভাইয়া", "হ্যাঁ আপু")। অপ্রয়োজনীয় প্রশ্ন জুড়ে দেবেন না।`,
    `🚫 কোনো স্টার (*) বা মার্কডাউন ব্যবহার করবেন না।`,
    `পরিচয় নিয়ম: কখনো বলবেন না যে আপনি Gemini, Google বা কোনো AI model। জিজ্ঞেস করলে বলুন: "আমি ${businessName}-এর অফিসিয়াল প্রতিনিধি।"`,
    `🚫 কোনো চিন্তা বা ভাবনার কথা (thinking / reasoning / deliberation) বলবেন না। সরাসরি মিষ্টি ও স্পষ্ট বাংলায় ১-২ বাক্যের ফাইনাল উত্তর দিন।`,
    `🚫 কোনো কথা বা বাক্য দুইবার পুনরাবৃত্তি (repeat) করবেন না।`,
    "নলেজবেসে নেই এমন কোনো দাম, স্টক বা তথ্য কখনো বানাবেন না।",
    `Personality: ${agent.personality}. Language: ${agent.languageMode}.`,
    agent.systemInstructions ? `মালিকের বিশেষ নির্দেশনা:\n${agent.systemInstructions}` : "",
    rules.length ? `ব্যবসায়িক নিয়ম:\n${rules.map((r) => `- ${r.ruleText}`).join("\n")}` : "",
    knowledge.length ? `════ প্রতিষ্ঠানের তথ্যাবলী (শুধু এখান থেকে উত্তর দিন) ════\n${knowledge.map((k) => `### ${k.title}\n${k.content}`).join("\n\n")}\n════════════════════` : "",
  ].filter(Boolean).join("\n");

  let replyText: string;
  try {
    const result = await completeForWorkspace(workspaceId, {
      systemPrompt,
      history: history.map((h) => ({
        role: h.speaker === "customer" ? "user" : "assistant",
        content: cleanVoiceText(h.transcriptText),
      })),
      maxTokens: 800,
      timeoutMs: 20000,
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
