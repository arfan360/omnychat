import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { aiActivityLog } from "@/db/schema.channels";
import { toolCallAudit } from "@/db/schema.connected-apps";
import { desc, eq } from "drizzle-orm";

/**
 * Shows what the AI did, in safe operational terms ("Checked product
 * inventory", "Reply could not be delivered to Facebook") — never raw
 * chain-of-thought or the underlying prompt, per the spec's requirement
 * that internal reasoning stay out of the dashboard.
 */
export default async function ActivityPage() {
  const session = await getSession();
  if (!session) return null;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  const entries = membership
    ? await db
        .select()
        .from(aiActivityLog)
        .where(eq(aiActivityLog.workspaceId, membership.workspaceId))
        .orderBy(desc(aiActivityLog.createdAt))
        .limit(100)
    : [];

  const toolCalls = membership
    ? await db
        .select()
        .from(toolCallAudit)
        .where(eq(toolCallAudit.workspaceId, membership.workspaceId))
        .orderBy(desc(toolCallAudit.createdAt))
        .limit(50)
    : [];

  return (
    <div className="p-4 md:p-8 max-w-2xl">
      <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100 mb-1">AI Activity</h1>
      <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-6">
        What the AI did, in safe operational terms — never the underlying reasoning or prompt.
      </p>

      <div className="space-y-2">
        {entries.map((e) => (
          <div key={e.id} className="flex items-start justify-between rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-2.5">
            <div>
              <p className="text-sm text-neutral-900 dark:text-neutral-100">{e.actionLabel}</p>
              {e.toolName && <p className="text-xs text-neutral-400 dark:text-neutral-500">{e.toolName}</p>}
            </div>
            <div className="flex flex-col items-end gap-1">
              <StatusBadge status={e.status} />
              <span className="text-[11px] text-neutral-400 dark:text-neutral-500">{new Date(e.createdAt).toLocaleString()}</span>
            </div>
          </div>
        ))}
        {entries.length === 0 && <p className="text-sm text-neutral-400 dark:text-neutral-500 italic">No AI activity recorded yet.</p>}
      </div>

      <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2 mt-8">Tool call audit trail</h2>
      <p className="text-xs text-neutral-500 dark:text-neutral-400 mb-3">
        The full permission/tenant-checked record of every tool call attempt, success or failure.
      </p>
      <div className="space-y-1.5">
        {toolCalls.map((call) => (
          <div key={call.id} className="text-xs rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2">
            <div className="flex items-center justify-between">
              <span className="font-mono text-neutral-700 dark:text-neutral-300">{call.toolName}</span>
              <span className={call.succeeded ? "text-emerald-600" : "text-red-600"}>
                {call.succeeded ? "✓ success" : "✗ failed"}
              </span>
            </div>
            <p className="text-neutral-400 dark:text-neutral-500 mt-0.5">
              scope: {call.requestedScope} · tenant check: {call.tenantCheckPassed ? "passed" : "failed"} ·
              permission check: {call.permissionCheckPassed ? "passed" : "failed"}
              {call.errorMessage ? ` · ${call.errorMessage}` : ""}
            </p>
          </div>
        ))}
        {toolCalls.length === 0 && <p className="text-sm text-neutral-400 dark:text-neutral-500 italic">No tool calls recorded yet.</p>}
      </div>
    </div>
  );
}

function StatusBadge({ status }: { status: string }) {
  const map: Record<string, string> = {
    success: "bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400",
    failed: "bg-red-100 dark:bg-red-950/40 text-red-700 dark:text-red-400",
    needs_approval: "bg-amber-100 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400",
  };
  return <span className={`text-[10px] px-2 py-0.5 rounded-full ${map[status] ?? "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"}`}>{status}</span>;
}
