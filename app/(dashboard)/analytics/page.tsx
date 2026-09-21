import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { conversations, messages } from "@/db/schema.channels";
import { toolCallAudit } from "@/db/schema.connected-apps";
import { aiCalls } from "@/db/schema.voice";
import { and, avg, count, eq } from "drizzle-orm";

export default async function AnalyticsPage() {
  const session = await getSession();
  if (!session) return null;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return <div className="p-4 md:p-8"><p className="text-sm text-neutral-400 dark:text-neutral-500">No workspace yet.</p></div>;
  }

  const wsId = context.activeWorkspace.id;

  const [
    [totalConversations], [openConversations], [aiMessages], [humanMessages],
    [toolCalls], [failedToolCalls],
    [totalCalls], [completedCalls], [failedCalls], [avgDuration],
  ] = await Promise.all([
    db.select({ n: count() }).from(conversations).where(eq(conversations.workspaceId, wsId)),
    db.select({ n: count() }).from(conversations).where(and(eq(conversations.workspaceId, wsId), eq(conversations.status, "open"))),
    db.select({ n: count() }).from(messages).where(and(eq(messages.workspaceId, wsId), eq(messages.senderType, "ai"))),
    db.select({ n: count() }).from(messages).where(and(eq(messages.workspaceId, wsId), eq(messages.senderType, "human"))),
    db.select({ n: count() }).from(toolCallAudit).where(eq(toolCallAudit.workspaceId, wsId)),
    db.select({ n: count() }).from(toolCallAudit).where(and(eq(toolCallAudit.workspaceId, wsId), eq(toolCallAudit.succeeded, false))),
    db.select({ n: count() }).from(aiCalls).where(eq(aiCalls.workspaceId, wsId)),
    db.select({ n: count() }).from(aiCalls).where(and(eq(aiCalls.workspaceId, wsId), eq(aiCalls.status, "completed"))),
    db.select({ n: count() }).from(aiCalls).where(and(eq(aiCalls.workspaceId, wsId), eq(aiCalls.status, "failed"))),
    db.select({ n: avg(aiCalls.durationSeconds) }).from(aiCalls).where(eq(aiCalls.workspaceId, wsId)),
  ]);

  const avgDurationSeconds = avgDuration?.n ? Math.round(Number(avgDuration.n)) : 0;

  return (
    <div className="p-4 md:p-8 max-w-5xl space-y-8">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100 mb-1">Analytics</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          আপনার ওয়ার্কস্পেসের রিয়েল-টাইম পরিসংখ্যান — কোনো নকল সংখ্যা নেই।
        </p>
      </div>

      {/* Messaging Section */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <span className="text-lg">💬</span>
          <h2 className="text-sm font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">Messaging Analytics</h2>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-3 gap-3 md:gap-4">
          {[
            { label: "মোট কথোপকথন", sub: "Total Conversations", value: totalConversations?.n ?? 0, icon: "💬", border: "border-blue-200 dark:border-blue-900/50", bg: "from-blue-50 dark:from-blue-950/30", val: "text-blue-700 dark:text-blue-300" },
            { label: "এখন চালু", sub: "Open Conversations", value: openConversations?.n ?? 0, icon: "🟢", border: "border-emerald-200 dark:border-emerald-900/50", bg: "from-emerald-50 dark:from-emerald-950/30", val: "text-emerald-700 dark:text-emerald-300" },
            { label: "AI উত্তর", sub: "AI-Handled Messages", value: aiMessages?.n ?? 0, icon: "🤖", border: "border-violet-200 dark:border-violet-900/50", bg: "from-violet-50 dark:from-violet-950/30", val: "text-violet-700 dark:text-violet-300" },
            { label: "মানবিক উত্তর", sub: "Human-Handled Messages", value: humanMessages?.n ?? 0, icon: "👤", border: "border-amber-200 dark:border-amber-900/50", bg: "from-amber-50 dark:from-amber-950/30", val: "text-amber-700 dark:text-amber-300" },
            { label: "টুল ব্যবহার", sub: "Tool Calls Made", value: toolCalls?.n ?? 0, icon: "🔧", border: "border-cyan-200 dark:border-cyan-900/50", bg: "from-cyan-50 dark:from-cyan-950/30", val: "text-cyan-700 dark:text-cyan-300" },
            { label: "টুল এরর", sub: "Failed Tool Calls", value: failedToolCalls?.n ?? 0, icon: "⚠️", border: "border-red-200 dark:border-red-900/50", bg: "from-red-50 dark:from-red-950/30", val: "text-red-700 dark:text-red-300" },
          ].map((c) => (
            <div key={c.label} className={`rounded-2xl border ${c.border} bg-gradient-to-br ${c.bg} to-white dark:to-neutral-900 p-4 shadow-xs hover:shadow-sm transition`}>
              <span className="text-xl">{c.icon}</span>
              <p className={`text-2xl font-bold mt-2 ${c.val}`}>{c.value}</p>
              <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">{c.label}</p>
              <p className="text-[10px] text-neutral-500 dark:text-neutral-500 mt-0.5">{c.sub}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="border-t border-neutral-200 dark:border-neutral-800" />

      {/* Voice Section */}
      <div>
        <div className="flex items-center gap-2 mb-4">
          <span className="text-lg">🎙️</span>
          <h2 className="text-sm font-bold uppercase tracking-wider text-neutral-600 dark:text-neutral-400">Voice Call Analytics</h2>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
          {[
            { label: "মোট কল", sub: "Total Calls", value: totalCalls?.n ?? 0, icon: "📞", border: "border-blue-200 dark:border-blue-900/50", bg: "from-blue-50 dark:from-blue-950/30", val: "text-blue-700 dark:text-blue-300" },
            { label: "সফল কল", sub: "Completed Calls", value: completedCalls?.n ?? 0, icon: "✅", border: "border-emerald-200 dark:border-emerald-900/50", bg: "from-emerald-50 dark:from-emerald-950/30", val: "text-emerald-700 dark:text-emerald-300" },
            { label: "ব্যর্থ কল", sub: "Failed Calls", value: failedCalls?.n ?? 0, icon: "❌", border: "border-red-200 dark:border-red-900/50", bg: "from-red-50 dark:from-red-950/30", val: "text-red-700 dark:text-red-300" },
            { label: "গড় সময়", sub: "Avg. Duration", value: `${avgDurationSeconds}s`, icon: "⏱️", border: "border-amber-200 dark:border-amber-900/50", bg: "from-amber-50 dark:from-amber-950/30", val: "text-amber-700 dark:text-amber-300" },
          ].map((c) => (
            <div key={c.label} className={`rounded-2xl border ${c.border} bg-gradient-to-br ${c.bg} to-white dark:to-neutral-900 p-4 shadow-xs hover:shadow-sm transition`}>
              <span className="text-xl">{c.icon}</span>
              <p className={`text-2xl font-bold mt-2 ${c.val}`}>{c.value}</p>
              <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 mt-0.5">{c.label}</p>
              <p className="text-[10px] text-neutral-500 dark:text-neutral-500 mt-0.5">{c.sub}</p>
            </div>
          ))}
        </div>
      </div>

      <div className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/50 p-4 text-xs text-neutral-500 dark:text-neutral-400">
        📊 সমস্ত পরিসংখ্যান আপনার লাইভ Neon PostgreSQL ডেটাবেস থেকে সরাসরি নেওয়া হয়েছে। রিফ্রেশ করলেই আপডেট পাবেন।
      </div>
    </div>
  );
}

