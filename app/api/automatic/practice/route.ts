import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { withTenantContext } from "@/lib/db/rls-context";
import { aiAgents, aiBusinessRules, knowledgeItems } from "@/db/schema.ai";
import { products } from "@/db/schema.ecommerce";
import { completeForWorkspace } from "@/lib/ai/provider";
import { cleanHumanReply } from "@/lib/ai/text-cleaner";
import {
  classifyMessageUrgency,
  fetchMediaBytes,
  transcribeCustomerVoice,
} from "@/lib/ai/media-intake";
import type { ModelMessage } from "ai";

export const runtime = "nodejs";
export const maxDuration = 60;

const ToggleModeSchema = z.object({
  mode: z.enum(["practice", "live"]),
});

const SimulateSchema = z.object({
  customerMessage: z.string().max(2000).default(""),
  imageDataUrl: z.string().max(6_500_000).optional(),
  audioDataUrl: z.string().max(12_000_000).optional(),
  history: z
    .array(
      z.object({
        role: z.enum(["user", "assistant"]),
        content: z.string().max(2000),
      })
    )
    .max(12)
    .optional(),
});

/**
 * PATCH: Toggle between Practice Mode (safe test replies only) and Live Mode
 *        using the workspace's existing `ai_agents.isActive` flag.
 */
export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json({ error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন মোড পরিবর্তন করতে পারবেন।" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = ToggleModeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload" }, { status: 400 });
  }

  const isActive = parsed.data.mode === "live";
  const workspaceId = context.activeWorkspace.id;

  await withTenantContext(workspaceId, async (tx) => {
    const [existing] = await tx
      .select({ id: aiAgents.id })
      .from(aiAgents)
      .where(eq(aiAgents.workspaceId, workspaceId))
      .limit(1);
    if (existing) {
      await tx
        .update(aiAgents)
        .set({ isActive, updatedAt: new Date() })
        .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.id, existing.id)));
    } else {
      await tx.insert(aiAgents).values({
        workspaceId,
        name: `${context.activeWorkspace.name} AI Assistant`,
        isActive,
        allowActions: true,
      });
    }
  });

  return NextResponse.json({ ok: true, mode: parsed.data.mode, isActive });
}

/**
 * POST: Practice Simulator — runs a safe simulated customer message through
 *       the workspace's real AI instructions, business rules, knowledge base,
 *       and live product catalog WITHOUT sending anything to real customers.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });

  const body = await req.json().catch(() => ({}));
  const parsed = SimulateSchema.safeParse(body);
  if (!parsed.success || (!parsed.data.customerMessage.trim() && !parsed.data.imageDataUrl && !parsed.data.audioDataUrl)) {
    return NextResponse.json(
      { error: "invalid_payload", message: "একটি টেস্ট প্রশ্ন, ছবি অথবা ভয়েস মেসেজ দিন।" },
      { status: 400 }
    );
  }

  const workspaceId = context.activeWorkspace.id;

  try {
    // 1. REAL VOICE TRANSCRIPTION if customer sent/recorded voice in Practice Simulator
    let effectiveText = parsed.data.customerMessage.trim();
    let transcript: string | undefined;
    let voiceProvider: string | undefined;
    if (parsed.data.audioDataUrl) {
      const audioMedia = await fetchMediaBytes(workspaceId, undefined, {
        type: "audio",
        url: parsed.data.audioDataUrl,
      });
      if (!audioMedia) {
        return NextResponse.json({ error: "audio_decode_failed", message: "ভয়েস ফাইলটি পড়া যায়নি।" }, { status: 400 });
      }
      const tr = await transcribeCustomerVoice(workspaceId, audioMedia);
      if (!tr.ok) {
        return NextResponse.json({ error: "voice_failed", message: tr.error }, { status: 400 });
      }
      transcript = tr.transcript;
      voiceProvider = tr.providerUsed;
      effectiveText = effectiveText ? `${effectiveText}\n[ভয়েস: "${tr.transcript}"]` : tr.transcript;
    }

    const suggestedAction = classifyMessageUrgency(effectiveText);

    if (suggestedAction === "spam" && !parsed.data.imageDataUrl) {
      return NextResponse.json({
        ok: true,
        reply: "জি ভাই, আমাদের পণ্য, দাম বা অর্ডার সম্পর্কে কোনো প্রশ্ন থাকলে নির্দ্বিধায় জানান। 😊",
        transcript,
        voiceProvider,
        suggestedAction: "pause_spam",
      });
    }

    const [agentRows, ruleRows, knRows, prodRows] = await withTenantContext(workspaceId, (tx) =>
      Promise.all([
        tx
          .select({
            name: aiAgents.name,
            personality: aiAgents.personality,
            systemInstructions: aiAgents.systemInstructions,
          })
          .from(aiAgents)
          .where(eq(aiAgents.workspaceId, workspaceId))
          .limit(1),
        tx
          .select({ ruleText: aiBusinessRules.ruleText })
          .from(aiBusinessRules)
          .where(and(eq(aiBusinessRules.workspaceId, workspaceId), eq(aiBusinessRules.isActive, true)))
          .limit(20),
        tx
          .select({ title: knowledgeItems.title, content: knowledgeItems.content })
          .from(knowledgeItems)
          .where(and(eq(knowledgeItems.workspaceId, workspaceId), eq(knowledgeItems.isActive, true)))
          .limit(12),
        tx
          .select({ name: products.name, slug: products.slug, price: products.price, stockQuantity: products.stockQuantity, category: products.category })
          .from(products)
          .where(and(eq(products.workspaceId, workspaceId), eq(products.isActive, true)))
          .limit(30),
      ])
    );

    const agent = agentRows[0];
    const catalogBlock = prodRows
      .map((p) => `- ${p.name} (${p.category}): ৳${p.price} | স্টক: ${p.stockQuantity > 0 ? p.stockQuantity : "শেষ"} | পেজ: /p/${p.slug}`)
      .join("\n");
    const knBlock = knRows.map((k) => `### ${k.title}\n${k.content}`).join("\n\n");
    const ruleBlock = ruleRows.map((r) => `- ${r.ruleText}`).join("\n");

    const systemPrompt = [
      `আপনি "${context.activeWorkspace.name}"-এর আন্তরিক, ভদ্র ও মানুষের মতো সেলস AI সহকারী (${agent?.name || "AI Assistant"})।`,
      `এটি একটি প্র্যাকটিস/টেস্ট সিমুলেশন — আসল কাস্টমার ফোনে যেমন দেখবে ঠিক তেমন ছোট, স্পষ্ট, পরিচ্ছন্ন বাংলায় (* ছাড়া) উত্তর দিন।`,
      `ছবি দেওয়া হলে ছবিটি দেখে ধরন/রং/ডিজাইন শনাক্ত করে নিচের লাইভ প্রোডাক্ট ক্যাটালগের সাথে মিলিয়ে দাম, স্টক ও অর্ডারের তথ্য দিন।`,
      agent?.systemInstructions ? `\nমালিকের নির্দেশনা:\n${agent.systemInstructions}` : "",
      ruleBlock ? `\nব্যবসায়িক নিয়ম:\n${ruleBlock}` : "",
      catalogBlock ? `\nলাইভ প্রোডাক্ট ক্যাটালগ:\n${catalogBlock}` : "",
      knBlock ? `\nনলেজবেস:\n${knBlock}` : "",
    ]
      .filter(Boolean)
      .join("\n");

    const userContent: ModelMessage["content"] = parsed.data.imageDataUrl
      ? [
          {
            type: "text",
            text: effectiveText || "কাস্টমার একটি পণ্যের ছবি বা স্ক্রিনশট পাঠিয়েছেন। ক্যাটালগের সাথে মিলিয়ে দাম, স্টক ও বিকল্প জানান।",
          },
          { type: "image", image: parsed.data.imageDataUrl },
        ]
      : effectiveText;

    const history: ModelMessage[] = [
      ...(parsed.data.history ?? []).map((h) => ({ role: h.role, content: h.content })),
      { role: "user", content: userContent },
    ];

    const result = await completeForWorkspace(workspaceId, {
      systemPrompt,
      history,
      maxTokens: 700,
    });

    return NextResponse.json({
      ok: true,
      reply: cleanHumanReply(result.text),
      transcript,
      voiceProvider,
      suggestedAction,
      imageAnalyzed: Boolean(parsed.data.imageDataUrl),
    });
  } catch (err) {
    return NextResponse.json(
      { error: "sim_failed", message: err instanceof Error ? err.message : "টেস্ট উত্তর তৈরি করা যায়নি।" },
      { status: 400 }
    );
  }
}
