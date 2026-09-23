"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface RecentCallItem {
  id: string;
  source: "browser" | "phone" | "sip" | "android";
  callingMode: "computer" | "android" | "both";
  deviceName: string | null;
  direction: "inbound" | "outbound";
  status: "connecting" | "active" | "transferring" | "completed" | "failed" | "missed";
  startedAt: string;
  durationSeconds: number | null;
  contactName: string | null;
  phoneNumber: string | null;
}

interface Props {
  calls: RecentCallItem[];
}

interface MessageItem {
  id: string;
  speaker: "customer" | "ai" | "human" | "system";
  transcriptText: string;
  createdAt: string;
}

export default function RecentCallsList({ calls }: Props) {
  const router = useRouter();
  const [selectedCallId, setSelectedCallId] = useState<string | null>(null);
  const [transcript, setTranscript] = useState<MessageItem[]>([]);
  const [loadingTranscript, setLoadingTranscript] = useState(false);

  // Deletion & Storage Management
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [redialingId, setRedialingId] = useState<string | null>(null);
  const [isCleanupOpen, setIsCleanupOpen] = useState(false);
  const [cleanupAction, setCleanupAction] = useState<"calls" | "transcripts" | "schedules" | "all">("calls");
  const [cleaning, setCleaning] = useState(false);
  const [cleanupStatus, setCleanupStatus] = useState("");

  const handleRedialRecent = async (call: RecentCallItem) => {
    if (!call.phoneNumber || call.phoneNumber === "Browser Live Audio") return;
    setRedialingId(call.id);
    try {
      const res = await fetch("/api/voice/schedules", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phoneNumber: call.phoneNumber,
          customerName: call.contactName || undefined,
          callingMode: call.callingMode || "android",
          scheduledAt: new Date().toISOString(),
        }),
      });
      if (res.ok) {
        router.refresh();
      } else {
        const data = await res.json().catch(() => ({}));
        alert(data.error || "আবার কল শিডিউল করতে সমস্যা হয়েছে।");
      }
    } catch {
      alert("নেটওয়ার্ক সমস্যার কারণে কল করা যায়নি।");
    } finally {
      setRedialingId(null);
    }
  };

  const openTranscript = async (callId: string) => {
    setSelectedCallId(callId);
    setLoadingTranscript(true);
    setTranscript([]);

    try {
      const res = await fetch(`/api/voice/calls/${callId}/messages`);
      const data = await res.json();
      if (res.ok && data.messages) {
        setTranscript(data.messages);
      }
    } catch {
      // Failed to load transcript
    } finally {
      setLoadingTranscript(false);
    }
  };

  // Delete Individual Call
  const handleDeleteCall = async (callId: string) => {
    if (!confirm("আপনি কি নিশ্চিতভাবে এই কল রেকর্ডটি মুছে ফেলতে চান? এর সাথে থাকা সমস্ত অডিও ও কথা মুছে যাবে।")) {
      return;
    }

    setDeletingId(callId);
    try {
      const res = await fetch(`/api/voice/calls/${callId}`, {
        method: "DELETE",
      });
      if (res.ok) {
        router.refresh();
      } else {
        alert("কল মুছতে সমস্যা হয়েছে।");
      }
    } catch {
      alert("নেটওয়ার্ক সমস্যার কারণে মোছা যায়নি।");
    } finally {
      setDeletingId(null);
    }
  };

  // Bulk Clean Up Storage
  const handleExecuteCleanup = async () => {
    if (!confirm("সতর্কতা: নির্বাচিত ডেটা স্থায়ীভাবে মুছে ফেলা হবে এবং আর ফেরত পাওয়া যাবে না। আপনি কি নিশ্চিত?")) {
      return;
    }

    setCleaning(true);
    setCleanupStatus("");
    try {
      const res = await fetch("/api/voice/cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ target: cleanupAction }),
      });

      const data = await res.json();
      if (res.ok && data.success) {
        setCleanupStatus(data.message || "✓ সফলভাবে ডেটা মুছে স্টোরেজ খালি করা হয়েছে।");
        setTimeout(() => {
          setIsCleanupOpen(false);
          setCleanupStatus("");
          router.refresh();
        }, 1500);
      } else {
        setCleanupStatus("⚠️ ডেটা মুছতে সমস্যা হয়েছে।");
      }
    } catch {
      setCleanupStatus("⚠️ নেটওয়ার্ক এরর।");
    } finally {
      setCleaning(false);
    }
  };

  const formatDuration = (seconds: number | null) => {
    if (!seconds || seconds <= 0) return "০ সেকেন্ড (0s)";
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    if (mins > 0) {
      return `${mins} মি. ${secs} সে. (${mins}m ${secs}s)`;
    }
    return `${secs} সেকেন্ড (${secs}s)`;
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

  const getStatusBadge = (status: string) => {
    const map: Record<string, { bg: string; label: string }> = {
      completed: { bg: "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300", label: "Completed" },
      active: { bg: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300", label: "Active" },
      connecting: { bg: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300", label: "Connecting" },
      missed: { bg: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300", label: "No Answer" },
      failed: { bg: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300", label: "Failed" },
    };
    const c = map[status] ?? { bg: "bg-neutral-100 text-neutral-700", label: status };
    return <span className={`text-[11px] font-medium px-2 py-0.5 rounded-full ${c.bg}`}>{c.label}</span>;
  };

  return (
    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h3 className="text-base font-semibold text-neutral-900 dark:text-neutral-100">
            Call History & Activity Logs (কলের ইতিহাস ও ট্রানস্ক্রিপ্ট)
          </h3>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            {calls.length} {calls.length === 1 ? "call" : "calls"} recorded · অপ্রয়োজনীয় কল মুছে স্টোরেজ খালি রাখতে পারেন
          </p>
        </div>

        <button
          type="button"
          onClick={() => setIsCleanupOpen(true)}
          className="text-xs font-semibold px-3 py-1.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/70 hover:bg-red-100 dark:bg-red-950/30 text-red-700 dark:text-red-300 transition cursor-pointer flex items-center gap-1.5 self-start sm:self-auto"
        >
          <span>🧹</span>
          <span>স্টোরেজ খালি ও ডেটা মুছুন</span>
        </button>
      </div>

      {calls.length === 0 ? (
        <div className="text-center py-8 text-neutral-400 dark:text-neutral-500 text-xs italic">
          কোনো কল রেকর্ড নেই। ব্রাউজার টেস্ট বা ফোন কলের রেকর্ড এখানে দেখা যাবে।
        </div>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-neutral-200 dark:border-neutral-800 text-neutral-500 dark:text-neutral-400">
                <th className="pb-2 font-medium">মালিক / গ্রাহক ও ফোন নম্বর</th>
                <th className="pb-2 font-medium">কলের সময় ও তারিখ</th>
                <th className="pb-2 font-medium">কতক্ষণ কথা হয়েছে</th>
                <th className="pb-2 font-medium">মোড ও ডিভাইস</th>
                <th className="pb-2 font-medium">স্ট্যাটাস</th>
                <th className="pb-2 font-medium text-right">কথোপকথন ও অ্যাকশন</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
              {calls.map((c) => (
                <tr key={c.id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30">
                  <td className="py-3 font-medium text-neutral-900 dark:text-neutral-100">
                    <div className="flex items-center gap-1.5 font-bold text-sm text-neutral-900 dark:text-neutral-100">
                      <span>👤</span>
                      <span>{c.contactName || (c.source === "browser" ? "ব্রাউজার টেস্ট ইউজার" : "সাধারণ গ্রাহক")}</span>
                    </div>
                    <div className="text-xs text-neutral-600 dark:text-neutral-400 font-mono mt-0.5 flex items-center gap-1">
                      <span>📞</span>
                      <span>{c.phoneNumber || (c.source === "browser" ? "Browser Live Audio" : "Unknown Contact")}</span>
                    </div>
                  </td>
                  <td className="py-3 text-neutral-600 dark:text-neutral-300 text-xs">
                    <div className="font-semibold text-neutral-800 dark:text-neutral-200">
                      {new Date(c.startedAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: true })}
                    </div>
                    <div className="text-[11px] text-neutral-400 dark:text-neutral-500">
                      {new Date(c.startedAt).toLocaleDateString([], { day: "numeric", month: "short", year: "numeric" })}
                    </div>
                  </td>
                  <td className="py-3 font-semibold text-xs text-emerald-600 dark:text-emerald-400">
                    <div className="flex items-center gap-1">
                      <span>⏱️</span>
                      <span>{formatDuration(c.durationSeconds)}</span>
                    </div>
                  </td>
                  <td className="py-3">
                    <div>{getModeBadge(c.callingMode)}</div>
                    <div className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                      {c.deviceName || (c.source === "browser" ? "কম্পিউটার মাইক" : "সিম গেটওয়ে")}
                    </div>
                  </td>
                  <td className="py-3">{getStatusBadge(c.status)}</td>
                  <td className="py-3 text-right">
                    <div className="flex items-center justify-end gap-2 flex-wrap">
                      {c.phoneNumber && c.phoneNumber !== "Browser Live Audio" && c.phoneNumber !== "Unknown Contact" && (
                        <button
                          onClick={() => handleRedialRecent(c)}
                          disabled={redialingId === c.id}
                          title="এই নম্বরে আবার কল শিডিউল করুন"
                          className="text-xs bg-emerald-50 dark:bg-emerald-950/50 hover:bg-emerald-100 dark:hover:bg-emerald-900/60 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 font-medium px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                        >
                          <span>{redialingId === c.id ? "⏳" : "🔄"}</span>
                          <span>{redialingId === c.id ? "যোগ হচ্ছে…" : "আবার কল"}</span>
                        </button>
                      )}
                      <button
                        onClick={() => openTranscript(c.id)}
                        className="text-xs bg-blue-50 dark:bg-blue-950/50 hover:bg-blue-100 dark:hover:bg-blue-900/60 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 font-medium px-2.5 py-1.5 rounded-lg transition flex items-center gap-1 cursor-pointer"
                        title="এই কলের সমস্ত কথা দেখুন"
                      >
                        <span>💬</span>
                        <span>কথার রেকর্ড দেখুন</span>
                      </button>
                      <button
                        onClick={() => handleDeleteCall(c.id)}
                        disabled={deletingId === c.id}
                        title="এই কলটি মুছুন"
                        className="text-xs text-neutral-400 hover:text-red-600 dark:hover:text-red-400 p-1.5 cursor-pointer transition rounded-md hover:bg-neutral-100 dark:hover:bg-neutral-800"
                      >
                        {deletingId === c.id ? "⏳" : "🗑️"}
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Transcript Log Modal */}
      {selectedCallId && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 max-w-lg w-full space-y-4 shadow-xl max-h-[85vh] flex flex-col">
            <div className="flex items-center justify-between pb-2 border-b border-neutral-100 dark:border-neutral-800">
              <h4 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                <span>💬</span>
                <span>কলের কথোপকথন লগ (Spoken Transcript)</span>
              </h4>
              <button
                onClick={() => setSelectedCallId(null)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer text-base"
              >
                ✕
              </button>
            </div>

            {/* Caller Metadata Summary Card */}
            {(() => {
              const activeCall = calls.find((c) => c.id === selectedCallId);
              if (!activeCall) return null;
              return (
                <div className="p-3 bg-neutral-50 dark:bg-neutral-800/60 rounded-xl border border-neutral-200 dark:border-neutral-700/60 grid grid-cols-2 gap-2 text-xs">
                  <div>
                    <span className="text-[10px] text-neutral-400 block">মালিক / গ্রাহক</span>
                    <span className="font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-1 truncate">
                      👤 {activeCall.contactName || "সাধারণ গ্রাহক"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-neutral-400 block">ফোন নম্বর</span>
                    <span className="font-semibold text-neutral-900 dark:text-neutral-100 font-mono flex items-center gap-1 truncate">
                      📞 {activeCall.phoneNumber || "Unknown"}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-neutral-400 block">কথোপকথনের দৈর্ঘ্য</span>
                    <span className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                      ⏱️ {formatDuration(activeCall.durationSeconds)}
                    </span>
                  </div>
                  <div>
                    <span className="text-[10px] text-neutral-400 block">কলের সময় ও তারিখ</span>
                    <span className="font-semibold text-neutral-700 dark:text-neutral-300">
                      🕒 {new Date(activeCall.startedAt).toLocaleString([], { dateStyle: "short", timeStyle: "short" })}
                    </span>
                  </div>
                </div>
              );
            })()}

            <div className="flex-1 overflow-y-auto space-y-2.5 pr-1 text-xs">
              {loadingTranscript ? (
                <p className="text-center py-8 text-neutral-400">কথোপকথন লোড হচ্ছে...</p>
              ) : transcript.length === 0 ? (
                <p className="text-center py-8 text-neutral-400 italic">এই কলে কোনো কথা রেকর্ড হয়নি।</p>
              ) : (
                transcript.map((line) => (
                  <div
                    key={line.id}
                    className={`rounded-xl px-3.5 py-2.5 max-w-[85%] ${
                      line.speaker === "customer"
                        ? "ml-auto bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900"
                        : line.speaker === "ai"
                        ? "bg-purple-50 dark:bg-purple-950/40 text-neutral-900 dark:text-neutral-100 border border-purple-100 dark:border-purple-900/40"
                        : "bg-amber-50 dark:bg-amber-950/30 text-amber-800 dark:text-amber-300 text-[11px]"
                    }`}
                  >
                    <div className="text-[10px] opacity-70 mb-1 capitalize">
                      {line.speaker === "ai" ? "🤖 AI (মালিকের কণ্ঠ)" : line.speaker === "customer" ? "👤 কাস্টমার" : "⚙️ System"}
                    </div>
                    <div>{line.transcriptText}</div>
                  </div>
                ))
              )}
            </div>

            <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex justify-end">
              <button
                onClick={() => setSelectedCallId(null)}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Storage Clean-up Modal */}
      {isCleanupOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-6 max-w-md w-full space-y-4 shadow-2xl">
            <div className="flex items-center justify-between pb-2 border-b border-neutral-100 dark:border-neutral-800">
              <h4 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2 text-red-600">
                <span>🧹</span>
                <span>স্টোরেজ খালি ও বাল্ক ডেটা মুছুন</span>
              </h4>
              <button
                onClick={() => setIsCleanupOpen(false)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 cursor-pointer"
              >
                ✕
              </button>
            </div>

            <p className="text-xs text-neutral-500 leading-relaxed">
              আপনার ক্লাউড স্টোরেজ বাঁচাতে এবং ওয়েবসাইট দ্রুত রাখতে আপনি ইচ্ছামতো পুরানো কল হিস্টোরি ও ট্রানস্ক্রিপ্ট মুছে ফেলতে পারেন।
            </p>

            <div className="space-y-2">
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300 block">
                আপনি কী মুছতে চান?
              </label>

              <div className="space-y-2">
                <label className="flex items-center gap-2 p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800/40 text-xs">
                  <input
                    type="radio"
                    name="cleanupTarget"
                    value="calls"
                    checked={cleanupAction === "calls"}
                    onChange={() => setCleanupAction("calls")}
                    className="accent-red-600"
                  />
                  <div>
                    <span className="font-semibold block text-neutral-900 dark:text-neutral-100">
                      📞 সমস্ত কল হিস্টোরি ও ট্রানস্ক্রিপ্ট মুছুন
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      সকল পুরানো কলের তালিকা এবং রেকর্ডিং মুছে ফেলবে।
                    </span>
                  </div>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800/40 text-xs">
                  <input
                    type="radio"
                    name="cleanupTarget"
                    value="transcripts"
                    checked={cleanupAction === "transcripts"}
                    onChange={() => setCleanupAction("transcripts")}
                    className="accent-red-600"
                  />
                  <div>
                    <span className="font-semibold block text-neutral-900 dark:text-neutral-100">
                      💬 শুধু অডিও ট্রানস্ক্রিপ্ট (কথোপকথন) মুছুন
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      কলের সংখ্যা থাকবে কিন্তু বড় টেক্সট মেসেজগুলো মুছে স্টোরেজ হালকা হবে।
                    </span>
                  </div>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl border border-neutral-200 dark:border-neutral-700 cursor-pointer hover:bg-neutral-50 dark:hover:bg-neutral-800/40 text-xs">
                  <input
                    type="radio"
                    name="cleanupTarget"
                    value="schedules"
                    checked={cleanupAction === "schedules"}
                    onChange={() => setCleanupAction("schedules")}
                    className="accent-red-600"
                  />
                  <div>
                    <span className="font-semibold block text-neutral-900 dark:text-neutral-100">
                      📅 সমস্ত শিডিউল করা কল জব মুছুন
                    </span>
                    <span className="text-[11px] text-neutral-500">
                      কমপ্লিট হওয়া বা বাতিল হওয়া সব শিডিউল মুছে ফেলবে।
                    </span>
                  </div>
                </label>

                <label className="flex items-center gap-2 p-2.5 rounded-xl border border-red-200 dark:border-red-900/60 bg-red-50/40 dark:bg-red-950/20 cursor-pointer text-xs">
                  <input
                    type="radio"
                    name="cleanupTarget"
                    value="all"
                    checked={cleanupAction === "all"}
                    onChange={() => setCleanupAction("all")}
                    className="accent-red-600"
                  />
                  <div>
                    <span className="font-bold block text-red-700 dark:text-red-300">
                      🔥 সম্পূর্ণ ভয়েস ডেটা রিসেট করুন (Complete Reset)
                    </span>
                    <span className="text-[11px] text-red-600/80 dark:text-red-400">
                      কল, মেসেজ ও শিডিউল সব মুছে ০ এ নিয়ে আসবে।
                    </span>
                  </div>
                </label>
              </div>
            </div>

            {cleanupStatus && (
              <p className="text-xs font-bold text-center text-red-600 dark:text-red-400">
                {cleanupStatus}
              </p>
            )}

            <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setIsCleanupOpen(false)}
                className="px-4 py-2 rounded-xl text-xs font-medium text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={handleExecuteCleanup}
                disabled={cleaning}
                className="px-5 py-2 rounded-xl text-xs font-bold bg-red-600 hover:bg-red-700 text-white cursor-pointer shadow-xs disabled:opacity-50 transition"
              >
                {cleaning ? "ক্লিনআপ হচ্ছে..." : "🗑️ নিশ্চিতভাবে মুছুন"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
