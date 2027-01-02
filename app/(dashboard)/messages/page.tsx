"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useLocale } from "@/app/providers";
import { getNotificationIcon, OPEN_NOTIFICATIONS_EVENT, safeInternalUrl } from "@/lib/notifications/prefs";

interface InboxMessageRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

type MsgFilter = "all" | "replies" | "payments" | "approvals" | "sent";

export default function MessagesInboxPage() {
  const { locale } = useLocale();
  const isBn = locale === "bn";

  const [messages, setMessages] = useState<InboxMessageRow[]>([]);
  const [workspaceName, setWorkspaceName] = useState("");
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState<MsgFilter>("all");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [sending, setSending] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; msg: string } | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/messages", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setMessages((d.messages || []) as InboxMessageRow[]);
        setWorkspaceName(d.workspaceName || "");
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const sendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (body.trim().length < 2) return;
    setSending(true);
    setFeedback(null);
    try {
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          subject: subject.trim() || undefined,
          body: body.trim(),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFeedback({ ok: false, msg: d.error || (isBn ? "বার্তা পাঠানো যায়নি।" : "Failed to send.") });
      } else {
        setSubject("");
        setBody("");
        setFeedback({
          ok: true,
          msg: isBn
            ? "✅ আপনার বার্তা অ্যাডমিনের কাছে পৌঁছেছে ও পুশ অ্যালার্ট পাঠানো হয়েছে!"
            : "✅ Your message has been sent to Admin!",
        });
        await load();
      }
    } finally {
      setSending(false);
    }
  };

  const markRead = async (id: string) => {
    setMessages((prev) => prev.map((m) => (m.id === id ? { ...m, isRead: true } : m)));
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, isRead: true }),
    }).catch(() => {});
  };

  const deleteMsg = async (id: string) => {
    setMessages((prev) => prev.filter((m) => m.id !== id));
    await fetch("/api/messages", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => {});
  };

  const filtered = useMemo(() => {
    return messages.filter((m) => {
      if (filter === "replies") return m.type === "admin_reply" || m.type === "admin_notice";
      if (filter === "payments") return m.type.startsWith("payment_");
      if (filter === "approvals")
        return m.type.startsWith("workspace_") || m.type.startsWith("permission_");
      if (filter === "sent") return m.type === "sent_message";
      return true;
    });
  }, [messages, filter]);

  const unreadCount = useMemo(
    () => messages.filter((m) => !m.isRead && m.type !== "sent_message").length,
    [messages]
  );

  return (
    <div className="max-w-4xl mx-auto p-4 sm:p-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
            <span>💬 {isBn ? "বার্তা ইনবক্স" : "Messages Inbox"}</span>
            {unreadCount > 0 && (
              <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-xs font-bold">
                {unreadCount} {isBn ? "নতুন" : "new"}
              </span>
            )}
          </h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
            {isBn
              ? `${workspaceName ? workspaceName + " — " : ""}অ্যাডমিনের উত্তর, পেমেন্ট ও অনুমোদনের বার্তা এবং আপনার পাঠানো মেসেজ।`
              : "Admin replies, payment & approval notes, notices, and your sent messages."}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() =>
              window.dispatchEvent(new CustomEvent(OPEN_NOTIFICATIONS_EVENT, { detail: { tab: "setup" } }))
            }
            className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
          >
            🔔 {isBn ? "পুশ সেটিংস" : "Push Setup"}
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-semibold text-slate-700 dark:text-neutral-200 cursor-pointer"
          >
            ↻ {isBn ? "রিফ্রেশ" : "Refresh"}
          </button>
        </div>
      </div>

      {/* Compose Box */}
      <form
        onSubmit={(e) => void sendMessage(e)}
        className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 sm:p-5 space-y-3 shadow-xs"
      >
        <h2 className="text-sm font-bold text-slate-900 dark:text-white">
          ✍️ {isBn ? "অ্যাডমিনকে সরাসরি বার্তা পাঠান" : "Send a Message to Admin"}
        </h2>
        <input
          value={subject}
          onChange={(e) => setSubject(e.target.value)}
          placeholder={isBn ? "বিষয় (যেমন: পেমেন্ট যাচাই / নতুন সহায়তা)" : "Subject (optional)"}
          className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-xs text-slate-900 dark:text-white"
        />
        <textarea
          required
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder={
            isBn
              ? "আপনার প্রশ্ন, অভিযোগ, পেমেন্ট তথ্য বা অনুরোধ লিখুন — অ্যাডমিন সাথে সাথে পুশ নোটিফিকেশন পাবেন..."
              : "Write your question, issue, or request..."
          }
          className="w-full px-3.5 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-xs text-slate-900 dark:text-white"
        />
        {feedback && (
          <p
            className={`text-xs px-3 py-2 rounded-xl border font-medium ${
              feedback.ok
                ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
            }`}
          >
            {feedback.msg}
          </p>
        )}
        <div className="flex justify-end">
          <button
            type="submit"
            disabled={sending || body.trim().length < 2}
            className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
          >
            {sending ? (isBn ? "পাঠানো হচ্ছে…" : "Sending…") : isBn ? "📨 বার্তা পাঠান" : "📨 Send Message"}
          </button>
        </div>
      </form>

      {/* Filter Chips */}
      <div className="flex flex-wrap gap-1.5">
        {([
          { id: "all", label: isBn ? `সব (${messages.length})` : `All (${messages.length})` },
          { id: "replies", label: isBn ? "💬 অ্যাডমিন উত্তর ও নোটিস" : "💬 Admin Replies" },
          { id: "payments", label: isBn ? "💰 পেমেন্ট বার্তা" : "💰 Payments" },
          { id: "approvals", label: isBn ? "✅ অনুমোদন ও অ্যাকাউন্ট" : "✅ Approvals" },
          { id: "sent", label: isBn ? "📤 আমার পাঠানো" : "📤 Sent" },
        ] as Array<{ id: MsgFilter; label: string }>).map((chip) => (
          <button
            key={chip.id}
            type="button"
            onClick={() => setFilter(chip.id)}
            className={`px-3 py-1.5 rounded-full text-xs font-bold border cursor-pointer transition ${
              filter === chip.id
                ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                : "bg-white dark:bg-neutral-900 text-slate-600 dark:text-neutral-300 border-slate-200 dark:border-neutral-700"
            }`}
          >
            {chip.label}
          </button>
        ))}
      </div>

      {/* Messages List */}
      <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs">
        {loading && messages.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            {isBn ? "লোড হচ্ছে…" : "Loading…"}
          </div>
        ) : filtered.length === 0 ? (
          <div className="p-10 text-center text-xs text-slate-400">
            {isBn ? "কোনো বার্তা এখনো আসেনি।" : "No messages yet."}
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-neutral-800">
            {filtered.map((m) => {
              const isSent = m.type === "sent_message";
              return (
                <div
                  key={m.id}
                  className={`p-4 space-y-2 text-xs ${
                    isSent
                      ? "bg-slate-50/70 dark:bg-neutral-950/50"
                      : m.isRead
                      ? ""
                      : "bg-blue-50/70 dark:bg-blue-950/25"
                  }`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex items-start gap-2 min-w-0">
                      <span className="text-lg shrink-0">{getNotificationIcon(m.type)}</span>
                      <div className="min-w-0">
                        <p className="font-bold text-slate-900 dark:text-white">{m.title}</p>
                        <p className="text-[10px] text-slate-400 mt-0.5">
                          {new Date(m.createdAt).toLocaleString(isBn ? "bn-BD" : "en-US", {
                            dateStyle: "medium",
                            timeStyle: "short",
                          })}
                          {isSent && (isBn ? " · আপনি পাঠিয়েছেন" : " · Sent by you")}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      {!m.isRead && !isSent && (
                        <button
                          type="button"
                          onClick={() => void markRead(m.id)}
                          className="px-2 py-0.5 rounded-lg bg-blue-100 dark:bg-blue-900/50 text-blue-700 dark:text-blue-300 text-[10px] font-bold cursor-pointer"
                        >
                          {isBn ? "পঠিত" : "Mark read"}
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => void deleteMsg(m.id)}
                        aria-label="Delete"
                        className="text-rose-500 hover:text-rose-700 text-xs cursor-pointer px-1"
                      >
                        🗑️
                      </button>
                    </div>
                  </div>
                  {m.body && (
                    <p className="text-slate-700 dark:text-neutral-200 whitespace-pre-wrap pl-7 leading-relaxed">
                      {m.body}
                    </p>
                  )}
                  {m.linkUrl && m.linkUrl !== "/messages" && (
                    <div className="pl-7">
                      <Link
                        href={safeInternalUrl(m.linkUrl, "/dashboard")}
                        className="text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                      >
                        {isBn ? "সংশ্লিষ্ট পেজ দেখুন →" : "Open related page →"}
                      </Link>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
