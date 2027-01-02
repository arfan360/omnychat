import { and, eq, inArray } from "drizzle-orm";
import { db } from "@/db";
import { users } from "@/db/schema.auth";
import { workspaceMembers } from "@/db/schema.core";
import { notifications } from "@/db/schema.v4";
import { withSystemContext, withTenantContext } from "@/lib/db/rls-context";
import { sendWorkspaceWebPush } from "./web-push";

export interface NotifyWorkspaceInput {
  workspaceId: string;
  userId?: string | null;
  type: string;
  title: string;
  body?: string | null;
  linkUrl?: string | null;
  tag?: string;
  urgent?: boolean;
  skipPush?: boolean;
  actions?: Array<{ action: string; title: string }>;
}

/**
 * Inserts an in-app notification row AND fires real VAPID Web Push immediately.
 * Never throws into caller flows so core business actions (orders, payments,
 * tickets, replies) always succeed even if push delivery encounters an issue.
 */
export async function notifyWorkspace(input: NotifyWorkspaceInput): Promise<{
  notificationId: string | null;
  pushSent: number;
}> {
  const safeUrl =
    input.linkUrl && input.linkUrl.startsWith("/") && !input.linkUrl.startsWith("//")
      ? input.linkUrl
      : "/dashboard";

  let notificationId: string | null = null;
  try {
    const inserted = await withTenantContext(input.workspaceId, async (tx) => {
      const [row] = await tx
        .insert(notifications)
        .values({
          workspaceId: input.workspaceId,
          userId: input.userId ?? null,
          type: input.type,
          title: input.title.slice(0, 200),
          body: input.body ? input.body.slice(0, 1500) : null,
          linkUrl: safeUrl,
        })
        .returning({ id: notifications.id });
      return row ?? null;
    });
    notificationId = inserted?.id ?? null;
  } catch (err) {
    console.warn("[notifyWorkspace] DB insert failed:", err instanceof Error ? err.message : err);
  }

  let pushSent = 0;
  if (!input.skipPush) {
    try {
      const res = await sendWorkspaceWebPush(input.workspaceId, {
        title: input.title.slice(0, 120),
        body: (input.body || input.title).slice(0, 240),
        url: safeUrl,
        tag: input.tag || `omnichat-${input.type}-${notificationId ?? Date.now()}`,
        notificationId: notificationId ?? undefined,
        type: input.type,
        urgent: input.urgent,
        actions: input.actions,
      });
      pushSent = res.sent;
    } catch (err) {
      console.warn("[notifyWorkspace] Web Push failed:", err instanceof Error ? err.message : err);
    }
  }

  return { notificationId, pushSent };
}

/**
 * Resolves all workspace IDs owned/administered by configured SUPER_ADMIN_EMAIL(s).
 */
export async function getSuperAdminWorkspaceIds(): Promise<string[]> {
  const rawEmails = process.env.SUPER_ADMIN_EMAIL || "";
  const emails = rawEmails
    .toLowerCase()
    .split(",")
    .map((e) => e.trim())
    .filter(Boolean);

  if (emails.length === 0) return [];

  try {
    return await withSystemContext(async (tx) => {
      const rows = await tx
        .select({ workspaceId: workspaceMembers.workspaceId })
        .from(workspaceMembers)
        .innerJoin(users, eq(workspaceMembers.userId, users.id))
        .where(
          and(
            inArray(users.email, emails),
            inArray(workspaceMembers.role, ["owner", "admin"])
          )
        );
      return Array.from(new Set(rows.map((r) => r.workspaceId)));
    });
  } catch (err) {
    console.warn("[getSuperAdminWorkspaceIds] lookup failed:", err instanceof Error ? err.message : err);
    return [];
  }
}

/**
 * Notifies every Super Admin workspace (e.g., new store signup, payment submitted,
 * permission request, feature request, or merchant direct message).
 * Stores notification in the Super Admin's workspace and sends real Web Push.
 */
export async function notifySuperAdmins(
  input: Omit<NotifyWorkspaceInput, "workspaceId" | "userId">
): Promise<{ notifiedWorkspaces: number; pushSent: number }> {
  const wsIds = await getSuperAdminWorkspaceIds();
  if (wsIds.length === 0) return { notifiedWorkspaces: 0, pushSent: 0 };

  let totalPush = 0;
  await Promise.all(
    wsIds.map(async (wsId) => {
      const res = await notifyWorkspace({
        ...input,
        workspaceId: wsId,
        linkUrl: input.linkUrl || "/admin",
      });
      totalPush += res.pushSent;
    })
  );

  return { notifiedWorkspaces: wsIds.length, pushSent: totalPush };
}

/**
 * Safe fire-and-forget wrapper so routes don't block on push network calls if desired.
 */
export function fireAndForget(promise: Promise<unknown>): void {
  void promise.catch((err) => {
    console.warn("[notify] async error:", err instanceof Error ? err.message : err);
  });
}

/**
 * Fallback helper when updating a notification row from a system-admin context.
 */
export async function insertNotificationDirect(input: {
  workspaceId: string;
  type: string;
  title: string;
  body?: string | null;
  linkUrl?: string | null;
}) {
  const [row] = await db
    .insert(notifications)
    .values({
      workspaceId: input.workspaceId,
      type: input.type,
      title: input.title.slice(0, 200),
      body: input.body ? input.body.slice(0, 1500) : null,
      linkUrl: input.linkUrl || "/dashboard",
    })
    .returning({ id: notifications.id });
  return row ?? null;
}
