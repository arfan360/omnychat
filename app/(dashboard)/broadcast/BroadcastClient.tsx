"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export function BroadcastClient() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [channel, setChannel] = useState<"sms" | "whatsapp" | "email">("sms");
  const [recipients, setRecipients] = useState("");
  const [message, setMessage] = useState("");
  const [aiPrompt, setAiPrompt] = useState("");
  const [drafting, setDrafting] = useState(false);
  const [sending, setSending] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{ type: "success" | "error"; text: string } | null>(null);

  const recipientCount = recipients
    .split(/[\n,;\s]+/)
    .map((r) => r.trim())
    .filter((r) => r.length > 0).length;

  const handleAiDraft = async () => {
    if (!aiPrompt.trim()) return;
    setDrafting(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/broadcast/ai-draft", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt: aiPrompt.trim(), channel }),
      });
      const data = await res.json();
      if (res.ok && data.draft) {
        setMessage(data.draft);
        setStatusMessage({ type: "success", text: "AI সফলভাবে নোটিশটি তৈরি করেছে!" });
      } else {
        setStatusMessage({ type: "error", text: data.error || "ড্রাফট তৈরিতে সমস্যা হয়েছে।" });
      }
    } catch {
      setStatusMessage({ type: "error", text: "নেটওয়ার্ক এরর। আবার চেষ্টা করুন।" });
    } finally {
      setDrafting(false);
    }
  };

  const handleSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim() || !recipients.trim() || !message.trim()) return;

    setSending(true);
    setStatusMessage(null);
    try {
      const res = await fetch("/api/broadcast/send", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          channel,
          recipients: recipients.trim(),
          message: message.trim(),
        }),
      });
      const data = await res.json();
      if (res.ok) {
        setStatusMessage({
          type: "success",
          text: `সফলভাবে ${data.sent} টি নম্বরে ব্রডকাস্ট পাঠানো হয়েছে!`,
        });
        setName("");
        setRecipients("");
        setMessage("");
        setAiPrompt("");
        router.refresh();
      } else {
        setStatusMessage({ type: "error", text: data.error || "মেসেজ পাঠাতে ব্যর্থ হয়েছে।" });
      }
    } catch {
      setStatusMessage({ type: "error", text: "সার্ভারে যোগাযোগ করা যায়নি।" });
    } finally {
      setSending(false);
    }
  };

  return (
    <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 md:p-6 shadow-xs space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 pb-4 border-b border-neutral-100 dark:border-neutral-800">
        <div>
          <h2 className="text-lg font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
            <span>📢</span>
            <span>New Bulk Broadcast / ক্যাম্পেইন তৈরি করুন</span>
          </h2>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
            একসাথে সকল অভিভাবক বা গ্রাহকদের কাছে নোটিশ, অফার বা ঘোষণা পাঠাতে নম্বর পেস্ট করুন।
          </p>
        </div>
        <div className="flex items-center gap-1.5 p-1 bg-neutral-100 dark:bg-neutral-800 rounded-xl self-start">
          <button
            type="button"
            onClick={() => setChannel("sms")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              channel === "sms"
                ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-xs"
                : "text-neutral-600 dark:text-neutral-400"
            }`}
          >
            📱 SMS
          </button>
          <button
            type="button"
            onClick={() => setChannel("whatsapp")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              channel === "whatsapp"
                ? "bg-white dark:bg-neutral-900 text-emerald-600 dark:text-emerald-400 shadow-xs"
                : "text-neutral-600 dark:text-neutral-400"
            }`}
          >
            💬 WhatsApp
          </button>
          <button
            type="button"
            onClick={() => setChannel("email")}
            className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
              channel === "email"
                ? "bg-white dark:bg-neutral-900 text-purple-600 dark:text-purple-400 shadow-xs"
                : "text-neutral-600 dark:text-neutral-400"
            }`}
          >
            ✉️ Email
          </button>
        </div>
      </div>

      {statusMessage && (
        <div
          className={`p-3 rounded-xl text-xs font-medium flex items-center gap-2 ${
            statusMessage.type === "success"
              ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800"
              : "bg-red-50 text-red-800 dark:bg-red-950/60 dark:text-red-300 border border-red-200 dark:border-red-800"
          }`}
        >
          <span>{statusMessage.type === "success" ? "✓" : "⚠️"}</span>
          <span>{statusMessage.text}</span>
        </div>
      )}

      <form onSubmit={handleSend} className="space-y-4">
        <div>
          <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
            Campaign Name (ক্যাম্পেইনের নাম)
          </label>
          <input
            type="text"
            required
            placeholder="যেমন: রমজানের ছুটির নোটিশ বা স্পেশাল ডিসকাউন্ট"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Recipients ({channel === "email" ? "ইমেইল তালিকা" : "মোবাইল নম্বর তালিকা"})
            </label>
            <span className="text-[11px] font-medium text-neutral-500 dark:text-neutral-400">
              মোট প্রাপক: <strong className="text-blue-600 dark:text-blue-400">{recipientCount}</strong> জন
            </span>
          </div>
          <textarea
            rows={4}
            required
            placeholder={
              channel === "email"
                ? "parent1@example.com\nparent2@example.com, customer@domain.com"
                : "01711000000\n01812000000, 01913000000 (কমা বা নতুন লাইনে পেস্ট করুন)"
            }
            value={recipients}
            onChange={(e) => setRecipients(e.target.value)}
            className="w-full px-3.5 py-2.5 text-xs font-mono rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
          />
        </div>

        {/* AI Message Assistant */}
        <div className="p-4 rounded-xl bg-blue-50/50 dark:bg-blue-950/20 border border-blue-100 dark:border-blue-900/50 space-y-2">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-blue-900 dark:text-blue-200 flex items-center gap-2">
              <svg className="w-4 h-4 text-blue-600 dark:text-blue-400 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" /></svg>
              <span>AI মেসেজ অ্যাসিস্ট্যান্ট (স্বয়ংক্রিয়ভাবে নোটিশ বা বার্তা লিখুন)</span>
            </span>
          </div>
          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              placeholder="কী সংক্রান্ত নোটিশ দিতে চান? যেমন: 'আগামীকাল বিশেষ কারণে মাদ্রাসা বন্ধ থাকবে'"
              value={aiPrompt}
              onChange={(e) => setAiPrompt(e.target.value)}
              className="flex-1 px-3 py-2 text-xs rounded-lg border border-blue-200 dark:border-blue-800/60 bg-white dark:bg-neutral-900 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
            />
            <button
              type="button"
              disabled={drafting || !aiPrompt.trim()}
              onClick={handleAiDraft}
              className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer disabled:opacity-50 shrink-0 transition shadow-xs"
            >
              {drafting ? "AI লিখছে..." : "AI দিয়ে লেখান"}
            </button>
          </div>
        </div>

        <div>
          <div className="flex items-center justify-between mb-1">
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Message Content (বার্তা)
            </label>
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {message.length} অক্ষর
            </span>
          </div>
          <textarea
            rows={4}
            required
            placeholder="আপনার বার্তাটি এখানে লিখুন বা উপরের AI বাটন ব্যবহার করে ড্রাফট করুন..."
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            className="w-full px-3.5 py-2.5 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
          />
        </div>

        <div className="flex items-center justify-between pt-2">
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            🔒 কোনো গোপন খরচ নেই। রিয়েল ক্রেডেনশিয়াল না থাকলেও টেস্ট সিমুলেশন মোডে কাজ করবে।
          </p>
          <button
            type="submit"
            disabled={sending || recipientCount === 0 || !message.trim()}
            className="px-6 py-2.5 text-xs font-bold rounded-xl bg-neutral-900 hover:bg-black dark:bg-white dark:hover:bg-neutral-100 text-white dark:text-neutral-900 cursor-pointer disabled:opacity-50 shadow-md transition"
          >
            {sending ? "পাঠানো হচ্ছে..." : `🚀 ${recipientCount} জনকে এখনই পাঠান`}
          </button>
        </div>
      </form>
    </div>
  );
}
