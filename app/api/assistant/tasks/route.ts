import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { asc, desc, eq, inArray } from "drizzle-orm";
import { resolveAgentCaller } from "@/lib/auth/agent-auth";
import { agentTasks, desktopDevices, taskApprovalAttempts } from "@/db/schema.agent";
import { withTenantContext } from "@/lib/db/rls-context";
import {
  isSupabaseRealtimeConfigured,
  publishWorkspaceEvent,
} from "@/lib/realtime/supabase-realtime";
import { planDelegations } from "@/lib/ai/hierarchical-agent";
import { runApprovalFallbackChain } from "@/lib/notifications/approval-fallback-engine";

const CreateTaskSchema = z.object({
  command: z.string().trim().min(1).max(2000),
  taskType: z
    .enum(["general", "open_url", "screenshot", "browser_task", "coding", "media", "web_search"])
    .optional(),
  targetDevice: z.enum(["desktop", "mobile", "cloud"]).default("desktop"),
  audioMode: z.enum(["local", "call"]).default("local"),
  locale: z.enum(["bn", "en"]).default("bn"),
});

/**
 * GET /api/assistant/tasks
 * Returns recent tasks (with their 4-step fallback attempt trail) + desktop devices.
 */
export async function GET(request: NextRequest) {
  const caller = await resolveAgentCaller(request, ["owner", "admin", "agent", "viewer"]);
  if (!caller) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const [tasks, devices, attempts] = await withTenantContext(caller.workspaceId, async (tx) => {
    const taskRows = await tx
      .select({
        id: agentTasks.id,
        command: agentTasks.command,
        taskType: agentTasks.taskType,
        targetDevice: agentTasks.targetDevice,
        status: agentTasks.status,
        requiresApproval: agentTasks.requiresApproval,
        audioMode: agentTasks.audioMode,
        approvalChannel: agentTasks.approvalChannel,
        resultSummary: agentTasks.resultSummary,
        screenshotDataUrl: agentTasks.screenshotDataUrl,
        errorMessage: agentTasks.errorMessage,
        createdAt: agentTasks.createdAt,
        updatedAt: agentTasks.updatedAt,
      })
      .from(agentTasks)
      .where(eq(agentTasks.workspaceId, caller.workspaceId))
      .orderBy(desc(agentTasks.createdAt))
      .limit(30);

    const deviceRows = await tx
      .select()
      .from(desktopDevices)
      .where(eq(desktopDevices.workspaceId, caller.workspaceId))
      .orderBy(desc(desktopDevices.lastSeenAt))
      .limit(10);

    const taskIds = taskRows.map((t) => t.id);
    const attemptRows =
      taskIds.length > 0
        ? await tx
            .select({
              id: taskApprovalAttempts.id,
              taskId: taskApprovalAttempts.taskId,
              stepOrder: taskApprovalAttempts.stepOrder,
              channel: taskApprovalAttempts.channel,
              status: taskApprovalAttempts.status,
              detail: taskApprovalAttempts.detail,
              createdAt: taskApprovalAttempts.createdAt,
            })
            .from(taskApprovalAttempts)
            .where(inArray(taskApprovalAttempts.taskId, taskIds))
            .orderBy(asc(taskApprovalAttempts.stepOrder))
        : [];

    return [taskRows, deviceRows, attemptRows] as const;
  });

  const attemptsByTask = new Map<string, typeof attempts>();
  for (const row of attempts) {
    const list = attemptsByTask.get(row.taskId) ?? [];
    list.push(row);
    attemptsByTask.set(row.taskId, list);
  }

  return NextResponse.json({
    ok: true,
    realtimeMode: isSupabaseRealtimeConfigured() ? "supabase+sse" : "sse",
    tasks: tasks.map((t) => ({
      ...t,
      approvalAttempts: attemptsByTask.get(t.id) ?? [],
    })),
    devices,
  });
}

/**
 * POST /api/assistant/tasks
 * Queues a task and, whenever `pending_approval`, automatically triggers the real
 * 4-step Call & Notification Fallback Chain (WebRTC+Push → Local SIM → Twilio → In-App+Push).
 */
export async function POST(request: NextRequest) {
  const caller = await resolveAgentCaller(request, ["owner", "admin", "agent"]);
  if (!caller) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const parsed = CreateTaskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  }

  const { command, targetDevice, audioMode, locale } = parsed.data;
  const plan = planDelegations(command, locale, parsed.data.taskType);
  const taskType =
    parsed.data.taskType ??
    (plan.delegations.some((d) => d.agentId === "desktop_control")
      ? "browser_task"
      : plan.delegations.some((d) => d.agentId === "coding_studio")
        ? "coding"
        : plan.delegations.some((d) => d.agentId === "media_video")
          ? "media"
          : "general");

  const initialStatus = plan.requiresApproval ? "pending_approval" : "queued";

  const [created, latestDevices] = await withTenantContext(caller.workspaceId, async (tx) => {
    const [taskRow] = await tx
      .insert(agentTasks)
      .values({
        workspaceId: caller.workspaceId,
        createdByUserId: caller.userId,
        command,
        taskType,
        targetDevice,
        status: initialStatus,
        requiresApproval: plan.requiresApproval,
        audioMode,
      })
      .returning();

    const devRows = await tx
      .select({
        deviceName: desktopDevices.deviceName,
        status: desktopDevices.status,
        killSwitchActive: desktopDevices.killSwitchActive,
        lastSeenAt: desktopDevices.lastSeenAt,
      })
      .from(desktopDevices)
      .where(eq(desktopDevices.workspaceId, caller.workspaceId))
      .orderBy(desc(desktopDevices.lastSeenAt))
      .limit(1);

    return [taskRow, devRows] as const;
  });

  const latestDev = latestDevices[0] ?? null;
  const recentlySeen =
    latestDev?.lastSeenAt && Date.now() - new Date(latestDev.lastSeenAt).getTime() < 90_000;
  const pcDeviceOnline = Boolean(latestDev && latestDev.status === "online" && recentlySeen);
  const pcKillSwitchActive = Boolean(latestDev?.killSwitchActive);

  // Trigger real 4-step fallback chain whenever explicit human approval is required
  const fallbackResult =
    initialStatus === "pending_approval"
      ? await runApprovalFallbackChain({
          workspaceId: caller.workspaceId,
          taskId: created.id,
          command: created.command,
          userId: caller.userId,
        })
      : null;

  const busResult = await publishWorkspaceEvent(caller.workspaceId, "task.created", {
    task: {
      ...created,
      approvalAttempts: fallbackResult?.attempts ?? [],
    },
  });

  return NextResponse.json(
    {
      ok: true,
      task: {
        ...created,
        approvalAttempts: fallbackResult?.attempts ?? [],
      },
      fallbackAttempts: fallbackResult?.attempts ?? [],
      neverAutoApprove: true,
      realtimeMode: busResult.mode,
      pcDeviceOnline,
      pcKillSwitchActive,
      pcDeviceName: latestDev?.deviceName ?? null,
    },
    { status: 201 }
  );
}
