import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { aiActivityLog } from "@/db/schema.channels";
import { toolCallAudit } from "@/db/schema.connected-apps";
import { desc, eq } from "drizzle-orm";

export default async function ActivityPage() {
  const session = await getSession();
  if (!session) return null;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return null;

  const workspaceId = context.activeWorkspace.id;

  const entries = await db
    .select()
    .from(aiActivityLog)
    .where(eq(aiActivityLog.workspaceId, workspaceId))
    .orderBy(desc(aiActivityLog.createdAt))
    .limit(100);

  const toolCalls = await db
    .select()
    .from(toolCallAudit)
    .where(eq(toolCallAudit.workspaceId, workspaceId))
    .orderBy(desc(toolCallAudit.createdAt))
    .limit(50);

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      {/* Header */}
      <div className="border-b border-neutral-200 dark:border-neutral-800 pb-4">
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
          <span>🧾</span>
          <span>AI Activity Log (এআই কার্যক্রম লগ)</span>
        </h1>
        <p className="text-xs md:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          এআই কী কী করেছে তার সম্পূর্ণ অডিট ট্রেইল — নিরাপদ অপারেশনাল ভাষায়, কখনও কাঁচা প্রম্পট নয়।
        </p>
      </div>

      {/* Stats Strip */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
        {[
          { label: "মোট কার্যক্রম", value: entries.length, icon: "🧾", color: "text-blue-700 dark:text-blue-300", bg: "bg-blue-50 dark:bg-blue-950/30 border-blue-200 dark:border-blue-900/50" },
          { label: "সফল", value: entries.filter((e) => e.status === "success").length, icon: "✅", color: "text-emerald-700 dark:text-emerald-300", bg: "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-900/50" },
          { label: "ব্যর্থ", value: entries.filter((e) => e.status === "failed").length, icon: "❌", color: "text-red-700 dark:text-red-300", bg: "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-900/50" },
          { label: "টুল কল", value: toolCalls.length, icon: "🔧", color: "text-amber-700 dark:text-amber-300", bg: "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-900/50" },
        ].map((s) => (
          <div key={s.label} className={`rounded-2xl border p-4 ${s.bg}`}>
            <span className="text-xl">{s.icon}</span>
            <p className={`text-2xl font-bold mt-2 ${s.color}`}>{s.value}</p>
            <p className="text-xs text-neutral-600 dark:text-neutral-400 font-medium mt-0.5">{s.label}</p>
          </div>
        ))}
      </div>

      {/* Activity Log */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
            <span>📋</span>
            <span>Recent AI Actions ({entries.length})</span>
          </h2>
        </div>

        {entries.length === 0 ? (
          <div className="text-center py-10 space-y-2">
            <span className="text-3xl">🤖</span>
            <p className="text-sm text-neutral-400 dark:text-neutral-500">
              এখনও কোনো এআই কার্যক্রম রেকর্ড হয়নি।
            </p>
            <p className="text-xs text-neutral-400 dark:text-neutral-500">
              কোনো চ্যানেলে গ্রাহক মেসেজ করলে এখানে লগ আসবে।
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {entries.map((e) => (
              <div key={e.id} className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <div className="flex items-start gap-2">
                    <span className="text-sm mt-0.5 shrink-0">
                      {e.status === "success" ? "✅" : e.status === "failed" ? "❌" : "⏳"}
                    </span>
                    <div>
                      <p className="text-xs font-medium text-neutral-900 dark:text-neutral-100">{e.actionLabel}</p>
                      {e.toolName && (
                        <p className="text-[11px] text-neutral-500 dark:text-neutral-400 font-mono mt-0.5">{e.toolName}</p>
                      )}
                    </div>
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0 pl-7 sm:pl-0">
                  <StatusBadge status={e.status} />
                  <span className="text-[11px] text-neutral-400 dark:text-neutral-500 whitespace-nowrap">
                    {new Date(e.createdAt).toLocaleString("bn-BD", { dateStyle: "short", timeStyle: "short" })}
                  </span>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Tool Call Audit */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs space-y-3">
        <div>
          <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
            <span>🔧</span>
            <span>Tool Call Audit Trail (টুল কল অডিট)</span>
          </h2>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
            প্রতিটি টুল কলের পূর্ণ পারমিশন ও টেনেন্ট চেক রেকর্ড।
          </p>
        </div>

        {toolCalls.length === 0 ? (
          <p className="text-sm text-neutral-400 dark:text-neutral-500 italic py-4 text-center">
            কোনো টুল কল রেকর্ড হয়নি।
          </p>
        ) : (
          <div className="space-y-2">
            {toolCalls.map((call) => (
              <div
                key={call.id}
                className={`rounded-xl border px-4 py-3 text-xs ${
                  call.succeeded
                    ? "bg-emerald-50/50 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900/50"
                    : "bg-red-50/50 dark:bg-red-950/20 border-red-200 dark:border-red-900/50"
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-semibold text-neutral-800 dark:text-neutral-200 truncate">
                    {call.succeeded ? "✓" : "✗"} {call.toolName}
                  </span>
                  <span className={`shrink-0 font-semibold ${call.succeeded ? "text-emerald-600 dark:text-emerald-400" : "text-red-600 dark:text-red-400"}`}>
                    {call.succeeded ? "Success" : "Failed"}
                  </span>
                </div>
                <p className="text-neutral-500 dark:text-neutral-400 mt-1">
                  Scope: <span className="font-medium">{call.requestedScope}</span>
                  {" · "}Tenant: <span className={call.tenantCheckPassed ? "text-emerald-600" : "text-red-600"}>{call.tenantCheckPassed ? "✓" : "✗"}</span>
                  {" · "}Permission: <span className={call.permissionCheckPassed ? "text-emerald-600" : "text-red-600"}>{call.permissionCheckPassed ? "✓" : "✗"}</span>
                  {call.errorMessage && <span className="text-red-500"> · {call.errorMessage}</span>}
                </p>
              </div>
            ))}
          </div>
        )}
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
  return (
    <span className={`text-[10px] px-2.5 py-0.5 rounded-full font-semibold ${map[status] ?? "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"}`}>
      {status}
    </span>
  );
}
