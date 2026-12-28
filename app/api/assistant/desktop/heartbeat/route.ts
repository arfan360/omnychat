import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, asc, eq, inArray } from "drizzle-orm";
import { verifyDesktopHelperToken } from "@/lib/agent-studio/desktop-token";
import { agentTasks, desktopDevices } from "@/db/schema.agent";
import { withTenantContext } from "@/lib/db/rls-context";
import { publishWorkspaceEvent } from "@/lib/realtime/supabase-realtime";

const HeartbeatSchema = z.object({
  deviceName: z.string().trim().min(1).max(80).default("Windows PC"),
  osPlatform: z.string().trim().max(32).default("win32"),
  audioMode: z.enum(["local", "call"]).default("local"),
  micMuted: z.boolean().default(false),
  status: z.enum(["online", "offline", "busy"]).default("online"),
});

/**
 * POST /api/assistant/desktop/heartbeat
 * Authenticated strictly via HMAC-signed `X-Desktop-Token`.
 * Updates device telemetry (including Call Mode hard-mute state) and returns
 * any executable tasks (queued non-sensitive or explicitly approved).
 */
export async function POST(request: NextRequest) {
  const workspaceId = verifyDesktopHelperToken(request.headers.get("x-desktop-token"));
  if (!workspaceId) {
    return NextResponse.json({ error: "INVALID_DESKTOP_TOKEN" }, { status: 401 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = HeartbeatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  }

  // Safety invariant: in Call Mode, local mic MUST always report muted
  const effectiveMicMuted = parsed.data.audioMode === "call" ? true : parsed.data.micMuted;

  const { device, executableTasks } = await withTenantContext(workspaceId, async (tx) => {
    const [upserted] = await tx
      .insert(desktopDevices)
      .values({
        workspaceId,
        deviceName: parsed.data.deviceName,
        osPlatform: parsed.data.osPlatform,
        audioMode: parsed.data.audioMode,
        micMuted: effectiveMicMuted,
        status: parsed.data.status,
        lastSeenAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [desktopDevices.workspaceId, desktopDevices.deviceName],
        set: {
          osPlatform: parsed.data.osPlatform,
          audioMode: parsed.data.audioMode,
          micMuted: effectiveMicMuted,
          status: parsed.data.status,
          lastSeenAt: new Date(),
        },
      })
      .returning();

    const tasks = upserted.killSwitchActive
      ? []
      : await tx
          .select({
            id: agentTasks.id,
            command: agentTasks.command,
            taskType: agentTasks.taskType,
            status: agentTasks.status,
            requiresApproval: agentTasks.requiresApproval,
            audioMode: agentTasks.audioMode,
          })
          .from(agentTasks)
          .where(
            and(
              eq(agentTasks.workspaceId, workspaceId),
              eq(agentTasks.targetDevice, "desktop"),
              inArray(agentTasks.status, ["queued", "approved"])
            )
          )
          .orderBy(asc(agentTasks.createdAt))
          .limit(5);

    return { device: upserted, executableTasks: tasks };
  });

  await publishWorkspaceEvent(workspaceId, "device.heartbeat", {
    deviceName: device.deviceName,
    audioMode: device.audioMode,
    micMuted: device.micMuted,
    killSwitchActive: device.killSwitchActive,
    status: device.status,
  });

  return NextResponse.json({
    ok: true,
    device,
    tasks: executableTasks,
  });
}
