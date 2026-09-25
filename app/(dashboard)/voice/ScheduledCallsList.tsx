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

function toLocalInputFormat(isoString: string): string {
  try {
    const d = new Date(isoString);
    if (isNaN(d.getTime())) return "";
    const offset = d.getTimezoneOffset() * 60000;
    const local = new Date(d.getTime() - offset);
    return local.toISOString().slice(0, 16);
  } catch {
    return "";
  }
}

export default function ScheduledCallsList({ schedules }: Props) {
  const router = useRouter();
  const [cancellingId, setCancellingId] = useState<string | null>(null);
  const [callingId, setCallingId] = useState<string | null>(null);
  const [redialingId, setRedialingId] = useState<string | null>(null);

  // Edit Modal State
  const [editingSchedule, setEditingSchedule] = useState<ScheduledCallItem | null>(null);
  const [editPhone, setEditPhone] = useState("");
  const [editCustomerName, setEditCustomerName] = useState("");
  const [editMode, setEditMode] = useState<"computer" | "android" | "both">("android");
  const [editScheduledAt, setEditScheduledAt] = useState("");
  const [editInstructions, setEditInstructions] = useState("");
  const [editReactivate, setEditReactivate] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [editError, setEditError] = useState("");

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

  // Instant Redial: Queues a new call for the same contact right now without retyping
  const handleRedial = async (schedule: ScheduledCallItem) => {
    setRedialingId(schedule.id);
    try {
      const res = await fetch("/api/voice/schedules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ scheduleId: schedule.id, action: "redial" }),
      });
      if (res.ok) {
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "আবার কল শিডিউল করতে সমস্যা হয়েছে।");
      }
    } catch {
      alert("নেটওয়ার্ক সমস্যার কারণে কল শিডিউল করা যায়নি।");
    } finally {
      setRedialingId(null);
    }
  };

  const handleCancel = async (id: string) => {
    if (!confirm("আপনি কি এই শিডিউল করা কলটি বাতিল করতে চান?")) return;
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

  const openEditModal = (schedule: ScheduledCallItem) => {
    setEditingSchedule(schedule);
    setEditPhone(schedule.phoneNumber);
    setEditCustomerName(schedule.customerName || "");
    setEditMode(schedule.callingMode || "android");
    setEditInstructions(schedule.customInstructions || "");
    setEditScheduledAt(toLocalInputFormat(schedule.scheduledAt));
    setEditReactivate(["completed", "failed", "cancelled", "no_answer", "busy"].includes(schedule.status));
    setEditError("");
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingSchedule) return;
    if (!editPhone.trim()) {
      setEditError("দয়া করে গ্রাহকের ফোন নম্বর লিখুন।");
      return;
    }

    setSavingEdit(true);
    setEditError("");
    try {
      const res = await fetch("/api/voice/schedules", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          scheduleId: editingSchedule.id,
          action: "update",
          phoneNumber: editPhone.trim(),
          customerName: editCustomerName.trim() || null,
          callingMode: editMode,
          scheduledAt: editScheduledAt ? new Date(editScheduledAt).toISOString() : undefined,
          customInstructions: editInstructions.trim() || null,
          status: editReactivate ? "scheduled" : undefined,
        }),
      });

      if (res.ok) {
        setEditingSchedule(null);
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        setEditError(data.error || "সংরক্ষণ করতে সমস্যা হয়েছে।");
      }
    } catch {
      setEditError("নেটওয়ার্ক সমস্যার কারণে সংরক্ষণ করা যায়নি।");
    } finally {
      setSavingEdit(false);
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
      no_answer: { bg: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300", text: "No Answer", label: "No Answer" },
      busy: { bg: "bg-amber-50 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300", text: "Busy", label: "Busy" },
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
                <th className="pb-2 pr-4 font-medium">Customer / Phone</th>
                <th className="pb-2 pr-4 font-medium">Scheduled Time</th>
                <th className="pb-2 pr-4 font-medium">Calling Mode</th>
                <th className="pb-2 pr-4 font-medium">Assigned Device</th>
                <th className="pb-2 pr-4 font-medium">Status</th>
                <th className="pb-2 font-medium text-right min-w-[210px]">Actions (অ্যাকশন)</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {schedules.map((s) => (
                <tr key={s.id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30">
                  <td className="py-3 pr-4 font-medium text-neutral-900 dark:text-neutral-100">
                    <div className="font-mono">{s.phoneNumber}</div>
                    {s.customerName && (
                      <div className="text-[11px] text-neutral-500 dark:text-neutral-400">{s.customerName}</div>
                    )}
                  </td>
                  <td className="py-3 pr-4 text-neutral-600 dark:text-neutral-300">
                    <div>{new Date(s.scheduledAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}</div>
                    {s.repeatInterval !== "none" && (
                      <span className="text-[10px] text-neutral-400 dark:text-neutral-500 capitalize">
                        Repeat: {s.repeatInterval}
                      </span>
                    )}
                  </td>
                  <td className="py-3 pr-4">{getModeBadge(s.callingMode)}</td>
                  <td className="py-3 pr-4 text-neutral-600 dark:text-neutral-300">
                    {s.deviceName || "Auto-assign"}
                  </td>
                  <td className="py-3 pr-4">{getStatusBadge(s.status, s.executionLock)}</td>
                  <td className="py-3 text-right">
                    <div className="flex items-center justify-end gap-1.5 flex-wrap">
                      {/* 1. Scheduled / Queued Call Actions */}
                      {["scheduled", "queued"].includes(s.status) && (
                        <>
                          <button
                            onClick={() => handleExecute(s.id)}
                            disabled={callingId === s.id}
                            title="এখনই এই গ্রাহকের কাছে এআই কল শুরু করুন"
                            className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium cursor-pointer shadow-xs transition disabled:opacity-50"
                          >
                            <span>📞</span>
                            <span>{callingId === s.id ? "কল হচ্ছে…" : "কল করুন"}</span>
                          </button>
                          <button
                            onClick={() => openEditModal(s)}
                            title="শিডিউল এডিট করুন"
                            className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 font-medium cursor-pointer transition border border-neutral-200 dark:border-neutral-700"
                          >
                            <span>✏️</span>
                            <span>এডিট</span>
                          </button>
                          <button
                            onClick={() => handleCancel(s.id)}
                            disabled={cancellingId === s.id}
                            title="শিডিউলটি বাতিল করুন"
                            className="text-xs text-amber-600 hover:text-amber-700 dark:text-amber-400 font-medium cursor-pointer px-1 py-1"
                          >
                            {cancellingId === s.id ? "..." : "বাতিল"}
                          </button>
                        </>
                      )}

                      {/* 2. In-Progress Call Actions */}
                      {["assigned", "initiating", "ringing", "connected", "ai_active"].includes(s.status) && (
                        <button
                          onClick={() => handleMarkComplete(s.id)}
                          disabled={callingId === s.id}
                          title="কল সমাপ্ত হিসেবে চিহ্নিত করুন"
                          className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-emerald-100 hover:bg-emerald-200 dark:bg-emerald-950/50 dark:hover:bg-emerald-900/50 text-emerald-800 dark:text-emerald-300 font-medium cursor-pointer transition"
                        >
                          <span>{callingId === s.id ? "…" : "✅ সমাপ্ত করুন"}</span>
                        </button>
                      )}

                      {/* 3. Completed / Failed / Cancelled -> Prominent REDIAL (আবার কল) + EDIT */}
                      {["completed", "failed", "cancelled", "no_answer", "busy"].includes(s.status) && (
                        <>
                          <button
                            onClick={() => handleRedial(s)}
                            disabled={redialingId === s.id}
                            title="এক ক্লিকে এই নম্বরে আবারও কল করুন (নম্বর টাইপ করতে হবে না)"
                            className="inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-medium cursor-pointer shadow-xs transition disabled:opacity-50"
                          >
                            <span>{redialingId === s.id ? "⏳" : "🔄"}</span>
                            <span>{redialingId === s.id ? "কল হচ্ছে…" : "আবার কল করুন"}</span>
                          </button>
                          <button
                            onClick={() => openEditModal(s)}
                            title="শিডিউল এডিট করুন বা সময় পরিবর্তন করুন"
                            className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg bg-neutral-100 hover:bg-neutral-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-neutral-700 dark:text-neutral-200 font-medium cursor-pointer transition border border-neutral-200 dark:border-neutral-700"
                          >
                            <span>✏️</span>
                            <span>এডিট</span>
                          </button>
                        </>
                      )}

                      {/* 4. Delete Permanent Button */}
                      <button
                        onClick={() => handleDeletePermanent(s.id)}
                        disabled={cancellingId === s.id}
                        title="এই শিডিউলটি স্থায়ীভাবে মুছুন (Delete)"
                        className="inline-flex items-center gap-1 text-xs px-2 py-1 rounded-lg text-neutral-500 hover:text-red-600 dark:text-neutral-400 dark:hover:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 border border-neutral-200 dark:border-neutral-800 transition cursor-pointer"
                      >
                        <span>{cancellingId === s.id ? "⏳" : "🗑️"}</span>
                        <span className="hidden sm:inline">মুছুন</span>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Edit Scheduled Call Modal */}
      {editingSchedule && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 max-w-lg w-full space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-2 border-b border-neutral-100 dark:border-neutral-800">
              <h4 className="text-base font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                <span>✏️</span>
                <span>কল শিডিউল এডিট করুন (Edit Schedule)</span>
              </h4>
              <button
                type="button"
                onClick={() => setEditingSchedule(null)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer text-lg font-bold"
              >
                ✕
              </button>
            </div>

            <form onSubmit={handleSaveEdit} className="space-y-4 text-xs">
              {/* Phone Number */}
              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  📞 গ্রাহকের ফোন নম্বর (Customer Phone Number) *
                </label>
                <input
                  type="text"
                  value={editPhone}
                  onChange={(e) => setEditPhone(e.target.value)}
                  placeholder="01XXXXXXXXX"
                  required
                  className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 text-xs font-mono focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Customer Name */}
              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  👤 গ্রাহকের নাম (Customer Name)
                </label>
                <input
                  type="text"
                  value={editCustomerName}
                  onChange={(e) => setEditCustomerName(e.target.value)}
                  placeholder="e.g. করিম ভাই / রহিম সাহেব"
                  className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 text-xs focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Calling Mode */}
              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  🌐 কলিং মোড (Calling Mode)
                </label>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => setEditMode("android")}
                    className={`py-2 px-3 rounded-xl border text-center font-medium transition cursor-pointer ${
                      editMode === "android"
                        ? "border-emerald-600 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300"
                        : "border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300"
                    }`}
                  >
                    📱 Android (সিম)
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditMode("computer")}
                    className={`py-2 px-3 rounded-xl border text-center font-medium transition cursor-pointer ${
                      editMode === "computer"
                        ? "border-blue-600 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300"
                        : "border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300"
                    }`}
                  >
                    💻 Computer
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditMode("both")}
                    className={`py-2 px-3 rounded-xl border text-center font-medium transition cursor-pointer ${
                      editMode === "both"
                        ? "border-purple-600 bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300"
                        : "border-neutral-200 dark:border-neutral-700 hover:bg-neutral-50 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300"
                    }`}
                  >
                    ⚡ Both Mode
                  </button>
                </div>
              </div>

              {/* Scheduled Date & Time */}
              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="font-semibold text-neutral-700 dark:text-neutral-300">
                    🕒 কলের সময় (Scheduled Time)
                  </label>
                  <button
                    type="button"
                    onClick={() => setEditScheduledAt(toLocalInputFormat(new Date().toISOString()))}
                    className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer flex items-center gap-1"
                  >
                    <span>⚡ এখনই (Now)</span>
                  </button>
                </div>
                <input
                  type="datetime-local"
                  value={editScheduledAt}
                  onChange={(e) => setEditScheduledAt(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 text-xs focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Custom Instructions */}
              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">
                  🎯 AI এর কথা বা নির্দিষ্ট উদ্দেশ্য (AI Goal / Instructions)
                </label>
                <textarea
                  value={editInstructions}
                  onChange={(e) => setEditInstructions(e.target.value)}
                  rows={3}
                  placeholder="গ্রাহকের সাথে কী বিষয়ে কথা বলতে হবে..."
                  className="w-full px-3 py-2 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 text-xs focus:outline-hidden focus:ring-2 focus:ring-emerald-500"
                />
              </div>

              {/* Status Reactivate Option */}
              {["completed", "failed", "cancelled", "no_answer", "busy"].includes(editingSchedule.status) && (
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40">
                  <label className="flex items-center gap-2 cursor-pointer font-medium text-amber-800 dark:text-amber-300">
                    <input
                      type="checkbox"
                      checked={editReactivate}
                      onChange={(e) => setEditReactivate(e.target.checked)}
                      className="accent-emerald-600 rounded"
                    />
                    <span>🔄 এই কলটি আবার সক্রিয় করুন (Re-activate as Scheduled)</span>
                  </label>
                  <p className="text-[11px] text-amber-700/80 dark:text-amber-400 mt-1 pl-5">
                    এটি টিক দিলে কলটির স্ট্যাটাস আবার &apos;Scheduled&apos; হয়ে যাবে এবং নির্ধারিত সময়ে স্বয়ংক্রিয়ভাবে কল যাবে।
                  </p>
                </div>
              )}

              {editError && (
                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 font-medium">
                  {editError}
                </div>
              )}

              <div className="pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditingSchedule(null)}
                  className="px-4 py-2 rounded-xl text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 font-medium cursor-pointer transition"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={savingEdit}
                  className="px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer transition shadow-xs disabled:opacity-50 flex items-center gap-1.5"
                >
                  {savingEdit ? (
                    <>
                      <span>⏳</span>
                      <span>সংরক্ষণ হচ্ছে…</span>
                    </>
                  ) : (
                    <>
                      <span>💾</span>
                      <span>পরিবর্তন সংরক্ষণ করুন</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
