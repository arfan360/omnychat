"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";

interface LatestReq {
  id: string;
  platformKey: string;
  businessDetails: string | null;
  status: "pending" | "approved" | "rejected" | string;
  adminNote: string | null;
  requestedByEmail: string;
  decidedAt: string | null;
  createdAt: string;
}

interface PlatformRow {
  key: string;
  labelBn: string;
  labelEn: string;
  icon: string;
  category: "channel" | "feature" | string;
  descriptionBn: string;
  enabled: boolean;
  note: string | null;
  updatedAt: string | null;
  latestRequest: LatestReq | null;
}

const PLATFORM_LINKS: Record<string, string> = {
  website_chat: "/channels",
  facebook: "/channels",
  whatsapp: "/channels",
  instagram: "/channels",
  telegram: "/channels",
  voice_calling: "/voice",
  broadcast: "/broadcast",
  ecommerce: "/orders",
  sms_accounting: "/sms-accounting",
  ai_agents: "/agents",
};

export default function PermissionsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [workspaceName, setWorkspaceName] = useState("");
  const [platforms, setPlatforms] = useState<PlatformRow[]>([]);
  const [requests, setRequests] = useState<LatestReq[]>([]);

  const [requestingKey, setRequestingKey] = useState<string | null>(null);
  const [detailsText, setDetailsText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadData = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/permissions/request", { cache: "no-store" });
      if (!res.ok) {
        const d = await res.json().catch(() => ({}));
        setError(d.error || "অনুমতির তালিকা লোড করা যায়নি।");
        return;
      }
      const d = await res.json();
      setWorkspaceName(d.workspace?.name || "");
      setPlatforms(d.platforms || []);
      setRequests(d.requests || []);
    } catch {
      setError("নেটওয়ার্ক ত্রুটি। আবার চেষ্টা করুন।");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void loadData(), 0);
    return () => window.clearTimeout(t);
  }, [loadData]);

  const submitRequest = async (platformKey: string) => {
    setSubmitting(true);
    setToast(null);
    try {
      const res = await fetch("/api/permissions/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platformKey,
          businessDetails: detailsText.trim() || undefined,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (res.ok && d.success) {
        setToast({ ok: true, msg: "✅ আপনার অনুমতির অনুরোধ সরাসরি সুপার অ্যাডমিনে পাঠানো হয়েছে!" });
        setRequestingKey(null);
        setDetailsText("");
        await loadData();
      } else {
        setToast({ ok: false, msg: d.error || "অনুরোধ পাঠানো যায়নি।" });
      }
    } catch {
      setToast({ ok: false, msg: "নেটওয়ার্ক সমস্যা।" });
    } finally {
      setSubmitting(false);
    }
  };

  const renderGroup = (title: string, items: PlatformRow[]) => (
    <div className="space-y-3">
      <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
        {title}
      </h2>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
        {items.map((p) => {
          const isPending = !p.enabled && p.latestRequest?.status === "pending";
          const isRejected = !p.enabled && p.latestRequest?.status === "rejected";
          const isOpenForm = requestingKey === p.key;

          return (
            <div
              key={p.key}
              className={`rounded-2xl border p-5 bg-white dark:bg-neutral-900 shadow-xs flex flex-col gap-3 ${
                p.enabled
                  ? "border-emerald-200 dark:border-emerald-800/60"
                  : isPending
                  ? "border-amber-300 dark:border-amber-700/60"
                  : "border-neutral-200 dark:border-neutral-800"
              }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2.5">
                  <span className="text-2xl leading-none mt-0.5">{p.icon}</span>
                  <div>
                    <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">{p.labelBn}</h3>
                    <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 leading-relaxed">
                      {p.descriptionBn}
                    </p>
                  </div>
                </div>
                {p.enabled ? (
                  <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
                    ✓ চালু
                  </span>
                ) : isPending ? (
                  <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 shrink-0 animate-pulse">
                    ⏳ পেন্ডিং
                  </span>
                ) : (
                  <span className="text-[10px] font-bold px-2.5 py-1 rounded-full bg-neutral-100 text-neutral-600 dark:bg-neutral-800 dark:text-neutral-400 shrink-0">
                    🔒 লক করা
                  </span>
                )}
              </div>

              {isRejected && (
                <div className="text-[11px] p-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-red-700 dark:text-red-300">
                  ❌ সর্বশেষ অনুরোধ প্রত্যাখ্যাত হয়েছে{p.latestRequest?.adminNote ? `: ${p.latestRequest.adminNote}` : ""}
                </div>
              )}

              {p.enabled ? (
                <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                  <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium">
                    সুপার অ্যাডমিন কর্তৃক অনুমোদিত
                  </span>
                  <Link
                    href={PLATFORM_LINKS[p.key] || "/channels"}
                    className="px-3 py-1.5 rounded-xl bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-xs font-semibold hover:opacity-90 transition"
                  >
                    ব্যবহার করুন →
                  </Link>
                </div>
              ) : isPending ? (
                <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 text-[11px] text-amber-700 dark:text-amber-300">
                  আপনার অনুরোধটি সুপার অ্যাডমিন রিভিউ করছেন। অনুমোদন পেলেই এই প্ল্যাটফর্ম চালু হয়ে যাবে।
                </div>
              ) : isOpenForm ? (
                <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 space-y-2">
                  <textarea
                    rows={2}
                    placeholder="আপনার পেজ লিংক, ফোন নম্বর বা কেন এই প্ল্যাটফর্মটি দরকার তা লিখুন (ঐচ্ছিক)..."
                    value={detailsText}
                    onChange={(e) => setDetailsText(e.target.value)}
                    className="w-full rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setRequestingKey(null);
                        setDetailsText("");
                      }}
                      className="px-3 py-1.5 rounded-lg text-xs text-neutral-500 hover:bg-neutral-100 dark:hover:bg-neutral-800 cursor-pointer"
                    >
                      বাতিল
                    </button>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => void submitRequest(p.key)}
                      className="px-4 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                    >
                      {submitting ? "পাঠানো হচ্ছে..." : "সুপার অ্যাডমিনে পাঠান"}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="pt-2 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between">
                  <span className="text-[11px] text-neutral-500">চালু করতে অনুমতির অনুরোধ পাঠান</span>
                  <button
                    type="button"
                    onClick={() => {
                      setRequestingKey(p.key);
                      setDetailsText("");
                    }}
                    className="px-3.5 py-1.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer transition"
                  >
                    📩 অনুমতি চান
                  </button>
                </div>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
      <div className="border-b border-slate-200 dark:border-neutral-800 pb-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-neutral-100">
            প্ল্যাটফর্ম অনুমতি
          </h1>
          <p className="text-xs md:text-sm text-slate-500 dark:text-neutral-400 mt-1 leading-relaxed">
            <strong className="text-slate-800 dark:text-neutral-200">{workspaceName || "আপনার দোকান"}</strong> — নতুন প্ল্যাটফর্ম বা ফিচার চালু করতে অনুমতির অনুরোধ পাঠান।
          </p>
        </div>
        <span className="text-[11px] font-semibold px-3 py-1.5 rounded-full bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 self-start">
          ডেটা সম্পূর্ণ সুরক্ষিত ও আলাদা
        </span>
      </div>

      {toast && (
        <div
          className={`p-3.5 rounded-2xl text-xs font-semibold border ${
            toast.ok
              ? "bg-emerald-50 dark:bg-emerald-950/50 border-emerald-300 dark:border-emerald-700 text-emerald-800 dark:text-emerald-200"
              : "bg-red-50 dark:bg-red-950/50 border-red-300 dark:border-red-700 text-red-800 dark:text-red-200"
          }`}
        >
          {toast.msg}
        </div>
      )}

      {error && (
        <div className="p-4 rounded-2xl bg-red-50 dark:bg-red-950/50 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
          ⚠️ {error}
        </div>
      )}

      {loading ? (
        <div className="py-12 text-center text-sm text-neutral-400">লোড হচ্ছে...</div>
      ) : (
        <>
          {renderGroup(
            "চ্যানেল ও মেসেজিং প্ল্যাটফর্ম",
            platforms.filter((p) => p.category === "channel")
          )}
          {renderGroup(
            "উন্নত ফিচার ও অটোমেশন",
            platforms.filter((p) => p.category !== "channel")
          )}

          {/* Request History */}
          {requests.length > 0 && (
            <div className="space-y-3 pt-2">
              <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400">
                আমার অনুরোধের ইতিহাস ({requests.length})
              </h2>
              <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl divide-y divide-neutral-100 dark:divide-neutral-800 overflow-hidden">
                {requests.map((r) => {
                  const p = platforms.find((x) => x.key === r.platformKey);
                  return (
                    <div key={r.id} className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                      <div>
                        <p className="font-semibold text-neutral-900 dark:text-neutral-100">
                          {p?.icon || "🔌"} {p?.labelBn || r.platformKey}
                        </p>
                        {r.businessDetails && (
                          <p className="text-[11px] text-neutral-500 mt-0.5">{r.businessDetails}</p>
                        )}
                        {r.adminNote && (
                          <p className="text-[11px] text-blue-600 dark:text-blue-400 mt-0.5">সুপার অ্যাডমিন নোট: {r.adminNote}</p>
                        )}
                      </div>
                      <span
                        className={`text-[10px] font-bold px-2.5 py-1 rounded-full self-start sm:self-auto ${
                          r.status === "approved"
                            ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                            : r.status === "pending"
                            ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                            : "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                        }`}
                      >
                        {r.status === "approved" ? "অনুমোদিত" : r.status === "pending" ? "পেন্ডিং" : "প্রত্যাখ্যাত"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
