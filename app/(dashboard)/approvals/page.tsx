import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";

async function decideAction(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) return;

  const actionId = String(formData.get("actionId"));
  const decision = String(formData.get("decision")) as "approved" | "rejected";

  await db
    .update(pendingAiActions)
    .set({ status: decision, decidedBy: session.userId, decidedAt: new Date() })
    .where(and(eq(pendingAiActions.id, actionId), eq(pendingAiActions.workspaceId, context.activeWorkspace.id)));

  revalidatePath("/approvals");
}

export default async function ApprovalsPage() {
  const session = await getSession();
  if (!session) return null;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return null;

  const workspaceId = context.activeWorkspace.id;

  const actions = await db
    .select()
    .from(pendingAiActions)
    .where(and(eq(pendingAiActions.workspaceId, workspaceId), eq(pendingAiActions.status, "pending")));

  const decidedActions = await db
    .select()
    .from(pendingAiActions)
    .where(eq(pendingAiActions.workspaceId, workspaceId))
    .limit(20);

  const recentDecisions = decidedActions.filter((a) => a.status !== "pending");

  return (
    <div className="p-4 md:p-8 max-w-3xl mx-auto space-y-6">
      {/* Header */}
      <div className="border-b border-neutral-200 dark:border-neutral-800 pb-4">
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
          <span>✅</span>
          <span>Pending Approvals (অনুমোদন)</span>
        </h1>
        <p className="text-xs md:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          সংবেদনশীল এআই কার্যক্রম (যেমন: রিফান্ড, অর্ডার বাতিল) এখানে মানবিক অনুমোদনের জন্য অপেক্ষা করে।
        </p>
      </div>

      {/* Pending Count Badge */}
      {actions.length > 0 && (
        <div className="flex items-center gap-3 p-4 rounded-2xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60">
          <div className="w-10 h-10 rounded-full bg-amber-100 dark:bg-amber-900/50 flex items-center justify-center text-amber-600 dark:text-amber-300 text-lg shrink-0">
            ⚠️
          </div>
          <div>
            <p className="text-sm font-bold text-amber-800 dark:text-amber-200">
              {actions.length}টি কার্যক্রম অনুমোদনের অপেক্ষায়
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-300 mt-0.5">
              নিচে প্রতিটি কার্যক্রম পর্যালোচনা করে Approve বা Reject করুন।
            </p>
          </div>
        </div>
      )}

      {/* Pending Actions */}
      <div className="space-y-3">
        <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
          অনুমোদন প্রয়োজন ({actions.length})
        </h2>

        {actions.length === 0 ? (
          <div className="text-center py-12 bg-white dark:bg-neutral-900 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-2xl space-y-2">
            <span className="text-3xl">✨</span>
            <p className="text-sm font-medium text-neutral-700 dark:text-neutral-300">কোনো অনুমোদন বাকি নেই</p>
            <p className="text-xs text-neutral-400 dark:text-neutral-500">
              এআই কোনো সংবেদনশীল কার্যক্রম শুরু করলে এখানে দেখা যাবে।
            </p>
          </div>
        ) : (
          actions.map((action) => (
            <div
              key={action.id}
              className="bg-white dark:bg-neutral-900 border border-amber-200 dark:border-amber-800/50 rounded-2xl p-5 shadow-xs"
            >
              <div className="flex items-start gap-3">
                <div className="w-9 h-9 rounded-full bg-amber-100 dark:bg-amber-900/40 flex items-center justify-center text-lg shrink-0 mt-0.5">
                  ⏳
                </div>
                <div className="flex-1 min-w-0">
                  <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">{action.actionSummary}</p>
                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 mt-1">
                    <span className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono">{action.toolName}</span>
                    <span className="text-[11px] text-neutral-400">
                      অনুরোধ: {new Date(action.createdAt).toLocaleString("bn-BD", { dateStyle: "short", timeStyle: "short" })}
                    </span>
                    <span className="text-[11px] text-red-500">
                      মেয়াদ শেষ: {new Date(action.expiresAt).toLocaleString("bn-BD", { dateStyle: "short", timeStyle: "short" })}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800">
                <form action={decideAction}>
                  <input type="hidden" name="actionId" value={action.id} />
                  <input type="hidden" name="decision" value="approved" />
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white transition cursor-pointer shadow-xs"
                  >
                    ✓ অনুমোদন করুন
                  </button>
                </form>
                <form action={decideAction}>
                  <input type="hidden" name="actionId" value={action.id} />
                  <input type="hidden" name="decision" value="rejected" />
                  <button
                    type="submit"
                    className="px-4 py-2 text-xs font-semibold rounded-xl bg-red-600 hover:bg-red-700 text-white transition cursor-pointer shadow-xs"
                  >
                    ✕ প্রত্যাখ্যান করুন
                  </button>
                </form>
              </div>
            </div>
          ))
        )}
      </div>

      {/* Recent Decisions */}
      {recentDecisions.length > 0 && (
        <div className="space-y-3">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
            সাম্প্রতিক সিদ্ধান্তসমূহ ({recentDecisions.length})
          </h2>
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs divide-y divide-neutral-100 dark:divide-neutral-800">
            {recentDecisions.map((action) => (
              <div key={action.id} className="py-3 flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-medium text-neutral-800 dark:text-neutral-200 truncate">{action.actionSummary}</p>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono mt-0.5">{action.toolName}</p>
                </div>
                <span
                  className={`text-[11px] px-2.5 py-0.5 rounded-full font-semibold shrink-0 ${
                    action.status === "approved"
                      ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                      : "bg-red-100 text-red-700 dark:bg-red-950/50 dark:text-red-300"
                  }`}
                >
                  {action.status === "approved" ? "✓ অনুমোদিত" : "✕ প্রত্যাখ্যাত"}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
