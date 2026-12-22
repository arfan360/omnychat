import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { notifications } from "@/db/schema.v4";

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
    .where(eq(notifications.workspaceId, wsId))
    .orderBy(desc(notifications.createdAt))
    .limit(50);

  return NextResponse.json({ ok: true, notifications: rows });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const body = await req.json().catch(() => ({})) as { id?: string; markAll?: boolean };
  if (body.markAll) {
    await db
      .update(notifications)
      .set({ isRead: true })
      .where(eq(notifications.workspaceId, wsId));
    return NextResponse.json({ ok: true });
  }
  if (!body.id || !z.string().uuid().safeParse(body.id).success) {
    return NextResponse.json({ error: "Invalid notification ID" }, { status: 400 });
  }

  await db
    .update(notifications)
    .set({ isRead: true })
    .where(and(eq(notifications.id, body.id), eq(notifications.workspaceId, wsId)));
  return NextResponse.json({ ok: true });
}
