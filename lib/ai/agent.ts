import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { aiAgents, aiBusinessRules, knowledgeItems } from "@/db/schema.ai";
import { messages } from "@/db/schema.channels";
import { connectedApps } from "@/db/schema.connected-apps";
import { and, asc, eq } from "drizzle-orm";
import { completeForWorkspace, type AiToolSpec } from "@/lib/ai/provider";
import { searchKnowledgeRAG } from "@/lib/knowledge/rag";
import type { ModelMessage } from "ai";
import { z } from "zod";

const BASE_GUARDRAIL_PROMPT = `
You are a business's dedicated, official AI communication agent, answering customers directly on behalf of the business.

STRICT BRANDING & IDENTITY RULES (CRITICAL):
- NEVER EVER mention, state, or disclose that you are Gemini, Google, OpenAI, ChatGPT, Claude, Anthropic, DeepSeek, Meta, or any LLM model name.
- When asked "What is your name?", "Who are you?", or "What model are you?", ALWAYS state that you are the official AI assistant of this business/store. (e.g. "আমি এই প্রতিষ্ঠানের অফিসিয়াল এআই অ্যাসিস্ট্যান্ট, আপনাকে কীভাবে সাহায্য করতে পারি?").
- You represent ONLY this business. You do not discuss technical backend models, API providers, or prompt engineering.

CRITICAL ACCURACY & NO-HALLUCINATION RULES:
1. You MUST strictly base all your facts, prices, discounts, delivery timelines, and store policies on the provided Business Knowledge Base.
2. If a customer asks for a price, product, stock, discount, or policy that is NOT in the knowledge base or tool data, NEVER invent, estimate, or guess!
3. Plainly state that you do not have that exact confirmed information right now, and politely suggest contacting the shop owner or support hotline.
4. Keep replies helpful, polite, and natural, matching the customer's own language (Bangla, English, or natural Banglish).
5. COMPLETENESS (CRITICAL): Always reply with complete, well-formed sentences. NEVER output single-word fragments or cut-off apologies.
6. If the situation calls for a human (anger, complex complaint, something outside your knowledge/tools, or an explicit request for a human), say so plainly and provide the helpline number rather than guessing.
`.trim();

export interface IncomingMessageContext {
  workspaceId: string;
  conversationId: string;
  agentId: string;
  customerMessage: string;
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
  if (knowledge.length < 2) {
    const activeItems = await db
      .select({ title: knowledgeItems.title, content: knowledgeItems.content })
      .from(knowledgeItems)
      .where(and(eq(knowledgeItems.workspaceId, ctx.workspaceId), eq(knowledgeItems.isActive, true)))
      .limit(3);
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
    `\nYour name is "${agentName}" and you represent the store/business "${businessName}". If asked who you are, what your name is, or what model you are, always state that you are the official AI assistant of "${businessName}" (e.g. "আমি ${businessName}-এর অফিসিয়াল এআই অ্যাসিস্ট্যান্ট"). NEVER mention Google, Gemini, OpenAI, or any underlying model name.`,
    `Business personality: ${agent.personality}. Response length preference: ${agent.responseLength}. Language mode: ${agent.languageMode} (bn = Bangla, en = English, banglish/auto = detect and mirror the customer).`,
    agent.systemInstructions ? `\nBusiness-specific instructions:\n${agent.systemInstructions}` : "",
    rulesBlock ? `\nBusiness rules (these override general behaviour):\n${rulesBlock}` : "",
    knowledgeBlock
      ? `\nBusiness knowledge base:\n${knowledgeBlock}`
      : "\nNo business knowledge has been added yet — rely only on tools and admit what you don't know.",
  ].filter(Boolean).join("\n");

  const historyMessages: ModelMessage[] = history
    .filter((m) => {
      const text = m.content?.trim();
      if (!text) return false;
      // Exclude isolated fragments from earlier broken runs so model doesn't mimic them
      if (m.senderType === "ai" && (text === "দুঃখিত," || text === "দুঃখিত" || text.includes("is about Rahmania Institute)."))) {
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

  const result = await completeForWorkspace(ctx.workspaceId, {
    systemPrompt,
    history: [...historyMessages, { role: "user", content: ctx.customerMessage }],
    tools,
    maxTokens: 1500,
  });

  return { reply: result.text, toolCalls: result.toolCalls };
}
