import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { resolveAgentCaller } from "@/lib/auth/agent-auth";
import { agentTasks } from "@/db/schema.agent";
import { withTenantContext } from "@/lib/db/rls-context";
import { publishWorkspaceEvent } from "@/lib/realtime/supabase-realtime";

const OverlaySchema = z.object({
  action: z.enum(["show", "show_panel", "hide"]).default("show"),
});

/**
 * POST /api/assistant/desktop/overlay
 * Broadcasts `overlay.control` AND queues a lightweight desktop signal task so
 * clicking "বাবল দেখান" restores the Windows Omnichat logo bubble seamlessly
 * across BOTH localhost and Vercel production (zero DB migration needed).
 */
export async function POST(request: NextRequest) {
  const caller = await resolveAgentCaller(request, ["owner", "admin", "agent"]);
  if (!caller) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = await request.json().catch(() => ({}));
  const parsed = OverlaySchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_ACTION" }, { status: 400 });
  }

  const command = `overlay:${parsed.data.action}`;
  const [created] = await withTenantContext(caller.workspaceId, async (tx) =>
    tx
      .insert(agentTasks)
      .values({
        workspaceId: caller.workspaceId,
        createdByUserId: caller.userId,
        command,
        taskType: "browser_task",
        targetDevice: "desktop",
        status: "queued",
        requiresApproval: false,
        audioMode: "local",
      })
      .returning()
  );

  // Fire Realtime/SSE broadcast without delaying HTTP response
  void publishWorkspaceEvent(caller.workspaceId, "overlay.control", {
    action: parsed.data.action,
    source: caller.source,
    taskId: created.id,
    triggeredAt: new Date().toISOString(),
  });
  void publishWorkspaceEvent(caller.workspaceId, "task.created", { task: created });

  return NextResponse.json({
    ok: true,
    action: parsed.data.action,
    taskId: created.id,
  });
}
