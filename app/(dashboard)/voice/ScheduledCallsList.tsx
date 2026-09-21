"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface ScheduledCallItem {
  id: string;
  phoneNumber: string;
  customerName: string | null;
  callingMode: "computer" | "android" | "both";
  assignedDeviceId: string | null;
  deviceName: string | null;
  fallbackPolicy: string;
  scheduledAt: string;
  repeatInterval: string;
  customInstructions: string | null;
  callSettings: Record<string, unknown>;
  status: string;
  executionLock: string | null;
  errorMessage: string | null;
  createdAt: string;
}

interface Props {
  schedules: ScheduledCallItem[];
}

export default function ScheduledCallsList({ schedules }: Props) {
  const router = useRouter();
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [callingId, setCallingId] = useState<string | null>(null);

  const handleExecute = async (id: string) => {
    setCallingId(id);
    try {
      const res = await fetch("/api/voice/schedules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleId: id, action: "execute" }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setCallingId(null);
    }
  };

  const handleMarkComplete = async (id: string) => {
    setCallingId(id);
    try {
      const res = await fetch("/api/voice/schedules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleId: id, action: "complete" }),
      });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setCallingId(null);
    }
  };

  const handleCancel = async (id: string) => {
    if (!confirm("Are you sure you want to cancel this scheduled call?")) return;
    setCancellingId(id);
    try {
      const res = await fetch(`/api/voice/schedules?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setCancellingId(null);
    }
  };

  const handleDeletePermanent = async (id: string) => {
    if (!confirm("আপনি কি নিশ্চিতভাবে এই শিডিউল রেকর্ডটি স্থায়ীভাবে মুছে ফেলতে চান?")) return;
    setCancellingId(id);
    try {
      const res = await fetch(`/api/voice/schedules?id=${id}&permanent=true`, { method: "DELETE" });
      if (res.ok) {
        router.refresh();
      }
    } finally {
      setCancellingId(null);
    }
  };

  const getModeBadge = (mode: string) => {
    if (mode === "android") {
      return (
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-emerald-100 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
          📱 Android
        </span>
      );
    }
    if (mode === "both") {
      return (
        <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-purple-100 dark:bg-purple-950/60 text-purple-700 dark:text-purple-300">
          ⚡ Both Mode
        </span>
      );
    }
    return (
      <span className="text-[10px] font-semibold px-2 py-0.5 rounded-md bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
        💻 Computer
      </span>
    );
  };

  const getStatusBadge = (status: string, lock: string | null) => {
    const map: Record<string, { bg: string; text: string; label: string }> = {
      scheduled: { bg: "bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300", text: "Scheduled", label: "Scheduled" },
      queued: { bg: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300", text: "Queued", label: "Queued" },
      assigned: { bg: "bg-indigo-50 text-indigo-700 dark:bg-indigo-950/50 dark:text-indigo-300", text: "Assigned", label: "Assigned" },
      initiating: { bg: "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300", text: "Initiating…", label: "Initiating" },
      ringing: { bg: "bg-amber-100 text-amber-800 dark:bg-amber-950/70 dark:text-amber-300", text: "Ringing…", label: "Ringing" },
      connected: { bg: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/70 dark:text-emerald-300", text: "Connected", label: "Connected" },
      ai_active: { bg: "bg-purple-100 text-purple-800 dark:bg-purple-950/70 dark:text-purple-300", text: "Live AI Speaking", label: "Live AI" },
      completed: { bg: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300", text: "Completed", label: "Completed" },
      failed: { bg: "bg-red-50 text-red-700 dark:bg-red-950/50 dark:text-red-300", text: "Failed", label: "Failed" },
      cancelled: { bg: "bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400", text: "Cancelled", label: "Cancelled" },
    };

    const config = map[status] ?? { bg: "bg-neutral-100 text-neutral-700", label: status };

    return (
      <div className="flex items-center gap-1.5">
        <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${config.bg}`}>
          {config.label}
        </span>
        {lock && status === "assigned" && (
          <span className="text-[10px] text-amber-600 dark:text-amber-400" title="Locked by device to prevent dual execution">
            🔒 Locked
          </span>
        )}
      </div>
    );
  };

  return (
    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 shadow-xs space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
          Scheduled Call Queue
        </h3>
        <span className="text-xs text-neutral-500 dark:text-neutral-400">
          {schedules.length} {schedules.length === 1 ? "call" : "calls"} scheduled
        </span>
      </div>

      {schedules.length === 0 ? (
        <div className="text-center py-8 text-neutral-400 dark:text-neutral-500 text-xs italic">
          No upcoming scheduled calls. Use the form above to schedule an automated call.
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                <th className="pb-2 font-medium">Customer / Phone</th>
                <th className="pb-2 font-medium">Scheduled Time</th>
                <th className="pb-2 font-medium">Calling Mode</th>
                <th className="pb-2 font-medium">Assigned Device</th>
                <th className="pb-2 font-medium">Status</th>
                <th className="pb-2 font-medium text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {schedules.map((s) => (
                <tr key={s.id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30">
                  <td className="py-3 font-medium text-neutral-900 dark:text-neutral-100">
                    <div>{s.phoneNumber}</div>
                    {s.customerName && (
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">{s.customerName}</div>
                    )}
                  </td>
                  <td className="py-3 text-neutral-600 dark:text-neutral-300">
                    <div>{new Date(s.scheduledAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</div>
                    {s.repeatInterval !== "none" && (
                      <span className="text-[10px] text-neutral-400 dark:text-neutral-500 capitalize">
                        Repeat: {s.repeatInterval}
                      </span>
                    )}
                  </td>
                  <td className="py-3">{getModeBadge(s.callingMode)}</td>
                  <td className="py-3 text-neutral-600 dark:text-neutral-300">
                    {s.deviceName || "Auto-assign"}
                  </td>
                  <td className="py-3">{getStatusBadge(s.status, s.executionLock)}</td>
                  <td className="py-3 text-right">
                    <div className="flex items-center justify-end gap-2">
                      {["scheduled", "queued"].includes(s.status) && (
                        <>
                          <button
                            onClick={() => handleExecute(s.id)}
                            disabled={callingId === s.id}
                            title="এখনই এই গ্রাহকের কাছে এআই কল শুরু করুন"
                            className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium cursor-pointer shadow-xs transition"
                          >
                            {callingId === s.id ? "কল হচ্ছে…" : "📞 কল করুন"}
                          </button>
                          <button
                            onClick={() => handleCancel(s.id)}
                            disabled={cancellingId === s.id}
                            className="text-xs text-amber-600 hover:text-amber-700 dark:text-amber-400 font-medium cursor-pointer"
                          >
                            {cancellingId === s.id ? "..." : "বাতিল"}
                          </button>
                        </>
                      )}
                      {["assigned", "initiating", "ringing", "connected", "ai_active"].includes(s.status) && (
                        <button
                          onClick={() => handleMarkComplete(s.id)}
                          disabled={callingId === s.id}
                          title="কল সমাপ্ত হিসেবে চিহ্নিত করুন"
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 font-medium cursor-pointer transition"
                        >
                          {callingId === s.id ? "…" : "✅ সমাপ্ত করুন"}
                        </button>
                      )}
                      <button
                        onClick={() => handleDeletePermanent(s.id)}
                        disabled={cancellingId === s.id}
                        title="এই শিডিউলটি স্থায়ীভাবে মুছুন"
                        className="text-xs text-neutral-400 hover:text-red-600 dark:hover:text-red-400 p-1 cursor-pointer transition"
                      >
                        {cancellingId === s.id ? "⏳" : "🗑️"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
