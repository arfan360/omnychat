import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { users } from "@/db/schema.auth";
import { aiActivityLog, conversations } from "@/db/schema.channels";

export const runtime = "nodejs";

const AssignSchema = z.object({
  conversationId: z.string().uuid(),
  assignedAgentUserId: z.string().uuid().nullable(),
  switchToHuman: z.boolean().optional(),
});

/**
 * GET /api/inbox/assign
 * Lists all members of the active workspace who can receive transferred chats.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  const members = await db
    .select({
      userId: workspaceMembers.userId,
      role: workspaceMembers.role,
      email: users.email,
    })
    .from(workspaceMembers)
    .innerJoin(users, eq(workspaceMembers.userId, users.id))
    .where(eq(workspaceMembers.workspaceId, workspaceId));

  return NextResponse.json({
    members: members.map((m) => ({
      userId: m.userId,
      email: m.email,
      displayName: m.email.split("@")[0],
      role: m.role,
    })),
  });
}

/**
 * POST /api/inbox/assign
 * Assigns or unassigns a conversation to a workspace team member.
 */
export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await req.json().catch(() => ({}));
  const parsed = AssignSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid assignment payload" }, { status: 400 });
  }

  const { conversationId, assignedAgentUserId, switchToHuman } = parsed.data;

  // Verify conversation belongs to this workspace
  const [conv] = await db
    .select({ id: conversations.id, mode: conversations.mode })
    .from(conversations)
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)))
    .limit(1);

  if (!conv) {
    return NextResponse.json({ error: "Conversation not found" }, { status: 404 });
  }

  let assigneeEmail = "অনির্ধারিত";
  if (assignedAgentUserId) {
    // Verify target agent is actually a member of THIS workspace
    const [member] = await db
      .select({ userId: workspaceMembers.userId, email: users.email })
      .from(workspaceMembers)
      .innerJoin(users, eq(workspaceMembers.userId, users.id))
      .where(
        and(
          eq(workspaceMembers.workspaceId, workspaceId),
          eq(workspaceMembers.userId, assignedAgentUserId)
        )
      )
      .limit(1);

    if (!member) {
      return NextResponse.json({ error: "Target user is not a member of this workspace" }, { status: 404 });
    }
    assigneeEmail = member.email;
  }

  const nextMode = switchToHuman && assignedAgentUserId ? "human" : conv.mode;

  await db
    .update(conversations)
    .set({
      assignedAgentUserId: assignedAgentUserId ?? null,
      mode: nextMode,
    })
    .where(and(eq(conversations.id, conversationId), eq(conversations.workspaceId, workspaceId)));

  await db
    .insert(aiActivityLog)
    .values({
      workspaceId,
      conversationId,
      actionLabel: assignedAgentUserId
        ? `চ্যাট ট্রান্সফার: ${assigneeEmail.split("@")[0]}`
        : "চ্যাট অ্যাসাইনমেন্ট বাতিল করা হয়েছে",
      toolName: "assign_agent",
      status: "success",
      detail: { assignedAgentUserId, assignedBy: session.userId, assigneeEmail },
    })
    .catch(() => {});

  return NextResponse.json({
    ok: true,
    assignedAgentUserId,
    mode: nextMode,
    assigneeName: assignedAgentUserId ? assigneeEmail.split("@")[0] : null,
  });
}
