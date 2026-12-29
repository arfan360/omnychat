"use client";

import Link from "next/link";
import type { LiveAgentTask, LiveDesktopDevice } from "./types";

interface AssistantTasksSectionProps {
  devices: LiveDesktopDevice[];
  tasks: LiveAgentTask[];
  taskBusyId: string | null;
  command: string;
  isBn: boolean;
  onQueueDesktopTask: (taskType: "screenshot" | "browser_task") => void;
  onTaskAction: (taskId: string, action: "approve" | "deny" | "cancel") => void;
}

export function AssistantTasksSection({
  devices,
  tasks,
  taskBusyId,
  command,
  isBn,
  onQueueDesktopTask,
  onTaskAction,
}: AssistantTasksSectionProps) {
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {isBn ? "লাইভ টাস্ক, অনুমোদন ও পিসি কম্প্যানিয়ন" : "Live Tasks, Approvals & Desktop Companion"}
          </h2>
          <p className="text-xs text-slate-500 dark:text-neutral-400">
            {isBn ? "পিসিতে `node desktop-helper/companion.mjs` চালান (Kill Switch: Ctrl+Alt+X)" : "Run `node desktop-helper/companion.mjs` on PC (Kill Switch: Ctrl+Alt+X)"}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Link href="/download" className="rounded-xl border border-blue-500/35 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 transition">
            {isBn ? "⬇ অ্যাপ ডাউনলোড" : "⬇ Get App"}
          </Link>
          <Link href="/assistant/pair" className="rounded-xl border border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 transition">
            {isBn ? "🔗 ১-ক্লিক পেয়ার" : "🔗 Pair Device"}
          </Link>
          <button type="button" onClick={() => onQueueDesktopTask("screenshot")} className="rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-neutral-100 cursor-pointer transition">
            {isBn ? "📸 720p স্ক্রিনশট" : "📸 720p Screenshot"}
          </button>
          <button type="button" disabled={!command.trim()} onClick={() => onQueueDesktopTask("browser_task")} className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer transition">
            {isBn ? "পিসিতে টাস্ক পাঠান" : "Send to PC"}
          </button>
        </div>
      </div>

      {devices.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {devices.map((dev) => (
            <div key={dev.id} className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2 text-xs flex items-center gap-2">
              <span className={`h-2 w-2 rounded-full ${dev.killSwitchActive ? "bg-rose-500" : dev.status === "online" ? "bg-emerald-500" : "bg-slate-400"}`} />
              <span className="font-bold text-slate-900 dark:text-white">{dev.deviceName}</span>
              <span className="text-slate-500 dark:text-neutral-400">
                {dev.audioMode === "call" || dev.micMuted ? (isBn ? "মাইক মিউট 🔒" : "Mic Muted 🔒") : isBn ? "মাইক চালু" : "Mic Live"}
              </span>
              {dev.killSwitchActive && (
                <span className="rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 px-2 py-0.5 text-[10px] font-bold">STOPPED</span>
              )}
            </div>
          ))}
        </div>
      )}

      {tasks.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-slate-300 dark:border-neutral-700 bg-white/60 dark:bg-neutral-900/40 p-5 text-center text-xs text-slate-500 dark:text-neutral-400">
          {isBn ? "এখনো কোনো লাইভ টাস্ক নেই।" : "No live tasks yet."}
        </div>
      ) : (
        <div className="space-y-2.5">
          {tasks.slice(0, 8).map((task) => {
            const busy = taskBusyId === task.id;
            return (
              <div key={task.id} className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white min-w-0 truncate">{task.command}</p>
                  <span className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full ${
                    task.status === "completed" ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                      : task.status === "pending_approval" ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                        : task.status === "cancelled" || task.status === "denied" || task.status === "failed" ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                          : "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                  }`}>{task.status}</span>
                </div>
                {task.resultSummary && <p className="text-xs text-slate-600 dark:text-neutral-300">{task.resultSummary}</p>}
                {task.errorMessage && <p className="text-xs text-rose-600 dark:text-rose-400">{task.errorMessage}</p>}
                {task.screenshotDataUrl && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={task.screenshotDataUrl} alt="Captured 720p PC screen" className="rounded-xl border border-slate-200 dark:border-neutral-700 max-h-60 w-auto" />
                )}
                {task.approvalAttempts && task.approvalAttempts.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 pt-1">
                    {task.approvalAttempts.map((a) => (
                      <span key={`${task.id}-${a.stepOrder}-${a.channel}`} title={a.detail || ""} className={`rounded-md px-2 py-0.5 text-[10px] font-semibold border ${
                        a.status === "delivered" ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                          : a.status === "skipped" ? "bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400 border-slate-200 dark:border-neutral-700"
                            : "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25"
                      }`}>{a.stepOrder}. {a.channel}: {a.status}</span>
                    ))}
                  </div>
                )}
                {task.status === "pending_approval" && (
                  <div className="flex items-center gap-2 pt-1">
                    <button type="button" disabled={busy} onClick={() => onTaskAction(task.id, "approve")} className="rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-1.5 cursor-pointer disabled:opacity-50">
                      {isBn ? "অনুমোদন দিন" : "Approve"}
                    </button>
                    <button type="button" disabled={busy} onClick={() => onTaskAction(task.id, "deny")} className="rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold px-3 py-1.5 cursor-pointer disabled:opacity-50">
                      {isBn ? "বাতিল করুন" : "Deny"}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
