"use client";

import { useCallback, useEffect, useState } from "react";

interface FeatureReq {
  id: string;
  workspaceName: string;
  title: string;
  description: string;
  category: string;
  status: string;
  votesCount: number;
  createdAt: string;
}

interface NoticeRow {
  id: string;
  workspaceName: string;
  title: string;
  body: string | null;
  createdAt: string;
}

interface StoreOption {
  id: string;
  name: string;
  status: string;
}

export default function AdminNoticesPanel() {
  const [reqs, setReqs] = useState<FeatureReq[]>([]);
  const [notices, setNotices] = useState<NoticeRow[]>([]);
  const [stores, setStores] = useState<StoreOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  const [target, setTarget] = useState("all");
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [linkUrl, setLinkUrl] = useState("/dashboard");
  const [sending, setSending] = useState(false);

  const [replyNotes, setReplyNotes] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/notices", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setReqs((d.featureRequests || []) as FeatureReq[]);
        setNotices((d.recentNotices || []) as NoticeRow[]);
        setStores((d.stores || []) as StoreOption[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const sendNotice = async (e: React.FormEvent) => {
    e.preventDefault();
    setSending(true);
    setToast(null);
    try {
      const res = await fetch("/api/admin/notices", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          targetWorkspaceId: target,
          title,
          body,
          linkUrl,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setToast({ ok: false, msg: d.error || "নোটিস পাঠানো যায়নি।" });
      else {
        setTitle("");
        setBody("");
        setToast({ ok: true, msg: `✅ ${d.sentCount}টি দোকানে মেসেজ/নোটিফিকেশন পাঠানো হয়েছে!` });
        await load();
      }
    } finally {
      setSending(false);
    }
  };

  const updateFeatureStatus = async (requestId: string, status: "submitted" | "planned" | "in_progress" | "done") => {
    const res = await fetch("/api/admin/notices", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        requestId,
        status,
        replyNote: replyNotes[requestId]?.trim() || undefined,
      }),
    });
    if (res.ok) {
      setToast({ ok: true, msg: `✅ ফিচার রিকোয়েস্ট আপডেট → ${status} (মার্চেন্টকে জানানো হয়েছে!)` });
      await load();
    }
  };

  return (
    <div className="space-y-5 text-xs">
      {toast && (
        <div
          className={`px-4 py-2.5 rounded-xl border font-semibold ${
            toast.ok
              ? "bg-emerald-950/50 border-emerald-700 text-emerald-200"
              : "bg-rose-950/50 border-rose-700 text-rose-200"
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Send Notice / Broadcast to Any or All Stores */}
      <form
        onSubmit={(e) => void sendNotice(e)}
        className="rounded-2xl border border-neutral-800 bg-neutral-900/70 p-5 space-y-3"
      >
        <h2 className="text-sm font-bold text-white">📣 যেকোনো দোকান বা সকল দোকানে সরাসরি মেসেজ/নোটিস পাঠান</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
          <select
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white"
          >
            <option value="all">📢 সকল দোকান ({stores.length})</option>
            {stores.map((s) => (
              <option key={s.id} value={s.id}>
                🏪 {s.name} ({s.status})
              </option>
            ))}
          </select>
          <input
            required
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="শিরোনাম (যেমন: ঈদ রিচার্জ অফার!)"
            className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white"
          />
          <input
            value={linkUrl}
            onChange={(e) => setLinkUrl(e.target.value)}
            placeholder="লিংক (/billing বা /dashboard)"
            className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono"
          />
        </div>
        <textarea
          required
          rows={3}
          value={body}
          onChange={(e) => setBody(e.target.value)}
          placeholder="বিস্তারিত মেসেজ লিখুন — মার্চেন্টের 🔔 নোটিফিকেশন বেলে সাথে সাথে দেখাবে..."
          className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white"
        />
        <button
          type="submit"
          disabled={sending}
          className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer disabled:opacity-50"
        >
          {sending ? "পাঠানো হচ্ছে…" : "📨 নোটিস পাঠান"}
        </button>
      </form>

      {/* Feature Requests from All Stores */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/70 overflow-hidden">
        <div className="px-5 py-3 border-b border-neutral-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">💡 মার্চেন্টদের ফিচার রিকোয়েস্ট ({reqs.length})</h3>
          <button type="button" onClick={() => void load()} className="px-3 py-1 rounded-lg bg-neutral-800 text-neutral-200 cursor-pointer">
            ↻ রিফ্রেশ
          </button>
        </div>
        {loading ? (
          <div className="p-6 text-center text-neutral-500">লোড হচ্ছে…</div>
        ) : reqs.length === 0 ? (
          <div className="p-6 text-center text-neutral-500">এখনো কোনো ফিচার রিকোয়েস্ট আসেনি।</div>
        ) : (
          <div className="divide-y divide-neutral-800">
            {reqs.map((r) => (
              <div key={r.id} className="p-4 space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-white">{r.title}</span>
                    <span className="ml-2 text-neutral-400">({r.workspaceName})</span>
                    <span className="ml-2 px-2 py-0.5 rounded bg-neutral-800 text-neutral-300 text-[10px]">
                      👍 {r.votesCount} · {r.category}
                    </span>
                  </div>
                  <span className="px-2 py-0.5 rounded-full bg-blue-500/20 text-blue-300 text-[10px] font-bold uppercase">
                    {r.status}
                  </span>
                </div>
                <p className="text-neutral-300">{r.description}</p>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    value={replyNotes[r.id] ?? ""}
                    onChange={(e) => setReplyNotes((prev) => ({ ...prev, [r.id]: e.target.value }))}
                    placeholder="উত্তর/মন্তব্য (ঐচ্ছিক)"
                    className="flex-1 min-w-44 px-3 py-1.5 rounded-lg bg-neutral-950 border border-neutral-700 text-white"
                  />
                  {(["planned", "in_progress", "done"] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => void updateFeatureStatus(r.id, st)}
                      className="px-2.5 py-1.5 rounded-lg bg-neutral-800 hover:bg-neutral-700 text-neutral-200 font-semibold cursor-pointer capitalize"
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Recent Sent Notices */}
      {notices.length > 0 && (
        <div className="rounded-2xl border border-neutral-800 bg-neutral-900/70 overflow-hidden">
          <div className="px-5 py-3 border-b border-neutral-800">
            <h3 className="text-sm font-bold text-white">📜 সম্প্রতি পাঠানো নোটিস ({notices.length})</h3>
          </div>
          <div className="divide-y divide-neutral-800 max-h-60 overflow-y-auto">
            {notices.map((n) => (
              <div key={n.id} className="px-5 py-2.5 flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <p className="font-bold text-white truncate">{n.title} <span className="text-neutral-400 font-normal">→ {n.workspaceName}</span></p>
                  <p className="text-[11px] text-neutral-400 truncate">{n.body}</p>
                </div>
                <span className="text-[10px] text-neutral-500 shrink-0">
                  {new Date(n.createdAt).toLocaleString("bn-BD", { dateStyle: "short", timeStyle: "short" })}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
