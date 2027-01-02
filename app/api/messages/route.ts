import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { notifications } from "@/db/schema.v4";
import { notifySuperAdmins, notifyWorkspace } from "@/lib/notifications/notify";
import { throttle } from "@/lib/rate-limit";
import { withSystemContext } from "@/lib/db/rls-context";

const MESSAGE_TYPES = [
  "admin_reply",
  "admin_notice",
  "sent_message",
  "payment_approved",
  "payment_rejected",
  "workspace_approved",
  "workspace_suspended",
  "permission_approved",
  "permission_rejected",
] as const;

const SendMessageSchema = z.object({
  targetWorkspaceId: z.string().uuid().optional(),
  subject: z.string().trim().min(1).max(140).optional(),
  body: z.string().trim().min(2).max(1500),
  linkUrl: z.string().trim().max(240).optional(),
  replyToNotificationId: z.string().uuid().optional(),
});

const DeleteMessageSchema = z.object({
  id: z.string().uuid(),
});

/**
 * GET /api/messages
 * Dedicated in-app "বার্তা" (Messages) inbox for merchants (strictly tenant-scoped).
 * Shows all admin replies, payment approval/rejection notes, account approval messages,
 * permission decisions, notices, and the merchant's own sent messages.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const rows = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.workspaceId, wsId), inArray(notifications.type, [...MESSAGE_TYPES])))
    .orderBy(desc(notifications.createdAt))
    .limit(120);

  return NextResponse.json({
    ok: true,
    workspaceId: wsId,
    workspaceName: context.activeWorkspace.name,
    isSuperAdmin: isSuperAdminEmail(session.email),
    unreadCount: rows.filter((r) => !r.isRead && r.type !== "sent_message").length,
    messages: rows,
  });
}

/**
 * POST /api/messages
 * Two-way in-app messaging:
 * - Super Admin (with targetWorkspaceId): sends a direct reply to any merchant workspace
 *   + triggers real Web Push to the merchant's phone & PC.
 * - Merchant (without targetWorkspaceId): sends a direct message/inquiry to Super Admin
 *   + saves a sent copy in the merchant's "বার্তা" inbox + triggers real Web Push to Super Admin.
 */
export async function POST(req: NextRequest) {
  const session = await getSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const throttled = throttle(req, "messages:send", 20, 60_000, session.userId);
  if (throttled) return throttled;

  const parsed = SendMessageSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "কমপক্ষে ২ অক্ষরের বার্তা লিখুন।" }, { status: 400 });
  }

  const isSuper = isSuperAdminEmail(session.email);
  const { targetWorkspaceId, subject, body, linkUrl } = parsed.data;

  // Case 1: Super Admin replying directly to a specific merchant workspace
  if (targetWorkspaceId) {
    if (!isSuper) {
      return NextResponse.json({ error: "Forbidden" }, { status: 403 });
    }

    const target = await withSystemContext(async (tx) => {
      const [ws] = await tx
        .select({ id: workspaces.id, name: workspaces.name })
        .from(workspaces)
        .where(eq(workspaces.id, targetWorkspaceId))
        .limit(1);
      return ws ?? null;
    });

    if (!target) {
      return NextResponse.json({ error: "দোকানটি পাওয়া যায়নি।" }, { status: 404 });
    }

    const safeLink =
      linkUrl && linkUrl.startsWith("/") && !linkUrl.startsWith("//") ? linkUrl : "/messages";
    const title = subject?.trim()
      ? `💬 অ্যাডমিন উত্তর: ${subject.trim()}`
      : "💬 অ্যাডমিনের পক্ষ থেকে নতুন উত্তর";

    const sent = await notifyWorkspace({
      workspaceId: target.id,
      type: "admin_reply",
      title,
      body,
      linkUrl: safeLink,
      urgent: true,
    });

    return NextResponse.json(
      {
        ok: true,
        sentTo: target.name,
        notificationId: sent.notificationId,
        pushSent: sent.pushSent,
      },
      { status: 201 }
    );
  }

  // Case 2: Merchant sending a message/reply to Super Admin
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  const wsName = context.activeWorkspace.name;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const cleanSubject = subject?.trim() || "নতুন বার্তা";
  const adminTitle = `📩 ${wsName}: ${cleanSubject}`;
  const adminBody = `${body}\n— ${session.email}`;

  const [copy] = await db
    .insert(notifications)
    .values({
      workspaceId: wsId,
      userId: session.userId,
      type: "sent_message",
      title: `📤 আপনার বার্তা: ${cleanSubject}`,
      body,
      linkUrl: "/messages",
      isRead: true,
    })
    .returning();

  const pushRes = await notifySuperAdmins({
    type: "merchant_message",
    title: adminTitle,
    body: adminBody,
    linkUrl: `/admin?tab=notices&replyWorkspace=${wsId}`,
    urgent: true,
  });

  return NextResponse.json(
    {
      ok: true,
      message: copy,
      adminNotified: pushRes.notifiedWorkspaces > 0,
      pushSent: pushRes.pushSent,
    },
    { status: 201 }
  );
}

/**
 * DELETE /api/messages
 * Deletes a message row strictly inside the authenticated workspace.
 */
export async function DELETE(req: NextRequest) {
  const session = await getSession(req);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = DeleteMessageSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid message ID" }, { status: 400 });
  }

  await db
    .delete(notifications)
    .where(
      and(
        eq(notifications.id, parsed.data.id),
        eq(notifications.workspaceId, wsId),
        inArray(notifications.type, [...MESSAGE_TYPES])
      )
    );

  return NextResponse.json({ ok: true });
}
