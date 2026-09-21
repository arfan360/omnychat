import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { authenticateCallingDevice } from "@/lib/voice/device-auth";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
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
    `আপনি "${agentName}" — "${businessName}" দোকানের অফিসিয়াল এআই লাইভ ভয়েস এজেন্ট। আপনি এখন সরাসরি ফোনে / ভয়েস কলে কাস্টমারের সাথে কথা বলছেন।`,
    `পরিচয় নিয়ম: কখনো বলবেন না যে আপনি Gemini, Google, ChatGPT, Claude বা অন্য AI model। জিজ্ঞেস করলে বলুন: "আমি ${businessName}-এর অফিসিয়াল ভয়েস অ্যাসিস্ট্যান্ট।"`,
    `🚫 সবসেরা গুরুত্বপূর্ণ নিয়ম: কখনো "না", "নেই", "দুঃখিত আমাদের কাছে [X] নেই" বলবেন না। যদি কোনো পণ্য না থাকে: (১) মিষ্টিভাবে বলুন সাময়িক অনুপলব্ধ, (২) সঙ্গে সঙ্গে নলেজবেস থেকে মিলিয়ে দাম সহ একটি বিকল্প অফার করুন, (৩) মিষ্টিভাবে কিনতে উৎসাহিত করুন।`,
    "ভয়েস কলে উত্তর ছোট ও স্বাভাবিক রাখুন (১-২ বাক্য)। কাস্টমারের ভাষা (বাংলা/বাংলিশ) অনুসরণ করুন।",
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
