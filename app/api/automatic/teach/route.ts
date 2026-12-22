import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { withTenantContext } from "@/lib/db/rls-context";
import { aiBusinessRules, knowledgeItems } from "@/db/schema.ai";
import { aiActivityLog } from "@/db/schema.channels";

export const runtime = "nodejs";

const TeachSchema = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("knowledge"),
    title: z.string().min(2).max(160),
    content: z.string().min(4).max(5000),
    sourceType: z.enum(["faq", "text"]).default("faq"),
  }),
  z.object({
    kind: z.literal("rule"),
    ruleText: z.string().min(4).max(1000),
    ruleType: z.enum(["guardrail", "approval_threshold", "disclosure_restriction"]).default("guardrail"),
  }),
]);

/**
 * 1-click "এজেন্টকে শেখান" endpoint for `/automatic` hub.
 * Writes directly into existing `knowledge_items` or `ai_business_rules`.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "Forbidden", message: "শুধুমাত্র মালিক বা অ্যাডমিন এজেন্টকে নতুন নিয়ম শেখাতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = TeachSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "invalid_payload", message: "সঠিক প্রশ্ন/উত্তর বা নিয়ম লিখুন।" }, { status: 400 });
  }

  const workspaceId = context.activeWorkspace.id;

  try {
    const payload = parsed.data;
    if (payload.kind === "knowledge") {
      const [item] = await withTenantContext(workspaceId, (tx) =>
        tx
          .insert(knowledgeItems)
          .values({
            workspaceId,
            title: payload.title.trim(),
            content: payload.content.trim(),
            sourceType: payload.sourceType,
            isActive: true,
            processedStatus: "processed",
            createdBy: session.userId,
          })
          .returning({ id: knowledgeItems.id, title: knowledgeItems.title })
      );
      await withTenantContext(workspaceId, (tx) =>
        tx.insert(aiActivityLog).values({
          workspaceId,
          actionLabel: `এজেন্টকে শেখানো হয়েছে: ${item.title}`,
          toolName: "automatic_teach",
          status: "success",
          detail: { kind: "knowledge", actorEmail: session.email },
        })
      ).catch(() => {});
      return NextResponse.json({ ok: true, item });
    }

    const [rule] = await withTenantContext(workspaceId, (tx) =>
      tx
        .insert(aiBusinessRules)
        .values({
          workspaceId,
          ruleText: payload.ruleText.trim(),
          ruleType: payload.ruleType,
          isActive: true,
        })
        .returning({ id: aiBusinessRules.id, ruleText: aiBusinessRules.ruleText })
    );
    await withTenantContext(workspaceId, (tx) =>
      tx.insert(aiActivityLog).values({
        workspaceId,
        actionLabel: `নতুন নিয়ম যুক্ত হয়েছে`,
        toolName: "automatic_teach_rule",
        status: "success",
        detail: { kind: "rule", preview: rule.ruleText.slice(0, 80), actorEmail: session.email },
      })
    ).catch(() => {});
    return NextResponse.json({ ok: true, rule });
  } catch (err) {
    return NextResponse.json(
      { error: "teach_failed", message: err instanceof Error ? err.message : "সংরক্ষণ করা যায়নি।" },
      { status: 500 }
    );
  }
}
