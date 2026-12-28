import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { resolveAgentCaller } from "@/lib/auth/agent-auth";
import { agentTasks } from "@/db/schema.agent";
import { withTenantContext } from "@/lib/db/rls-context";
import { publishWorkspaceEvent } from "@/lib/realtime/supabase-realtime";

const UuidSchema = z.string().uuid();
const PatchTaskSchema = z.object({
  action: z.enum(["approve", "deny", "cancel", "start", "complete", "fail"]).optional(),
  resultSummary: z.string().max(4000).optional(),
  errorMessage: z.string().max(1000).optional(),
  approvalChannel: z.enum(["webrtc_push", "local_sim", "twilio_backup", "in_app_push"]).optional(),
  /** Compressed 720p JPEG data URL (capped at ~260 KB base64) */
  screenshotDataUrl: z
    .string()
    .max(360000)
    .refine((v) => v.startsWith("data:image/jpeg;base64,"), "Must be compressed JPEG data URL")
    .optional(),
});

const ALLOWED_TRANSITIONS: Record<string, string[]> = {
  approve: ["pending_approval"],
  deny: ["pending_approval", "queued"],
  cancel: ["pending_approval", "queued", "approved", "running"],
  start: ["queued", "approved"],
  complete: ["running", "approved", "queued"],
  fail: ["running", "approved", "queued"],
};

const NEXT_STATUS: Record<string, string> = {
  approve: "approved",
  deny: "denied",
  cancel: "cancelled",
  start: "running",
  complete: "completed",
  fail: "failed",
};

/**
 * PATCH /api/assistant/tasks/[id]
 * Safe state transitions for approval, execution, completion, or cancellation.
 * Desktop tokens can ONLY report `start` / `complete` / `fail` — never `approve`!
 */
export async function PATCH(
  request: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const caller = await resolveAgentCaller(request, ["owner", "admin", "agent"]);
  if (!caller) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "INVALID_TASK_ID" }, { status: 400 });
  }

  const body = await request.json().catch(() => ({}));
  const parsed = PatchTaskSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT", details: parsed.error.flatten() }, { status: 400 });
  }

  const { action, resultSummary, errorMessage, approvalChannel, screenshotDataUrl } = parsed.data;

  // Hard security rule: a PC companion token can NEVER self-approve a task
  if (caller.source === "desktop_token" && (action === "approve" || action === "deny")) {
    return NextResponse.json({ error: "DESKTOP_CANNOT_SELF_APPROVE" }, { status: 403 });
  }

  const result = await withTenantContext(caller.workspaceId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(agentTasks)
      .where(and(eq(agentTasks.id, id), eq(agentTasks.workspaceId, caller.workspaceId)))
      .limit(1);

    if (!existing) return { error: "NOT_FOUND" as const };

    const patch: Partial<typeof agentTasks.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (action) {
      const allowedFrom = ALLOWED_TRANSITIONS[action] ?? [];
      if (!allowedFrom.includes(existing.status)) {
        return { error: "INVALID_TRANSITION" as const, currentStatus: existing.status };
      }
      // Extra guard: if task requires approval, desktop cannot start it before approval
      if (action === "start" && existing.requiresApproval && existing.status !== "approved") {
        return { error: "APPROVAL_REQUIRED" as const, currentStatus: existing.status };
      }
      patch.status = NEXT_STATUS[action];
      if (action === "approve" || action === "deny") {
        patch.approvalChannel = approvalChannel ?? "in_app_push";
      }
    }

    if (resultSummary !== undefined) patch.resultSummary = resultSummary;
    if (errorMessage !== undefined) patch.errorMessage = errorMessage;
    if (screenshotDataUrl !== undefined) patch.screenshotDataUrl = screenshotDataUrl;

    const [updated] = await tx
      .update(agentTasks)
      .set(patch)
      .where(and(eq(agentTasks.id, id), eq(agentTasks.workspaceId, caller.workspaceId)))
      .returning();

    return { ok: true as const, task: updated };
  });

  if ("error" in result) {
    const status =
      result.error === "NOT_FOUND" ? 404 : result.error === "APPROVAL_REQUIRED" ? 403 : 409;
    return NextResponse.json(result, { status });
  }

  await publishWorkspaceEvent(caller.workspaceId, "task.updated", { task: result.task });
  return NextResponse.json(result);
}
