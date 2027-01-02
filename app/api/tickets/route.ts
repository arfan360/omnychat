import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { supportTickets } from "@/db/schema.v4";
import { fireAndForget, notifyWorkspace } from "@/lib/notifications/notify";

const CreateTicketSchema = z.object({
  subject: z.string().trim().min(2).max(200),
  reason: z.string().trim().max(1000).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  conversationId: z.string().uuid().optional().nullable(),
  orderId: z.string().uuid().optional().nullable(),
  assignedToUserId: z.string().uuid().optional().nullable(),
});

const PatchTicketSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["open", "in_progress", "resolved"]).optional(),
  priority: z.enum(["low", "normal", "high", "urgent"]).optional(),
  assignedToUserId: z.string().uuid().optional().nullable(),
  reason: z.string().trim().max(1000).optional(),
});

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const status = new URL(req.url).searchParams.get("status");
  const rows = await db
    .select()
    .from(supportTickets)
    .where(
      status && ["open", "in_progress", "resolved"].includes(status)
        ? and(eq(supportTickets.workspaceId, wsId), eq(supportTickets.status, status))
        : eq(supportTickets.workspaceId, wsId)
    )
    .orderBy(desc(supportTickets.createdAt))
    .limit(100);

  const nowMs = Date.now();
  const tickets = rows.map((t) => ({
    ...t,
    agingHours: Math.max(0, Math.round((nowMs - new Date(t.createdAt).getTime()) / 3_600_000)),
  }));

  return NextResponse.json({ ok: true, tickets });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = CreateTicketSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক টিকিট তথ্য দিন।" }, { status: 400 });

  const d = parsed.data;
  const slaHours = d.priority === "urgent" ? 2 : d.priority === "high" ? 6 : 24;
  const [ticket] = await db
    .insert(supportTickets)
    .values({
      workspaceId: wsId,
      subject: d.subject,
      reason: d.reason || null,
      priority: d.priority,
      conversationId: d.conversationId || null,
      orderId: d.orderId || null,
      assignedToUserId: d.assignedToUserId || null,
      slaDueAt: new Date(Date.now() + slaHours * 3_600_000),
    })
    .returning();

  fireAndForget(
    notifyWorkspace({
      workspaceId: wsId,
      type: "ticket",
      title: `🎫 নতুন সাপোর্ট টিকিট: ${d.subject}`,
      body: d.reason ? d.reason.slice(0, 180) : `অগ্রাধিকার: ${d.priority.toUpperCase()}`,
      linkUrl: "/tickets",
      urgent: d.priority === "urgent" || d.priority === "high",
    })
  );

  return NextResponse.json({ ok: true, ticket }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = PatchTicketSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

  const d = parsed.data;
  const updateSet: Record<string, unknown> = { updatedAt: new Date() };
  if (d.status !== undefined) {
    updateSet.status = d.status;
    updateSet.resolvedAt = d.status === "resolved" ? new Date() : null;
  }
  if (d.priority !== undefined) updateSet.priority = d.priority;
  if (d.assignedToUserId !== undefined) updateSet.assignedToUserId = d.assignedToUserId;
  if (d.reason !== undefined) updateSet.reason = d.reason;

  const [updated] = await db
    .update(supportTickets)
    .set(updateSet)
    .where(and(eq(supportTickets.id, d.id), eq(supportTickets.workspaceId, wsId)))
    .returning();

  if (!updated) return NextResponse.json({ error: "Ticket not found" }, { status: 404 });
  return NextResponse.json({ ok: true, ticket: updated });
}
