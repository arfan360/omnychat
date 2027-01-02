import * as webpush from "web-push";
import { eq } from "drizzle-orm";
import { pushSubscriptions } from "@/db/schema.agent";
import { withTenantContext } from "@/lib/db/rls-context";

/**
 * Real VAPID Web Push Dispatcher (RFC 8291 / 8292 via `web-push`).
 *
 * Works when browser/PWA is completely closed on Android Chrome & Desktop.
 * Requires `VAPID_PUBLIC_KEY` and `VAPID_PRIVATE_KEY` in `.env` (generate once with:
 *   npx web-push generate-vapid-keys
 * ). Honestly reports `configured: false` when keys are absent — never fakes delivery.
 */

export interface PushPayload {
  title: string;
  body: string;
  url?: string;
  tag?: string;
  taskId?: string;
  notificationId?: string;
  type?: string;
  urgent?: boolean;
  actions?: Array<{ action: string; title: string }>;
}

export interface PushDispatchResult {
  configured: boolean;
  subscriptions: number;
  sent: number;
  failed: number;
  removedExpired: number;
}

export function getVapidConfig(): {
  configured: boolean;
  publicKey: string | null;
  privateKey: string | null;
  subject: string;
} {
  const publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || null;
  const privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || null;
  const subject = process.env.VAPID_SUBJECT?.trim() || "mailto:admin@omnichat.local";
  return {
    configured: Boolean(publicKey && privateKey),
    publicKey,
    privateKey,
    subject,
  };
}

export async function sendWorkspaceWebPush(
  workspaceId: string,
  payload: PushPayload
): Promise<PushDispatchResult> {
  const vapid = getVapidConfig();

  const subs = await withTenantContext(workspaceId, async (tx) => {
    return tx
      .select({
        id: pushSubscriptions.id,
        endpoint: pushSubscriptions.endpoint,
        p256dh: pushSubscriptions.p256dh,
        auth: pushSubscriptions.auth,
      })
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.workspaceId, workspaceId));
  });

  if (!vapid.configured || !vapid.publicKey || !vapid.privateKey) {
    return {
      configured: false,
      subscriptions: subs.length,
      sent: 0,
      failed: 0,
      removedExpired: 0,
    };
  }

  if (subs.length === 0) {
    return {
      configured: true,
      subscriptions: 0,
      sent: 0,
      failed: 0,
      removedExpired: 0,
    };
  }

  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  const safeUrl =
    payload.url && payload.url.startsWith("/") && !payload.url.startsWith("//")
      ? payload.url
      : "/dashboard";
  const bodyJson = JSON.stringify({
    title: payload.title,
    body: payload.body,
    url: safeUrl,
    tag: payload.tag || (payload.taskId ? `approval-${payload.taskId}` : "omnichat-general"),
    taskId: payload.taskId ?? null,
    notificationId: payload.notificationId ?? null,
    type: payload.type ?? "general",
    urgent: Boolean(payload.urgent || payload.type === "incoming_approval_call"),
    actions: Array.isArray(payload.actions) ? payload.actions.slice(0, 2) : undefined,
  });

  let sent = 0;
  let failed = 0;
  const expiredIds: string[] = [];

  await Promise.all(
    subs.map(async (sub) => {
      try {
        await webpush.sendNotification(
          {
            endpoint: sub.endpoint,
            keys: { p256dh: sub.p256dh, auth: sub.auth },
          },
          bodyJson,
          { TTL: 300, urgency: "high" }
        );
        sent += 1;
      } catch (err) {
        const statusCode = (err as { statusCode?: number })?.statusCode;
        if (statusCode === 404 || statusCode === 410) {
          expiredIds.push(sub.id);
        } else {
          failed += 1;
        }
      }
    })
  );

  if (expiredIds.length > 0) {
    await withTenantContext(workspaceId, async (tx) => {
      for (const id of expiredIds) {
        await tx.delete(pushSubscriptions).where(eq(pushSubscriptions.id, id));
      }
    }).catch(() => {});
  }

  return {
    configured: true,
    subscriptions: subs.length,
    sent,
    failed,
    removedExpired: expiredIds.length,
  };
}
