import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { automationRules } from "@/db/schema.growth";

const WorkflowCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  triggerType: z.enum(["order_over_amount", "high_risk_order", "comment_keyword", "message_keyword", "abandoned_order"]),
  conditionValue: z.string().trim().max(120).optional().default(""),
  actions: z.array(z.enum(["notify_whatsapp", "tag_vip", "hold_for_advance", "send_reply", "create_ticket", "log_sheet"])).min(1),
  replyTemplate: z.string().trim().max(1000).optional().default("Workflow triggered"),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const rows = await db
    .select()
    .from(automationRules)
    .where(eq(automationRules.workspaceId, wsId))
    .orderBy(desc(automationRules.createdAt));

  return NextResponse.json({ ok: true, workflows: rows });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = WorkflowCreateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক ওয়ার্কফ্লো তথ্য দিন।" }, { status: 400 });

  const d = parsed.data;
  const serializedWorkflow = JSON.stringify({
    kind: "visual_workflow",
    triggerType: d.triggerType,
    conditionValue: d.conditionValue,
    actions: d.actions,
    note: d.replyTemplate,
  });

  const [created] = await db
    .insert(automationRules)
    .values({
      workspaceId: wsId,
      name: d.name,
      channelType: "all",
      triggerType: d.triggerType,
      triggerKeyword: d.conditionValue || null,
      replyTemplate: serializedWorkflow,
      delayMinutes: 0,
      isActive: true,
    })
    .returning();

  return NextResponse.json({ ok: true, workflow: created }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const id = new URL(req.url).searchParams.get("id") || "";
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });

  const deleted = await db
    .delete(automationRules)
    .where(and(eq(automationRules.id, id), eq(automationRules.workspaceId, wsId)))
    .returning({ id: automationRules.id });

  if (deleted.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
