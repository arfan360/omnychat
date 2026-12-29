import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray, isNotNull, lte } from "drizzle-orm";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { conversations, messages } from "@/db/schema.channels";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { sendOutboundConversationMessage } from "@/lib/messaging/outbound";
import { expireTimedOutApprovals } from "@/lib/notifications/approval-fallback-engine";
import { agentTasks } from "@/db/schema.agent";
import { withSystemContext } from "@/lib/db/rls-context";

export const runtime = "nodejs";
export const maxDuration = 60;

/**
 * Multi-tenant background maintenance cron endpoint.
 * Protected by `Authorization: Bearer <CRON_SECRET>`.
 *
 * Tasks:
 * 1. Wake up conversations whose `snoozeUntil <= now`.
 * 2. Dispatch due scheduled follow-ups (`pending_ai_actions` with `toolName = 'scheduled_followup'`).
 * 3. Trigger courier sync across active workspaces via internal route logic.
 * 4. Auto-expire timed-out `pending_approval` desktop tasks strictly to `expired_no_action`
 *    (NEVER `approved`).
 */
async function runMaintenance(req: NextRequest) {
  const authHeader = req.headers.get("authorization") || "";
  const cronSecret = process.env.CRON_SECRET;

  if (!cronSecret || authHeader !== `Bearer ${cronSecret}`) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const now = new Date();
  let snoozesWoken = 0;
  let followupsSent = 0;
  let followupsFailed = 0;
  let courierWorkspacesSynced = 0;
  let approvalsExpired = 0;

  try {
    // 1. Wake up expired snoozed conversations
    const woken = await withSystemContext((tx) =>
      tx
        .update(conversations)
        .set({ snoozeUntil: null })
        .where(and(isNotNull(conversations.snoozeUntil), lte(conversations.snoozeUntil, now)))
        .returning({ id: conversations.id })
    );
    snoozesWoken = woken.length;

    // 2. Dispatch due scheduled follow-ups (limit 30 per tick)
    const dueActions = await withSystemContext((tx) =>
      tx
        .select()
        .from(pendingAiActions)
        .where(
          and(
            eq(pendingAiActions.toolName, "scheduled_followup"),
            eq(pendingAiActions.status, "pending"),
            lte(pendingAiActions.createdAt, now)
          )
        )
        .limit(30)
    );

    for (const act of dueActions) {
      const payload = (act.payload || {}) as {
        sendAt?: string;
        scheduledFor?: string;
        messageText?: string;
        conversationId?: string;
      };
      const dueRaw = payload.sendAt || payload.scheduledFor;
      const dueMs = dueRaw ? new Date(dueRaw).getTime() : NaN;
      if (!Number.isFinite(dueMs) || dueMs > now.getTime()) continue;
      const convId = payload.conversationId || act.conversationId;
      const msgText = (payload.messageText || "").trim();
      if (!convId || !msgText) continue;

      // Atomically claim before sending to prevent duplicate dispatches across concurrent cron runs
      const claimed = await withSystemContext((tx) =>
        tx
          .update(pendingAiActions)
          .set({ status: "approved", decidedAt: new Date() })
          .where(and(eq(pendingAiActions.id, act.id), eq(pendingAiActions.status, "pending")))
          .returning({ id: pendingAiActions.id })
      );
      if (claimed.length === 0) continue;

      const sent = await sendOutboundConversationMessage(act.workspaceId, convId, msgText).catch(() => ({
        ok: false as const,
      }));

      await db.insert(messages).values({
        workspaceId: act.workspaceId,
        conversationId: convId,
        senderType: "ai",
        content: msgText,
        deliveryStatus: sent.ok ? "delivered" : "failed",
      }).catch(() => {});

      if (!sent.ok) {
        await withSystemContext((tx) =>
          tx
            .update(pendingAiActions)
            .set({ status: "rejected", decidedAt: new Date() })
            .where(eq(pendingAiActions.id, act.id))
        );
      }

      if (sent.ok) followupsSent++;
      else followupsFailed++;
    }

    // 3. Trigger courier sync for up to 10 active workspaces
    const activeWs = await withSystemContext((tx) =>
      tx
        .select({ id: workspaces.id })
        .from(workspaces)
        .where(inArray(workspaces.status, ["active", "trial"]))
        .limit(10)
    );

    const origin = (process.env.NEXT_PUBLIC_APP_URL || "").replace(/\/$/, "");
    if (origin) {
      for (const ws of activeWs) {
        await fetch(`${origin}/api/orders/sync-courier-updates?workspaceId=${encodeURIComponent(ws.id)}`, {
          method: "POST",
          headers: { Authorization: `Bearer ${cronSecret}` },
          signal: AbortSignal.timeout(10_000),
        })
          .then((r) => {
            if (r.ok) courierWorkspacesSynced++;
          })
          .catch(() => {});
      }
    }

    // 4. Auto-expire unanswered `pending_approval` agent tasks -> `expired_no_action`
    //    (NEVER auto-approves!)
    const wsWithPending = await withSystemContext((tx) =>
      tx
        .selectDistinct({ workspaceId: agentTasks.workspaceId })
        .from(agentTasks)
        .where(eq(agentTasks.status, "pending_approval"))
        .limit(50)
    );
    for (const row of wsWithPending) {
      const res = await expireTimedOutApprovals(row.workspaceId).catch(() => ({
        expiredCount: 0,
        expiredIds: [] as string[],
      }));
      approvalsExpired += res.expiredCount;
    }
  } catch (err) {
    return NextResponse.json(
      { ok: false, error: err instanceof Error ? err.message : String(err) },
      { status: 500 }
    );
  }

  return NextResponse.json({
    ok: true,
    ranAt: now.toISOString(),
    snoozesWoken,
    followupsSent,
    followupsFailed,
    courierWorkspacesSynced,
    approvalsExpired,
    neverAutoApprove: true,
  });
}

export async function GET(req: NextRequest) {
  return runMaintenance(req);
}

export async function POST(req: NextRequest) {
  return runMaintenance(req);
}
