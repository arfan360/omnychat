import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { workspaceMembers, workspaces } from "@/db/schema.core";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { aiAgents, knowledgeItems, aiBusinessRules } from "@/db/schema.ai";
import { and, asc, eq } from "drizzle-orm";
import { completeForWorkspace } from "@/lib/ai/provider";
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
 * duplicating the ~15 lines of prompt assembly was judged clearer than
 * making generateAiReply branch on two different history sources. The
 * guardrail prompt text itself matches lib/ai/agent.ts's BASE_GUARDRAIL_PROMPT
 * so voice and text behave identically.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const parsed = TurnSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { callId, transcript } = parsed.data;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);
  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  // Ownership check: the call must belong to this user's workspace.
  const [call] = await db
    .select({ id: aiCalls.id, agentId: aiCalls.agentId, status: aiCalls.status })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, membership.workspaceId)))
    .limit(1);
  if (!call) return NextResponse.json({ error: "Call not found for this workspace" }, { status: 404 });
  if (call.status !== "active") return NextResponse.json({ error: `Call is '${call.status}', not active` }, { status: 409 });
  if (!call.agentId) return NextResponse.json({ error: "Call has no assigned agent" }, { status: 400 });

  await db.insert(aiCallMessages).values({
    callId, workspaceId: membership.workspaceId, speaker: "customer", transcriptText: transcript,
  });

  const [agent] = await db.select().from(aiAgents).where(eq(aiAgents.id, call.agentId)).limit(1);
  if (!agent) return NextResponse.json({ error: "Agent not found" }, { status: 404 });

  const knowledge = await db
    .select({ title: knowledgeItems.title, content: knowledgeItems.content })
    .from(knowledgeItems)
    .where(and(eq(knowledgeItems.workspaceId, membership.workspaceId), eq(knowledgeItems.isActive, true)))
    .limit(50);
  const rules = await db
    .select({ ruleText: aiBusinessRules.ruleText })
    .from(aiBusinessRules)
    .where(and(eq(aiBusinessRules.workspaceId, membership.workspaceId), eq(aiBusinessRules.isActive, true)));
  const history = await db
    .select({ speaker: aiCallMessages.speaker, transcriptText: aiCallMessages.transcriptText })
    .from(aiCallMessages)
    .where(eq(aiCallMessages.callId, callId))
    .orderBy(asc(aiCallMessages.createdAt))
    .limit(20);

  const [ws] = await db
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, membership.workspaceId))
    .limit(1);

  const businessName = ws?.name || "Omnichat Store";
  const agentName = agent.name || `${businessName} AI Voice Assistant`;

  const systemPrompt = [
    `You are "${agentName}", the official AI VOICE agent for the store/business "${businessName}". You are speaking live with a customer on a voice call.`,
    `CRITICAL IDENTITY RULE: NEVER mention, reveal, or admit that you are Gemini, Google, OpenAI, ChatGPT, Claude, Anthropic, or any other LLM model name. If asked your name or who you are, ALWAYS proudly state that you are the official AI assistant of "${businessName}".`,
    "CRITICAL ACCURACY: You MUST strictly base all product information, prices, delivery rates, and store rules on the Business knowledge below. NEVER invent, fabricate, or guess any prices or policies not listed. If not in the knowledge, say simply that you don't have that detail and offer to transfer to a human or have the owner call back.",
    "Keep replies especially short and conversational (1 to 2 sentences) — this is spoken voice conversation, not a text chat.",
    "Match the customer's spoken language (Bangla, English, or natural Banglish).",
    "If the situation calls for a human, say so plainly rather than continuing to guess.",
    `Business personality: ${agent.personality}. Language: ${agent.languageMode}.`,
    agent.systemInstructions ? `Business-specific instructions:\n${agent.systemInstructions}` : "",
    rules.length ? `Business rules:\n${rules.map((r) => `- ${r.ruleText}`).join("\n")}` : "",
    knowledge.length ? `Business knowledge:\n${knowledge.map((k) => `### ${k.title}\n${k.content}`).join("\n\n")}` : "No business knowledge has been added yet.",
  ].filter(Boolean).join("\n");

  let replyText: string;
  try {
    const result = await completeForWorkspace(membership.workspaceId, {
      systemPrompt,
      history: history.map((h) => ({
        role: h.speaker === "customer" ? "user" : "assistant",
        content: h.transcriptText,
      })),
      maxTokens: 800,
    });
    replyText = result.text;
  } catch (err) {
    replyText = "Sorry, I'm having a technical issue right now.";
    await db.insert(aiCallMessages).values({
      callId, workspaceId: membership.workspaceId, speaker: "system",
      transcriptText: `AI error: ${err instanceof Error ? err.message : String(err)}`,
    });
    return NextResponse.json({ reply: replyText, error: true });
  }

  await db.insert(aiCallMessages).values({
    callId, workspaceId: membership.workspaceId, speaker: "ai", transcriptText: replyText,
  });

  return NextResponse.json({ reply: replyText });
}
