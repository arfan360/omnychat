import { and, eq, gt, lt } from "drizzle-orm";
import { agentTasks, taskApprovalAttempts } from "@/db/schema.agent";
import { aiAgents } from "@/db/schema.ai";
import { aiCallingDevices, aiCallSchedules, aiPhoneNumbers } from "@/db/schema.voice";
import { notifications } from "@/db/schema.v4";
import { withTenantContext } from "@/lib/db/rls-context";
import { publishWorkspaceEvent } from "@/lib/realtime/supabase-realtime";
import { sendWorkspaceWebPush } from "@/lib/notifications/web-push";
import { decryptSecret } from "@/lib/security/encryption";
import { createTwilioProvider } from "@/lib/telephony/providers/twilio";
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

  // Resolve workspace owner's approval callback phone (from active agent's humanTransferNumber or env)
  const [agentRow, twilioPhoneRow] = await withTenantContext(workspaceId, async (tx) => {
    const [ag] = await tx
      .select({ id: aiAgents.id, humanTransferNumber: aiAgents.humanTransferNumber })
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.isActive, true)))
      .limit(1);
    const [tw] = await tx
      .select({
        phoneNumber: aiPhoneNumbers.phoneNumber,
        encryptedCredentials: aiPhoneNumbers.encryptedCredentials,
        credentialsIv: aiPhoneNumbers.credentialsIv,
        credentialsTag: aiPhoneNumbers.credentialsTag,
      })
      .from(aiPhoneNumbers)
      .where(
        and(
          eq(aiPhoneNumbers.workspaceId, workspaceId),
          eq(aiPhoneNumbers.provider, "twilio"),
          eq(aiPhoneNumbers.outboundEnabled, true)
        )
      )
      .limit(1);
    return [ag ?? null, tw ?? null] as const;
  }).catch(() => [null, null] as const);

  const targetPhone =
    (agentRow?.humanTransferNumber || "").trim() ||
    (process.env.APPROVAL_FALLBACK_PHONE || "").trim() ||
    "";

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

  let simCallQueued = false;
  if (onlineSimGateways.length > 0 && targetPhone) {
    try {
      const [simSchedule] = await withTenantContext(workspaceId, async (tx) => {
        return tx
          .insert(aiCallSchedules)
          .values({
            workspaceId,
            agentId: agentRow?.id ?? null,
            phoneNumber: targetPhone,
            customerName: "Owner",
            callingMode: "android",
            assignedDeviceId: onlineSimGateways[0].id,
            fallbackPolicy: "none",
            scheduledAt: new Date(),
            customInstructions: `Urgent approval call for task ${taskId}: "${shortCmd}". Politely ask the owner to open the Omnichat app and approve or deny this task. Never auto-approve.`,
            callSettings: {
              maxDurationSeconds: 90,
              bargeIn: true,
              languageMode: "bn",
              approvalTaskId: taskId,
            },
            status: "scheduled",
          })
          .returning({ id: aiCallSchedules.id });
      });

      if (simSchedule) {
        simCallQueued = true;
        await publishWorkspaceEvent(workspaceId, "task.updated", {
          type: "sim_call_queued",
          taskId,
          scheduleId: simSchedule.id,
          deviceId: onlineSimGateways[0].id,
        });
        attempts.push({
          stepOrder: 2,
          channel: "local_sim",
          status: "delivered",
          detail: `Android SIM call job #${simSchedule.id.slice(0, 8)} queued on ${onlineSimGateways[0].deviceName}${onlineSimGateways[0].simInfo ? ` (${onlineSimGateways[0].simInfo})` : ""} -> ${targetPhone}.`,
        });
      }
    } catch (simErr) {
      attempts.push({
        stepOrder: 2,
        channel: "local_sim",
        status: "failed",
        detail: `Failed to queue Android SIM call job: ${simErr instanceof Error ? simErr.message.slice(0, 140) : "DB error"}`,
      });
    }
  } else if (onlineSimGateways.length > 0 && !targetPhone) {
    attempts.push({
      stepOrder: 2,
      channel: "local_sim",
      status: "unavailable",
      detail: `Android gateway ${onlineSimGateways[0].deviceName} is online, but no callback phone number is set (add Human Transfer Number in /agents or APPROVAL_FALLBACK_PHONE).`,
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
  const twilioFlagOn = process.env.TWILIO_APPROVAL_BACKUP_ENABLED?.toLowerCase() === "true";

  let twilioCreds: { accountSid: string; authToken: string; fromNumber: string } | null = null;
  if (
    twilioPhoneRow?.encryptedCredentials &&
    twilioPhoneRow.credentialsIv &&
    twilioPhoneRow.credentialsTag
  ) {
    try {
      const dec = JSON.parse(
        decryptSecret({
          ciphertext: twilioPhoneRow.encryptedCredentials,
          iv: twilioPhoneRow.credentialsIv,
          tag: twilioPhoneRow.credentialsTag,
        })
      ) as { accountSid?: string; authToken?: string };
      if (dec.accountSid && dec.authToken && twilioPhoneRow.phoneNumber) {
        twilioCreds = {
          accountSid: dec.accountSid,
          authToken: dec.authToken,
          fromNumber: twilioPhoneRow.phoneNumber,
        };
      }
    } catch {
      // Fall through to env check
    }
  }
  if (
    !twilioCreds &&
    process.env.TWILIO_ACCOUNT_SID &&
    process.env.TWILIO_AUTH_TOKEN &&
    process.env.TWILIO_FROM_NUMBER
  ) {
    twilioCreds = {
      accountSid: process.env.TWILIO_ACCOUNT_SID,
      authToken: process.env.TWILIO_AUTH_TOKEN,
      fromNumber: process.env.TWILIO_FROM_NUMBER,
    };
  }

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/+$/, "");

  if (!twilioFlagOn) {
    attempts.push({
      stepOrder: 3,
      channel: "twilio_backup",
      status: "skipped",
      detail: "Twilio backup is OFF by default (set TWILIO_APPROVAL_BACKUP_ENABLED=true with BYOK credentials to enable).",
    });
  } else if (push1.sent > 0 || simCallQueued) {
    attempts.push({
      stepOrder: 3,
      channel: "twilio_backup",
      status: "skipped",
      detail: "Skipped paid Twilio call because an earlier free channel (WebRTC Push or Android SIM) succeeded.",
    });
  } else if (!twilioCreds || !targetPhone || !appUrl) {
    attempts.push({
      stepOrder: 3,
      channel: "twilio_backup",
      status: "unavailable",
      detail: "Twilio backup enabled, but missing credentials, callback phone number, or NEXT_PUBLIC_APP_URL.",
    });
  } else {
    const twilioProvider = createTwilioProvider();
    const webhookUrl = `${appUrl}/api/voice/webhooks/twilio/approval?taskId=${encodeURIComponent(taskId)}`;
    const callRes = await twilioProvider
      .initiateOutgoingCall({
        fromNumber: twilioCreds.fromNumber,
        toNumber: targetPhone,
        webhookUrl,
        credentials: {
          accountSid: twilioCreds.accountSid,
          authToken: twilioCreds.authToken,
        },
      })
      .catch((err) => ({ ok: false as const, error: err instanceof Error ? err.message : String(err) }));

    if (callRes.ok) {
      attempts.push({
        stepOrder: 3,
        channel: "twilio_backup",
        status: "delivered",
        detail: `Twilio outbound approval call placed (SID: ${callRes.providerCallId}) -> ${targetPhone}.`,
      });
    } else {
      attempts.push({
        stepOrder: 3,
        channel: "twilio_backup",
        status: "failed",
        detail: `Twilio outbound call failed: ${callRes.error.slice(0, 160)}`,
      });
    }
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
