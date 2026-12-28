import { NextRequest, NextResponse } from "next/server";
import { resolveAgentCaller } from "@/lib/auth/agent-auth";
import { expireTimedOutApprovals } from "@/lib/notifications/approval-fallback-engine";

/**
 * POST /api/assistant/tasks/expire
 * Transitions timed-out `pending_approval` tasks strictly to `expired_no_action`
 * (NEVER `approved`).
 */
export async function POST(request: NextRequest) {
  const caller = await resolveAgentCaller(request, ["owner", "admin", "agent"]);
  if (!caller) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const body = (await request.json().catch(() => ({}))) as { timeoutMinutes?: number };
  const result = await expireTimedOutApprovals(
    caller.workspaceId,
    typeof body.timeoutMinutes === "number" ? body.timeoutMinutes : undefined
  );

  return NextResponse.json({
    ok: true,
    neverAutoApprove: true,
    ...result,
  });
}
