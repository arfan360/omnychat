import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { pushSubscriptions } from "@/db/schema.agent";
import { withTenantContext } from "@/lib/db/rls-context";

const SubscribeSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({
    p256dh: z.string().min(10).max(512),
    auth: z.string().min(6).max(256),
  }),
  deviceLabel: z.string().max(80).optional(),
});

const UnsubscribeSchema = z.object({
  endpoint: z.string().url().max(2000),
});

/**
 * POST /api/push/subscribe
 * Stores or updates a real Web Push subscription strictly scoped to the session workspace.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "NO_WORKSPACE" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await request.json().catch(() => ({}));
  const parsed = SubscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_SUBSCRIPTION" }, { status: 400 });
  }

  await withTenantContext(workspaceId, async (tx) => {
    await tx
      .insert(pushSubscriptions)
      .values({
        workspaceId,
        userId: session.userId,
        endpoint: parsed.data.endpoint,
        p256dh: parsed.data.keys.p256dh,
        auth: parsed.data.keys.auth,
        deviceLabel: parsed.data.deviceLabel?.trim() || null,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: pushSubscriptions.endpoint,
        set: {
          workspaceId,
          userId: session.userId,
          p256dh: parsed.data.keys.p256dh,
          auth: parsed.data.keys.auth,
          deviceLabel: parsed.data.deviceLabel?.trim() || null,
          lastSeenAt: new Date(),
        },
      });
  });

  return NextResponse.json({ ok: true });
}

export async function DELETE(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "NO_WORKSPACE" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  const body = await request.json().catch(() => ({}));
  const parsed = UnsubscribeSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  }

  await withTenantContext(workspaceId, async (tx) => {
    await tx
      .delete(pushSubscriptions)
      .where(
        and(
          eq(pushSubscriptions.workspaceId, workspaceId),
          eq(pushSubscriptions.endpoint, parsed.data.endpoint)
        )
      );
  });

  return NextResponse.json({ ok: true });
}
