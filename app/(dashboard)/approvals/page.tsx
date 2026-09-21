import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

/**
 * Decides a pending action queued by lib/ai/tools/registry.ts's
 * executeTool() approval gate. Approving here does NOT retroactively
 * execute the original tool call — the AI/customer conversation that
 * requested it has already moved on. This records the human decision on
 * the record; actually re-running the now-approved action against the
 * connected app is a follow-up action a human takes deliberately (e.g.
 * from the e-commerce dashboard directly), not an automatic side effect
 * of clicking Approve here. This is a deliberate safety choice: an
 * approval given minutes/hours after the fact should not silently fire
 * an action against live business data without the approver seeing the
 * current state at approval time.
 */
async function decideAction(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);
  if (!membership || !["owner", "admin"].includes(membership.role)) return;

  const actionId = String(formData.get("actionId"));
  const decision = String(formData.get("decision")) as "approved" | "rejected";

  await db
    .update(pendingAiActions)
    .set({ status: decision, decidedBy: session.userId, decidedAt: new Date() })
    .where(and(eq(pendingAiActions.id, actionId), eq(pendingAiActions.workspaceId, membership.workspaceId)));

  revalidatePath("/approvals");
}

export default async function ApprovalsPage() {
  const session = await getSession();
  if (!session) return null;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  const actions = membership
    ? await db
        .select()
        .from(pendingAiActions)
        .where(and(eq(pendingAiActions.workspaceId, membership.workspaceId), eq(pendingAiActions.status, "pending")))
    : [];

  const decidedActions = membership
    ? await db
        .select()
        .from(pendingAiActions)
        .where(eq(pendingAiActions.workspaceId, membership.workspaceId))
        .limit(20)
    : [];

  return (
    <div className="p-4 md:p-8 max-w-2xl space-y-8">
      <div>
        <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100 mb-1">Pending Approvals</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-6">
          Sensitive AI actions (e.g. refunds, salary lookups) wait here for a human
          decision before they can run — see the &quot;requires approval&quot; scopes under
          Connected Apps.
        </p>

        <div className="space-y-3">
          {actions.map((action) => (
            <div key={action.id} className="rounded-xl border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/30 px-4 py-3">
              <p className="text-sm text-neutral-900 dark:text-neutral-100 font-medium">{action.actionSummary}</p>
              <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                {action.toolName} · requested {new Date(action.createdAt).toLocaleString()} · expires {new Date(action.expiresAt).toLocaleString()}
              </p>
              <div className="flex gap-2 mt-3">
                <form action={decideAction}>
                  <input type="hidden" name="actionId" value={action.id} />
                  <input type="hidden" name="decision" value="approved" />
                  <button type="submit" className="text-xs rounded-md bg-emerald-600 text-white px-3 py-1.5">Approve</button>
                </form>
                <form action={decideAction}>
                  <input type="hidden" name="actionId" value={action.id} />
                  <input type="hidden" name="decision" value="rejected" />
                  <button type="submit" className="text-xs rounded-md bg-red-600 text-white px-3 py-1.5">Reject</button>
                </form>
              </div>
            </div>
          ))}
          {actions.length === 0 && <p className="text-sm text-neutral-400 dark:text-neutral-500 italic">No actions waiting for approval.</p>}
        </div>
      </div>

      <div>
        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-2">Recent decisions</h2>
        <div className="space-y-2">
          {decidedActions
            .filter((a) => a.status !== "pending")
            .map((action) => (
              <div key={action.id} className="flex items-center justify-between text-sm rounded-lg border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2">
                <span className="text-neutral-700 dark:text-neutral-300">{action.actionSummary}</span>
                <span className={`text-xs px-2 py-0.5 rounded-full ${
                  action.status === "approved" ? "bg-emerald-100 text-emerald-700" : "bg-red-100 text-red-700"
                }`}>
                  {action.status}
                </span>
              </div>
            ))}
        </div>
      </div>
    </div>
  );
}
