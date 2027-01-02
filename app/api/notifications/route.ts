import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, inArray } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";
import { db } from "@/db";
import { notifications } from "@/db/schema.v4";
import { pushSubscriptions } from "@/db/schema.agent";
import { withTenantContext } from "@/lib/db/rls-context";
import { getVapidConfig } from "@/lib/notifications/web-push";

const PatchNotificationSchema = z.object({
  id: z.string().uuid().optional(),
  isRead: z.boolean().optional(),
  markAll: z.boolean().optional(),
});

const DeleteNotificationSchema = z.object({
  id: z.string().uuid().optional(),
  ids: z.array(z.string().uuid()).max(100).optional(),
  deleteRead: z.boolean().optional(),
  deleteAll: z.boolean().optional(),
});

/**
 * GET /api/notifications
 * Returns strictly tenant-scoped notifications for the active workspace,
 * plus unread count and push subscription status so UI can stay accurate.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const url = new URL(req.url);
  const unreadOnly = url.searchParams.get("unreadOnly") === "1";
  const limitParam = Number(url.searchParams.get("limit") || "80");
  const limit = Number.isFinite(limitParam) ? Math.min(Math.max(limitParam, 1), 150) : 80;

  const condition = unreadOnly
    ? and(eq(notifications.workspaceId, wsId), eq(notifications.isRead, false))
    : eq(notifications.workspaceId, wsId);

  const [rows, subs] = await Promise.all([
    db
      .select()
      .from(notifications)
      .where(condition)
      .orderBy(desc(notifications.createdAt))
      .limit(limit),
    withTenantContext(wsId, async (tx) => {
      return tx
        .select({ id: pushSubscriptions.id })
        .from(pushSubscriptions)
        .where(eq(pushSubscriptions.workspaceId, wsId));
    }).catch(() => []),
  ]);

  const unreadCount = rows.filter((r) => !r.isRead).length;
  const vapid = getVapidConfig();

  return NextResponse.json({
    ok: true,
    notifications: rows,
    unreadCount,
    workspaceId: wsId,
    workspaceName: context.activeWorkspace.name,
    isSuperAdmin: isSuperAdminEmail(session.email),
    pushConfigured: vapid.configured,
    pushSubscriptionCount: subs.length,
  });
}

/**
 * PATCH /api/notifications
 * Mark one notification read/unread, or mark all read in this workspace.
 */
export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = PatchNotificationSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid notification payload" }, { status: 400 });
  }

  if (parsed.data.markAll) {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.workspaceId, wsId));
    return NextResponse.json({ ok: true });
  }

  if (!parsed.data.id) {
    return NextResponse.json({ error: "Invalid notification ID" }, { status: 400 });
  }

  const nextRead = typeof parsed.data.isRead === "boolean" ? parsed.data.isRead : true;
  await db
    .update(notifications)
    .set({ isRead: nextRead })
    .where(and(eq(notifications.id, parsed.data.id), eq(notifications.workspaceId, wsId)));
  return NextResponse.json({ ok: true, isRead: nextRead });
}

/**
 * DELETE /api/notifications
 * Delete one notification, a batch of IDs, all read notifications, or all notifications
 * strictly scoped to the authenticated session workspace.
 */
export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = DeleteNotificationSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid delete request" }, { status: 400 });
  }

  const { id, ids, deleteRead, deleteAll } = parsed.data;

  if (deleteAll) {
    await db.delete(notifications).where(eq(notifications.workspaceId, wsId));
    return NextResponse.json({ ok: true, deleted: "all" });
  }

  if (deleteRead) {
    await db
      .delete(notifications)
      .where(and(eq(notifications.workspaceId, wsId), eq(notifications.isRead, true)));
    return NextResponse.json({ ok: true, deleted: "read" });
  }

  if (ids && ids.length > 0) {
    await db
      .delete(notifications)
      .where(and(eq(notifications.workspaceId, wsId), inArray(notifications.id, ids)));
    return NextResponse.json({ ok: true, deleted: ids.length });
  }

  if (!id) {
    return NextResponse.json({ error: "Notification ID required" }, { status: 400 });
  }

  await db
    .delete(notifications)
    .where(and(eq(notifications.id, id), eq(notifications.workspaceId, wsId)));
  return NextResponse.json({ ok: true, deleted: 1 });
}
