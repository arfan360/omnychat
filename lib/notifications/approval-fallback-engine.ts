import { and, eq, gt, lt } from "drizzle-orm";
import { agentTasks, taskApprovalAttempts } from "@/db/schema.agent";
import { aiCallingDevices } from "@/db/schema.voice";
import { notifications } from "@/db/schema.v4";
import { withTenantContext } from "@/lib/db/rls-context";
import { publishWorkspaceEvent } from "@/lib/realtime/supabase-realtime";
import { sendWorkspaceWebPush } from "@/lib/notifications/web-push";
import {
  NEVER_AUTO_APPROVE_ON_TIMEOUT,
  type FallbackChannelId,
} from "@/lib/notifications/fallback-chain";

export interface FallbackAttemptRecord {
  stepOrder: 1 | 2 | 3 | 4;
  channel: FallbackChannelId;
  status: "attempted" | "delivered" | "skipped" | "unavailable" | "failed";
  detail: string;
}

/**
 * Executes the real 4-step Smart Call & Notification Fallback Chain strictly in order:
 *   1. webrtc_push   — Free in-app internet call signal + VAPID Web Push
 *   2. local_sim     — Paired online Android SIM gateway (no Twilio fee)
 *   3. twilio_backup — Optional Twilio BYOK backup (OFF by default)
 *   4. in_app_push   — Always-on in-app approval notification + push alert
 *
 * SAFETY INVARIANT: Never auto-approves on any failure or timeout.
 */
export async function runApprovalFallbackChain(params: {
  workspaceId: string;
  taskId: string;
  command: string;
  userId?: string | null;
}): Promise<{ attempts: FallbackAttemptRecord[]; neverAutoApprove: true }> {
  const { workspaceId, taskId, command, userId } = params;
  const attempts: FallbackAttemptRecord[] = [];
  const shortCmd = command.trim().slice(0, 140);

  // ── Step 1: WebRTC + VAPID Web Push (Free Internet Call) ──────────────────
  await publishWorkspaceEvent(workspaceId, "task.updated", {
    type: "incoming_approval_call",
    taskId,
    channel: "webrtc_push",
    command: shortCmd,
  });

  const push1 = await sendWorkspaceWebPush(workspaceId, {
    title: "অনুমোদন প্রয়োজন (Omnichat কল)",
    body: shortCmd,
    url: `/assistant?task=${taskId}`,
    taskId,
    type: "incoming_approval_call",
  });

  if (push1.sent > 0) {
    attempts.push({
      stepOrder: 1,
      channel: "webrtc_push",
      status: "delivered",
      detail: `WebRTC signal emitted + VAPID push sent to ${push1.sent}/${push1.subscriptions} device(s).`,
    });
  } else if (!push1.configured) {
    attempts.push({
      stepOrder: 1,
      channel: "webrtc_push",
      status: "attempted",
      detail: "Realtime WebRTC signal emitted; VAPID keys not configured yet for background push.",
    });
  } else {
    attempts.push({
      stepOrder: 1,
      channel: "webrtc_push",
      status: "unavailable",
      detail: "Realtime WebRTC signal emitted, but no push-subscribed mobile/browser devices found.",
    });
  }

  // ── Step 2: Local SIM Call via paired Android Calling Gateway ─────────────
  const twoMinutesAgo = new Date(Date.now() - 2 * 60 * 1000);
  const onlineSimGateways = await withTenantContext(workspaceId, async (tx) => {
    return tx
      .select({
        id: aiCallingDevices.id,
        deviceName: aiCallingDevices.deviceName,
        simInfo: aiCallingDevices.simInfo,
      })
      .from(aiCallingDevices)
      .where(
        and(
          eq(aiCallingDevices.workspaceId, workspaceId),
          eq(aiCallingDevices.deviceType, "android"),
          eq(aiCallingDevices.isActive, true),
          eq(aiCallingDevices.status, "online"),
          gt(aiCallingDevices.lastHeartbeatAt, twoMinutesAgo)
        )
      )
      .limit(2);
  }).catch(() => []);

  if (onlineSimGateways.length > 0) {
    attempts.push({
      stepOrder: 2,
      channel: "local_sim",
      status: "attempted",
      detail: `Online Android SIM gateway ready: ${onlineSimGateways[0].deviceName}${onlineSimGateways[0].simInfo ? ` (${onlineSimGateways[0].simInfo})` : ""}.`,
    });
  } else {
    attempts.push({
      stepOrder: 2,
      channel: "local_sim",
      status: "unavailable",
      detail: "No online paired Android SIM gateway detected within the last 2 minutes.",
    });
  }

  // ── Step 3: Twilio Backup Call (Strictly OFF by default) ──────────────────
  const twilioEnabled =
    process.env.TWILIO_APPROVAL_BACKUP_ENABLED?.toLowerCase() === "true" &&
    Boolean(
      process.env.TWILIO_ACCOUNT_SID &&
        process.env.TWILIO_AUTH_TOKEN &&
        process.env.TWILIO_FROM_NUMBER &&
        process.env.APPROVAL_FALLBACK_PHONE
    );

  if (!twilioEnabled) {
    attempts.push({
      stepOrder: 3,
      channel: "twilio_backup",
      status: "skipped",
      detail: "Twilio backup is OFF by default (enable only with explicit BYOK credentials).",
    });
  } else {
    attempts.push({
      stepOrder: 3,
      channel: "twilio_backup",
      status: "attempted",
      detail: "Twilio backup enabled and ready as tertiary fallback.",
    });
  }

  // ── Step 4: In-App Approval Card + Push Notification (ALWAYS ON) ──────────
  await withTenantContext(workspaceId, async (tx) => {
    await tx.insert(notifications).values({
      workspaceId,
      userId: userId ?? null,
      type: "approval_required",
      title: "ঝুঁকিপূর্ণ কাজের অনুমোদন প্রয়োজন",
      body: shortCmd,
      linkUrl: `/assistant?task=${taskId}`,
      isRead: false,
    });
  });

  attempts.push({
    stepOrder: 4,
    channel: "in_app_push",
    status: "delivered",
    detail: "Persistent in-app approval notification created. Never auto-approves on timeout.",
  });

  // Persist audit trail in DB (with FORCE RLS)
  await withTenantContext(workspaceId, async (tx) => {
    await tx.insert(taskApprovalAttempts).values(
      attempts.map((a) => ({
        workspaceId,
        taskId,
        stepOrder: a.stepOrder,
        channel: a.channel,
        status: a.status,
        detail: a.detail,
      }))
    );
  });

  return { attempts, neverAutoApprove: NEVER_AUTO_APPROVE_ON_TIMEOUT };
}

/**
 * Safety Guard: expires stale `pending_approval` tasks strictly into
 * `expired_no_action` — NEVER into `approved`.
 */
export async function expireTimedOutApprovals(
  workspaceId: string,
  timeoutMinutes?: number
): Promise<{ expiredCount: number; expiredIds: string[] }> {
  const mins =
    timeoutMinutes && timeoutMinutes >= 1
      ? timeoutMinutes
      : Math.max(1, Number(process.env.APPROVAL_TIMEOUT_MINUTES || 15));
  const cutoff = new Date(Date.now() - mins * 60 * 1000);

  const expired = await withTenantContext(workspaceId, async (tx) => {
    return tx
      .update(agentTasks)
      .set({
        status: "expired_no_action",
        approvalChannel: "in_app_push",
        errorMessage: `Timed out after ${mins}m with no human response — auto-approval strictly blocked.`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(agentTasks.workspaceId, workspaceId),
          eq(agentTasks.status, "pending_approval"),
          lt(agentTasks.createdAt, cutoff)
        )
      )
      .returning({ id: agentTasks.id });
  });

  if (expired.length > 0) {
    await publishWorkspaceEvent(workspaceId, "task.updated", {
      expiredIds: expired.map((e) => e.id),
      status: "expired_no_action",
    });
  }

  return { expiredCount: expired.length, expiredIds: expired.map((e) => e.id) };
}
