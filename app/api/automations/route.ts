import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { automationRules } from "@/db/schema.growth";

const CreateRuleSchema = z.object({
  name: z.string().trim().min(2).max(120),
  channelType: z.enum(["all", "facebook", "instagram", "whatsapp", "telegram", "website_chat"]).default("all"),
  triggerType: z.enum(["comment_keyword", "message_keyword", "abandoned_order", "follow_up"]),
  triggerKeyword: z.string().trim().max(200).optional(),
  replyTemplate: z.string().trim().min(2).max(2000),
  delayMinutes: z.number().int().min(0).max(10080).default(0),
});

const ToggleRuleSchema = z.object({
  id: z.string().uuid(),
  isActive: z.boolean(),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const rules = await db
    .select()
    .from(automationRules)
    .where(eq(automationRules.workspaceId, context.activeWorkspace.id))
    .orderBy(desc(automationRules.createdAt));

  return NextResponse.json({ rules });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const body = await req.json().catch(() => ({}));
  const parsed = CreateRuleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "সঠিক রুল তথ্য দিন।" }, { status: 400 });
  }
  if (
    (parsed.data.triggerType === "comment_keyword" || parsed.data.triggerType === "message_keyword") &&
    !parsed.data.triggerKeyword?.trim()
  ) {
    return NextResponse.json({ error: "কীওয়ার্ড ট্রিগারের জন্য অন্তত একটি কীওয়ার্ড দিন।" }, { status: 400 });
  }

  const [rule] = await db
    .insert(automationRules)
    .values({
      workspaceId: context.activeWorkspace.id,
      name: parsed.data.name,
      channelType: parsed.data.channelType,
      triggerType: parsed.data.triggerType,
      triggerKeyword: parsed.data.triggerKeyword || null,
      replyTemplate: parsed.data.replyTemplate,
      delayMinutes: parsed.data.delayMinutes,
      isActive: true,
    })
    .returning();

  return NextResponse.json({ success: true, rule }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const body = await req.json().catch(() => ({}));
  const parsed = ToggleRuleSchema.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

  const updated = await db
    .update(automationRules)
    .set({ isActive: parsed.data.isActive, updatedAt: new Date() })
    .where(and(eq(automationRules.id, parsed.data.id), eq(automationRules.workspaceId, workspaceId)))
    .returning({ id: automationRules.id });

  if (updated.length === 0) return NextResponse.json({ error: "Rule not found" }, { status: 404 });
  return NextResponse.json({ success: true });
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const id = new URL(req.url).searchParams.get("id");
  if (!id || !z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const deleted = await db
    .delete(automationRules)
    .where(and(eq(automationRules.id, id), eq(automationRules.workspaceId, workspaceId)))
    .returning({ id: automationRules.id });

  if (deleted.length === 0) return NextResponse.json({ error: "Rule not found" }, { status: 404 });
  return NextResponse.json({ success: true });
}
