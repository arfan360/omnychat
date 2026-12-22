/**
 * /sms-accounting/import — Import Old SMS
 *
 * This page shows:
 * 1. Import instructions (what permission is needed, why)
 * 2. Current import session progress (if running)
 * 3. Import history
 *
 * The actual SMS reading happens on the Android device via SmsReader.kt.
 * This web page just monitors progress and shows results.
 */

import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { smsImportSessions } from "@/db/schema.sms";
import { eq, desc } from "drizzle-orm";
import SmsImportClient from "./SmsImportClient";

export default async function SmsImportPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const wsId = context.activeWorkspace.id;

  // Fetch recent import sessions
  const sessions = await db
    .select()
    .from(smsImportSessions)
    .where(eq(smsImportSessions.workspaceId, wsId))
    .orderBy(desc(smsImportSessions.startedAt))
    .limit(10);

  const runningSession = sessions.find((s) => s.status === "running" || s.status === "paused") ?? null;

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100 mb-1">
          📥 পুরোনো SMS Import
        </h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          আপনার ফোনে থাকা পুরোনো ব্যবসায়িক SMS গুলো স্বয়ংক্রিয়ভাবে বিশ্লেষণ করুন।
        </p>
      </div>

      {/* How it works */}
      <div className="rounded-2xl border border-blue-200 dark:border-blue-900/50 bg-blue-50/50 dark:bg-blue-950/20 p-5 space-y-3">
        <h2 className="text-sm font-bold text-blue-800 dark:text-blue-300">কীভাবে কাজ করে?</h2>
        <ol className="list-decimal list-inside space-y-2 text-xs text-neutral-700 dark:text-neutral-300">
          <li>Android Omnichat অ্যাপে &quot;Import Old SMS&quot; বাটনে ট্যাপ করুন</li>
          <li>অ্যাপটি READ_SMS permission চাইবে — কারণ ব্যাখ্যা করে জানাবে</li>
          <li>ব্যক্তিগত SMS ডিভাইসেই ফিল্টার হবে — কখনো সার্ভারে যাবে না</li>
          <li>শুধু ব্যবসায়িক SMS পার্স করে এই ড্যাশবোর্ডে সেভ হবে</li>
          <li>Import বন্ধ হলে পরের বার থেকে শুরু করতে পারবে (checkpoint)</li>
        </ol>
      </div>

      {/* Running session progress */}
      {runningSession && (
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/50 bg-emerald-50/50 dark:bg-emerald-950/20 p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-bold text-emerald-800 dark:text-emerald-300">
              ⏳ Import চলছে...
            </h2>
            <span className="text-xs text-neutral-500 dark:text-neutral-400">
              {runningSession.status}
            </span>
          </div>

          {/* Progress Bar */}
          {runningSession.totalFound > 0 && (
            <div className="space-y-1">
              <div className="flex justify-between text-xs text-neutral-600 dark:text-neutral-400">
                <span>{runningSession.totalProcessed?.toLocaleString()} / {runningSession.totalFound?.toLocaleString()} processed</span>
                <span className="font-bold">
                  {Math.round(((runningSession.totalProcessed ?? 0) / runningSession.totalFound) * 100)}%
                </span>
              </div>
              <div className="h-3 bg-neutral-200 dark:bg-neutral-700 rounded-full overflow-hidden">
                <div
                  className="h-full bg-emerald-500 rounded-full transition-all duration-500"
                  style={{
                    width: `${Math.min(100, Math.round(((runningSession.totalProcessed ?? 0) / runningSession.totalFound) * 100))}%`,
                  }}
                />
              </div>
            </div>
          )}

          {/* Stats */}
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3">
            {[
              { label: "ব্যবসায়িক SMS", value: runningSession.businessSmsFound ?? 0, icon: "🏪" },
              { label: "বিক্রয়", value: runningSession.salesFound ?? 0, icon: "🛒" },
              { label: "পেমেন্ট", value: runningSession.paymentsFound ?? 0, icon: "💰" },
              { label: "রিভিউ বাকি", value: runningSession.needsReviewCount ?? 0, icon: "🔍" },
            ].map((s) => (
              <div key={s.label} className="bg-white/70 dark:bg-neutral-800/50 rounded-xl p-3 text-center">
                <span className="text-lg">{s.icon}</span>
                <p className="text-lg font-bold text-neutral-900 dark:text-neutral-100 mt-1">
                  {s.value.toLocaleString()}
                </p>
                <p className="text-[10px] text-neutral-500 dark:text-neutral-400">{s.label}</p>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Past sessions */}
      {sessions.length > 0 && (
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-3">
          <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">Import ইতিহাস</h2>
          <div className="space-y-2">
            {sessions.map((s) => (
              <div
                key={s.id}
                className="flex items-center justify-between text-xs p-3 rounded-xl border border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/40"
              >
                <div className="flex items-center gap-3">
                  <span>
                    {s.status === "completed" ? "✅" :
                     s.status === "running" ? "⏳" :
                     s.status === "failed" ? "❌" : "⏸️"}
                  </span>
                  <div>
                    <p className="font-medium text-neutral-900 dark:text-neutral-100">
                      {s.startedAt ? new Date(s.startedAt).toLocaleString("bn-BD") : "—"}
                    </p>
                    <p className="text-neutral-500 dark:text-neutral-400">
                      {(s.totalFound ?? 0).toLocaleString()} SMS, ব্যবসায়িক: {(s.businessSmsFound ?? 0).toLocaleString()}, বিক্রয়: {(s.salesFound ?? 0).toLocaleString()}
                    </p>
                  </div>
                </div>
                <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold capitalize ${
                  s.status === "completed" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950 dark:text-emerald-300" :
                  s.status === "running" ? "bg-blue-100 text-blue-700 dark:bg-blue-950 dark:text-blue-300" :
                  s.status === "failed" ? "bg-red-100 text-red-700 dark:bg-red-950 dark:text-red-300" :
                  "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400"
                }`}>
                  {s.status}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Android app instruction */}
      <div className="rounded-xl border border-amber-200 dark:border-amber-900/50 bg-amber-50/50 dark:bg-amber-950/20 p-4 text-xs text-amber-800 dark:text-amber-300 space-y-1">
        <p className="font-semibold">📱 Android Omnichat App থেকে Import করুন</p>
        <p>Android অ্যাপ ওপেন করুন → &quot;SMS Accounting&quot; → &quot;Import Old SMS&quot; ট্যাপ করুন।</p>
        <p>Import শুরু হলে এই পেজে progress live দেখতে পাবেন।</p>
      </div>

      <SmsImportClient isRunning={Boolean(runningSession)} />
    </div>
  );
}
