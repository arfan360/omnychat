import { desc, eq } from "drizzle-orm";
import { agentTasks, desktopDevices } from "@/db/schema.agent";
import { withTenantContext } from "@/lib/db/rls-context";
import { publishWorkspaceEvent } from "@/lib/realtime/supabase-realtime";
import { planDelegations } from "@/lib/ai/hierarchical-agent";
import type { PcQuickAction } from "@/lib/voice/assistant-speech";

export interface QueuedDesktopTaskResult {
  task: typeof agentTasks.$inferSelect;
  deviceOnline: boolean;
  killSwitchActive: boolean;
  deviceName: string | null;
}

/**
 * Directly inserts a real desktop task into `agent_tasks` (scoped to `workspaceId`)
 * and broadcasts `task.created` over Supabase Realtime + SSE so `companion.mjs`
 * picks it up immediately and opens the browser/app on the user's PC!
 */
export async function queueDesktopQuickAction(params: {
  workspaceId: string;
  userId: string;
  action: PcQuickAction;
  audioMode: "local" | "call";
  locale: "bn" | "en";
}): Promise<QueuedDesktopTaskResult> {
  const { workspaceId, userId, action, audioMode, locale } = params;
  const plan = planDelegations(action.command, locale, action.taskType);
  const initialStatus = plan.requiresApproval ? "pending_approval" : "queued";

  const [created, devices] = await withTenantContext(workspaceId, async (tx) => {
    const [taskRow] = await tx
      .insert(agentTasks)
      .values({
        workspaceId,
        createdByUserId: userId,
        command: action.command,
        taskType: action.taskType,
        targetDevice: "desktop",
        status: initialStatus,
        requiresApproval: plan.requiresApproval,
        audioMode,
      })
      .returning();

    const deviceRows = await tx
      .select({
        deviceName: desktopDevices.deviceName,
        status: desktopDevices.status,
        killSwitchActive: desktopDevices.killSwitchActive,
        lastSeenAt: desktopDevices.lastSeenAt,
      })
      .from(desktopDevices)
      .where(eq(desktopDevices.workspaceId, workspaceId))
      .orderBy(desc(desktopDevices.lastSeenAt))
      .limit(1);

    return [taskRow, deviceRows] as const;
  });

  await publishWorkspaceEvent(workspaceId, "task.created", {
    task: { ...created, approvalAttempts: [] },
  });

  const latestDevice = devices[0] ?? null;
  const recentlySeen =
    latestDevice?.lastSeenAt && Date.now() - new Date(latestDevice.lastSeenAt).getTime() < 90_000;
  const deviceOnline = Boolean(latestDevice && latestDevice.status === "online" && recentlySeen);

  return {
    task: created,
    deviceOnline,
    killSwitchActive: Boolean(latestDevice?.killSwitchActive),
    deviceName: latestDevice?.deviceName ?? null,
  };
}
