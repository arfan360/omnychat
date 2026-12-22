"use client";

import { useState, useEffect, useCallback } from "react";

interface RoutingTier {
  provider: string;
  model: string;
}

interface RoutingSummary {
  keyCount: number;
  mode: "none" | "single_key_smart_tier" | "multi_key_auto_ranked";
  tiers: {
    fast: RoutingTier | null;
    balanced: RoutingTier | null;
    power: RoutingTier | null;
  };
}

interface CacheStats {
  cachedWorkspaces: number;
  maxWorkspaces: number;
  ttlMinutes: number;
  currentCached: boolean;
  currentExpiresInSec: number | null;
}

interface PrunePreview {
  cutoffIso: string;
  retentionDays: number;
  scanned: number;
  prunable: number;
  deleted: number;
  protected: number;
}

interface Props {
  canManage: boolean;
}

function fmtSeconds(sec: number | null): string {
  if (sec === null || sec <= 0) return "—";
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return m > 0 ? `${m} মি. ${s} সে.` : `${s} সে.`;
}

export function RoutingAndCacheCard({ canManage }: Props) {
  const [days, setDays] = useState(4);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<"clear" | "prune" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [routing, setRouting] = useState<RoutingSummary | null>(null);
  const [cacheStats, setCacheStats] = useState<CacheStats | null>(null);
  const [preview, setPreview] = useState<PrunePreview | null>(null);

  const loadStatus = useCallback(async (retentionDays: number) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/ai/memory-cleanup?days=${retentionDays}`, { cache: "no-store" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || data.error || "রাউটিং ও ক্যাশ তথ্য লোড করা যায়নি।");
        return;
      }
      setRouting(data.routing ?? null);
      setCacheStats(data.cacheStats ?? null);
      setPreview(data.preview ?? null);
    } catch {
      setError("নেটওয়ার্ক ত্রুটির কারণে তথ্য লোড করা যায়নি।");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadStatus(days);
    }, 0);
    return () => window.clearTimeout(t);
  }, [days, loadStatus]);

  async function handleClearCache() {
    setBusy("clear");
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/ai/memory-cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "clear_cache" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || data.error || "ক্যাশ পরিষ্কার করা যায়নি।");
        return;
      }
      setNotice("ক্যাটালগ ক্যাশ রিসেট হয়েছে। পরের মেসেজেই নতুন দাম ও স্টক লোড হবে।");
      await loadStatus(days);
    } catch {
      setError("নেটওয়ার্ক সমস্যার কারণে ক্যাশ পরিষ্কার করা যায়নি।");
    } finally {
      setBusy(null);
    }
  }

  async function handlePrune() {
    setBusy("prune");
    setNotice(null);
    setError(null);
    try {
      const res = await fetch("/api/ai/memory-cleanup", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "prune", retentionDays: days, dryRun: false }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setError(data.message || data.error || "পুরনো বার্তা পরিষ্কার করা যায়নি।");
        return;
      }
      const deleted = data.result?.deleted ?? 0;
      const kept = data.result?.protected ?? 0;
      setNotice(`${deleted}টি পুরনো সাধারণ বার্তা মুছে ফেলা হয়েছে এবং ${kept}টি গুরুত্বপূর্ণ বার্তা (অর্ডার/TrxID/নম্বর) সুরক্ষিত রাখা হয়েছে।`);
      await loadStatus(days);
    } catch {
      setError("নেটওয়ার্ক সমস্যার কারণে ক্লিনআপ চালানো যায়নি।");
    } finally {
      setBusy(null);
    }
  }

  const modeLabel =
    routing?.mode === "multi_key_auto_ranked"
      ? "মাল্টি-কী অটো-র‍্যাঙ্কিং চালু"
      : routing?.mode === "single_key_smart_tier"
      ? "সিঙ্গেল-কী স্মার্ট টিয়ার চালু"
      : "কোনো ওয়ার্কস্পেস কী যোগ করা হয়নি";

  return (
    <div className="space-y-4">
      {/* Auto Model Routing Overview */}
      <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              স্বয়ংক্রিয় মডেল রাউটিং স্ট্যাটাস
            </h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              সহজ প্রশ্নে দ্রুত/সাশ্রয়ী মডেল, সাধারণ চ্যাটে আপনার বাছাই করা মডেল, এবং অর্ডার/ছবি/কোডিং-এ শক্তিশালী মডেল স্বয়ংক্রিয়ভাবে ব্যবহৃত হয়।
            </p>
          </div>
          {routing && (
            <span
              className={`text-[11px] font-semibold px-2.5 py-1 rounded-full ${
                routing.mode === "none"
                  ? "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-300"
                  : "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300"
              }`}
            >
              {modeLabel}
            </span>
          )}
        </div>

        <div className="p-5">
          {loading ? (
            <p className="text-xs text-slate-500 dark:text-neutral-400">লোড হচ্ছে…</p>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              {(
                [
                  { key: "fast", title: "দ্রুত (Fast)", desc: "ছোট প্রশ্ন ও ভয়েস টার্ন" },
                  { key: "balanced", title: "ভারসাম্যপূর্ণ (Balanced)", desc: "সাধারণ কাস্টমার চ্যাট" },
                  { key: "power", title: "শক্তিশালী (Power)", desc: "ছবি, অর্ডার ক্লোজিং ও কোডিং" },
                ] as const
              ).map((tier) => {
                const picked = routing?.tiers?.[tier.key];
                return (
                  <div
                    key={tier.key}
                    className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 p-3.5"
                  >
                    <p className="text-xs font-bold text-slate-900 dark:text-white">{tier.title}</p>
                    <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">{tier.desc}</p>
                    <p className="text-[11px] font-mono font-semibold text-blue-700 dark:text-blue-400 mt-2 truncate">
                      {picked ? `${picked.provider} · ${picked.model}` : "সিস্টেম ডিফল্ট / কী নেই"}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Catalog Cache TTL & Safe Message Cleanup */}
      <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs">
        <div className="px-5 py-4 border-b border-slate-100 dark:border-neutral-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              ক্যাটালগ ক্যাশ ও নিরাপদ মেমোরি ক্লিনআপ
            </h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              দাম/স্টক আপডেট করলে ক্যাশ নিজেই রিসেট হয়। অর্ডার, TrxID, ফোন নম্বর ও গ্রাহকের স্থায়ী স্মৃতি কখনোই মুছে ফেলা হয় না।
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadStatus(days)}
            disabled={loading}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-800 text-xs font-semibold text-slate-700 dark:text-neutral-300 cursor-pointer disabled:opacity-50"
          >
            রিফ্রেশ
          </button>
        </div>

        <div className="p-5 space-y-4">
          {error && (
            <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 dark:border-red-800/60 dark:bg-red-950/40 dark:text-red-300">
              {error}
            </div>
          )}
          {notice && (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              {notice}
            </div>
          )}

          {/* Cache status row */}
          <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                ইন-মেমোরি প্রোডাক্ট ক্যাটালগ ক্যাশ (TTL: {cacheStats?.ttlMinutes ?? 10} মিনিট)
              </p>
              <p className="text-[11px] text-slate-600 dark:text-neutral-400">
                {cacheStats
                  ? `অবস্থা: ${cacheStats.currentCached ? `ক্যাশে আছে (মেয়াদ বাকি ${fmtSeconds(cacheStats.currentExpiresInSec)})` : "বর্তমানে খালি"} · মোট ক্যাশড স্টোর: ${cacheStats.cachedWorkspaces}/${cacheStats.maxWorkspaces}`
                  : "স্ট্যাটাস লোড হচ্ছে…"}
              </p>
            </div>
            {canManage && (
              <button
                type="button"
                onClick={() => void handleClearCache()}
                disabled={busy !== null}
                className="px-3.5 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-slate-100 dark:hover:bg-neutral-700 text-xs font-semibold text-slate-800 dark:text-neutral-100 cursor-pointer disabled:opacity-50 shrink-0"
              >
                {busy === "clear" ? "রিসেট হচ্ছে…" : "ক্যাশ রিসেট করুন"}
              </button>
            )}
          </div>

          {/* TTL message pruner row */}
          <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  পুরনো সাধারণ বার্তা পরিষ্কার (সুরক্ষিত ক্লিনআপ)
                </p>
                <p className="text-[11px] text-slate-600 dark:text-neutral-400 mt-0.5">
                  নির্দিষ্ট দিনের পুরনো শুধু &quot;হাই&quot;, &quot;দাম কত?&quot;, &quot;ওকে&quot; ধরনের অপ্রয়োজনীয় বার্তা সরায়।
                </p>
              </div>
              <label className="flex items-center gap-2 text-xs font-semibold text-slate-700 dark:text-neutral-300">
                <span>মেয়াদ:</span>
                <select
                  value={days}
                  onChange={(e) => setDays(Number(e.target.value))}
                  className="rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-neutral-100 cursor-pointer"
                >
                  <option value={3}>৩ দিন</option>
                  <option value={4}>৪ দিন</option>
                  <option value={5}>৫ দিন</option>
                  <option value={7}>৭ দিন</option>
                  <option value={14}>১৪ দিন</option>
                </select>
              </label>
            </div>

            {preview && (
              <div className="grid grid-cols-3 gap-2 text-center">
                <div className="rounded-lg bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 p-2.5">
                  <p className="text-sm font-bold text-slate-900 dark:text-white">{preview.scanned}</p>
                  <p className="text-[10px] text-slate-500 dark:text-neutral-400">যাচাইকৃত পুরনো বার্তা</p>
                </div>
                <div className="rounded-lg bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 p-2.5">
                  <p className="text-sm font-bold text-amber-600 dark:text-amber-400">{preview.prunable}</p>
                  <p className="text-[10px] text-slate-500 dark:text-neutral-400">পরিষ্কারযোগ্য</p>
                </div>
                <div className="rounded-lg bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 p-2.5">
                  <p className="text-sm font-bold text-emerald-600 dark:text-emerald-400">{preview.protected}</p>
                  <p className="text-[10px] text-slate-500 dark:text-neutral-400">সুরক্ষিত (মুছবে না)</p>
                </div>
              </div>
            )}

            {canManage && (
              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => void handlePrune()}
                  disabled={busy !== null || !preview || preview.prunable === 0}
                  className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-xs font-semibold cursor-pointer disabled:opacity-50 transition"
                >
                  {busy === "prune"
                    ? "পরিষ্কার হচ্ছে…"
                    : preview && preview.prunable > 0
                    ? `${preview.prunable}টি সাধারণ বার্তা পরিষ্কার করুন`
                    : "পরিষ্কার করার মতো কিছু নেই"}
                </button>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
