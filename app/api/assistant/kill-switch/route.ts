import { NextRequest, NextResponse } from "next/server";
import { and, eq, inArray } from "drizzle-orm";
import { resolveAgentCaller } from "@/lib/auth/agent-auth";
import { agentTasks, desktopDevices } from "@/db/schema.agent";
import { withTenantContext } from "@/lib/db/rls-context";
import { publishWorkspaceEvent } from "@/lib/realtime/supabase-realtime";

/**
 * POST /api/assistant/kill-switch
 * Emergency stop triggered by mobile red STOP button OR PC hotkey `Ctrl+Alt+X`.
 * Immediately cancels all active/queued/pending tasks for the workspace and
 * broadcasts `kill_switch` over Supabase Realtime + SSE.
 */
export async function POST(request: NextRequest) {
  const caller = await resolveAgentCaller(request, ["owner", "admin", "agent"]);
  if (!caller) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { reason?: string; reset?: boolean };
  const isReset = body.reset === true;

  const outcome = await withTenantContext(caller.workspaceId, async (tx) => {
    if (isReset) {
      await tx
        .update(desktopDevices)
        .set({ killSwitchActive: false, status: "online", lastSeenAt: new Date() })
        .where(eq(desktopDevices.workspaceId, caller.workspaceId));
      return { cancelledCount: 0, killSwitchActive: false };
    }

    const cancelled = await tx
      .update(agentTasks)
      .set({
        status: "cancelled",
        errorMessage: body.reason?.slice(0, 200) || `Stopped by kill switch (${caller.source})`,
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(agentTasks.workspaceId, caller.workspaceId),
          inArray(agentTasks.status, ["queued", "pending_approval", "approved", "running"])
        )
      )
      .returning({ id: agentTasks.id });

    await tx
      .update(desktopDevices)
      .set({ killSwitchActive: true, status: "offline", lastSeenAt: new Date() })
      .where(eq(desktopDevices.workspaceId, caller.workspaceId));

    return { cancelledCount: cancelled.length, killSwitchActive: true };
  });

  await publishWorkspaceEvent(caller.workspaceId, "kill_switch", {
    ...outcome,
    source: caller.source,
    reason: body.reason || "manual_stop",
  });

  return NextResponse.json({ ok: true, ...outcome });
}
