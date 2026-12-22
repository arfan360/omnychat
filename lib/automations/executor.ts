import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { automationRules } from "@/db/schema.growth";

/**
 * Evaluates active `automation_rules` for an incoming message or Facebook comment.
 * Replaces the previously unused CRUD-only stub with real keyword matching.
 */
export async function matchAutomationRule(params: {
  workspaceId: string;
  channelType: string;
  triggerType: "comment_keyword" | "message_keyword";
  text: string;
}): Promise<{ ruleId: string; name: string; replyTemplate: string; delayMinutes: number } | null> {
  const cleanText = params.text.toLowerCase().trim();
  if (!cleanText) return null;

  const rules = await db
    .select()
    .from(automationRules)
    .where(
      and(
        eq(automationRules.workspaceId, params.workspaceId),
        eq(automationRules.triggerType, params.triggerType),
        eq(automationRules.isActive, true)
      )
    );

  for (const rule of rules) {
    if (rule.channelType !== "all" && rule.channelType !== params.channelType) continue;
    const rawKeywords = (rule.triggerKeyword || "")
      .split(/[,|;]/)
      .map((k) => k.trim().toLowerCase())
      .filter(Boolean);
    if (rawKeywords.length === 0) continue;

    if (rawKeywords.some((kw) => cleanText.includes(kw))) {
      return {
        ruleId: rule.id,
        name: rule.name,
        replyTemplate: rule.replyTemplate,
        delayMinutes: rule.delayMinutes,
      };
    }
  }
  return null;
}
