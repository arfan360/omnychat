import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { authenticateCallingDevice } from "@/lib/voice/device-auth";
import { db } from "@/db";
import { workspaceMembers, workspaces } from "@/db/schema.core";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { aiAgents, aiBusinessRules } from "@/db/schema.ai";
import { connectedApps } from "@/db/schema.connected-apps";
import { and, asc, eq } from "drizzle-orm";
import { completeForWorkspace, type AiToolSpec } from "@/lib/ai/provider";
import { searchKnowledgeRAG } from "@/lib/knowledge/rag";
import { z } from "zod";

const TurnSchema = z.object({
  callId: z.string().uuid(),
  transcript: z.string().min(1),
  isInterruption: z.boolean().optional(),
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
      const [membership] = await db
        .select({ workspaceId: workspaceMembers.workspaceId })
        .from(workspaceMembers)
        .where(eq(workspaceMembers.userId, session.userId))
        .limit(1);
      if (membership) {
        workspaceId = membership.workspaceId;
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
    })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call) {
    return NextResponse.json({ error: "Call not found for this workspace" }, { status: 404 });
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

  // Load recent conversation turns for this call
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
  const agentName = agent.name || `${businessName} Live Voice Assistant`;

  // Assemble Guardrail System Prompt
  const systemPrompt = [
    `You are "${agentName}", the official AI LIVE VOICE agent for the store/business "${businessName}", speaking with a customer directly on a phone or live voice call.`,
    `CRITICAL IDENTITY RULE: NEVER EVER mention, reveal, or state that you are Gemini, Google, OpenAI, ChatGPT, Claude, Anthropic, or any LLM model name. If asked your name or who you are, ALWAYS state that you are the official AI assistant of "${businessName}".`,
    "Keep spoken replies natural, concise, and conversational (typically 1 to 3 short sentences max).",
    "Never invent or guess price, stock, discount, delivery date, order status, or policy information you don't actually have.",
    "Match the customer's spoken language naturally (Bangla, English, or Banglish mixing).",
    "If the customer expresses anger, asks for a human, or if you do not know the answer, politely offer a human callback.",
    `Personality: ${agent.personality}. Language Mode: ${agent.languageMode}.`,
    agent.systemInstructions ? `Business-specific instructions:\n${agent.systemInstructions}` : "",
    rules.length ? `Business rules:\n${rules.map((r) => `- ${r.ruleText}`).join("\n")}` : "",
    knowledge.length
      ? `Knowledge base:\n${knowledge.map((k) => `### ${k.title}\n${k.content}`).join("\n\n")}`
      : "No static knowledge uploaded.",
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

  let replyText: string;
  try {
    const result = await completeForWorkspace(workspaceId, {
      systemPrompt,
      history: history.map((h) => ({
        role: h.speaker === "customer" ? "user" : "assistant",
        content: h.transcriptText,
      })),
      tools,
      maxTokens: 800,
    });
    replyText = result.text;
  } catch (err) {
    replyText = "I apologize, but I'm having a brief connection issue right now. Could you please repeat that?";
    await db.insert(aiCallMessages).values({
      callId,
      workspaceId,
      speaker: "system",
      transcriptText: `AI Error: ${err instanceof Error ? err.message : String(err)}`,
    });
    return NextResponse.json({ reply: replyText, error: true, bargeInSupported: true });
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
  });
}
