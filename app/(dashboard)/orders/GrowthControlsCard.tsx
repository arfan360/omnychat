"use client";

import { useState, useEffect, useCallback } from "react";
import Link from "next/link";

interface RiskConfig {
  partialCodEnabled: boolean;
  advanceAmountBdt: number;
  advancePaymentNumber: string;
  advanceMethodLabel: string;
  autoVoiceConfirmMediumRisk: boolean;
  autoReviewOnDelivery: boolean;
  autoReviewRequireApproval?: boolean;
  autoCourierNotifyInTransit?: boolean;
  lowStockThreshold: number;
}

interface CapiSummary {
  configured: boolean;
  enabled: boolean;
  pixelId: string;
  testEventCode: string;
  lastError: string | null;
}

interface LowStockInfo {
  threshold: number;
  items: Array<{ id: string; name: string; stockQuantity: number }>;
}

/**
 * Clean, minimal, low-text collapsible growth controls bar for `/orders`:
 *   1. Partial COD + Auto Voice Confirm rules
 *   2. Clean Meta CAPI (fires ONLY on Delivered orders)
 *   3. Auto-Review & Low-Stock alert badge
 */
export default function GrowthControlsCard() {
  const [open, setOpen] = useState(false);
  const [risk, setRisk] = useState<RiskConfig | null>(null);
  const [capi, setCapi] = useState<CapiSummary | null>(null);
  const [lowStock, setLowStock] = useState<LowStockInfo>({ threshold: 5, items: [] });

  const [pixelId, setPixelId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [testCode, setTestCode] = useState("");
  const [capiEnabled, setCapiEnabled] = useState(true);

  const [saving, setSaving] = useState<"risk" | "capi" | "sync" | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; text: string } | null>(null);

  const applyData = useCallback((json: { riskConfig?: RiskConfig; capi?: CapiSummary; lowStock?: LowStockInfo }) => {
    if (json.riskConfig) setRisk(json.riskConfig);
    if (json.capi) {
      setCapi(json.capi);
      setPixelId(json.capi.pixelId || "");
      setTestCode(json.capi.testEventCode || "");
      setCapiEnabled(json.capi.enabled);
    }
    if (json.lowStock) setLowStock(json.lowStock);
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/orders/growth-controls", { cache: "no-store" })
      .then(async (res) => {
        if (!res.ok || cancelled) return;
        const json = await res.json();
        if (!cancelled) applyData(json);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [applyData]);

  const saveRisk = async () => {
    if (!risk) return;
    setSaving("risk");
    setToast(null);
    try {
      const res = await fetch("/api/orders/growth-controls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section: "risk",
          partialCodEnabled: risk.partialCodEnabled,
          advanceAmountBdt: Number(risk.advanceAmountBdt),
          advancePaymentNumber: risk.advancePaymentNumber,
          advanceMethodLabel: risk.advanceMethodLabel,
          autoVoiceConfirmMediumRisk: risk.autoVoiceConfirmMediumRisk,
          autoReviewOnDelivery: risk.autoReviewOnDelivery,
          autoReviewRequireApproval: risk.autoReviewRequireApproval ?? true,
          autoCourierNotifyInTransit: risk.autoCourierNotifyInTransit ?? true,
          lowStockThreshold: Number(risk.lowStockThreshold),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        if (json.riskConfig) setRisk(json.riskConfig);
        setToast({ ok: true, text: "সেভ হয়েছে ✓" });
      } else {
        setToast({ ok: false, text: json.message || "সেভ ব্যর্থ" });
      }
    } finally {
      setSaving(null);
    }
  };

  const saveCapi = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!pixelId.trim() || (!capi?.configured && !accessToken.trim())) return;
    setSaving("capi");
    setToast(null);
    try {
      const res = await fetch("/api/orders/growth-controls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          section: "capi",
          pixelId: pixelId.trim(),
          ...(accessToken.trim() ? { accessToken: accessToken.trim() } : {}),
          testEventCode: testCode.trim() || undefined,
          enabled: capiEnabled,
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (res.ok) {
        if (json.capi) setCapi(json.capi);
        setAccessToken("");
        setToast({ ok: true, text: "Meta CAPI সেভ হয়েছে ✓" });
      } else {
        setToast({ ok: false, text: json.message || "সেভ ব্যর্থ" });
      }
    } finally {
      setSaving(null);
    }
  };

  const syncCourier = async () => {
    setSaving("sync");
    setToast(null);
    try {
      const res = await fetch("/api/orders/sync-courier-updates", { method: "POST" });
      const json = await res.json().catch(() => ({}));
      if (json.skipped) {
        setToast({ ok: false, text: json.message || "Steadfast API সংযুক্ত নয়।" });
      } else if (res.ok) {
        setToast({
          ok: true,
          text: `সিঙ্ক সম্পন্ন: ${json.checked} যাচাই, ${json.updated} আপডেট, ${json.notified} মেসেজ, ${json.reviewsQueued} রিভিউ অনুমোদনে পাঠানো হয়েছে।`,
        });
      } else {
        setToast({ ok: false, text: json.error || "কুরিয়ার সিঙ্ক ব্যর্থ।" });
      }
    } finally {
      setSaving(null);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
      {/* Compact 1-Line Summary Bar */}
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        className="w-full px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-left hover:bg-slate-50 dark:hover:bg-neutral-800/60 transition cursor-pointer"
      >
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <span className="font-bold text-slate-900 dark:text-white">⚡ স্মার্ট প্রোটেকশন ও গ্রোথ</span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${risk?.partialCodEnabled ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300" : "bg-slate-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400"}`}>
            Partial COD {risk?.partialCodEnabled ? `৳${risk.advanceAmountBdt}` : "বন্ধ"}
          </span>
          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${capi?.configured && capi.enabled ? "bg-blue-100 text-blue-800 dark:bg-blue-950 dark:text-blue-300" : "bg-slate-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400"}`}>
            Meta CAPI {capi?.configured && capi.enabled ? "চালু" : "অসংযুক্ত"}
          </span>
          {lowStock.items.length > 0 && (
            <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">
              লো-স্টক: {lowStock.items.length}
            </span>
          )}
        </div>
        <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">
          {open ? "বন্ধ ▲" : "সেটিংস ▼"}
        </span>
      </button>

      {open && risk && (
        <div className="p-4 pt-3 border-t border-slate-100 dark:border-neutral-800 space-y-3">
          {toast && (
            <div className={`px-3 py-1.5 rounded-lg text-xs font-semibold ${toast.ok ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300" : "bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300"}`}>
              {toast.text}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-3">
            {/* 1. Partial COD & Voice Confirm */}
            <div className="rounded-xl border border-slate-200 dark:border-neutral-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-900 dark:text-white">🛡️ Partial COD রুল</p>
                <input
                  type="checkbox"
                  checked={risk.partialCodEnabled}
                  onChange={(e) => setRisk({ ...risk, partialCodEnabled: e.target.checked })}
                  className="accent-emerald-600 w-4 h-4 cursor-pointer"
                />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <input
                  type="number"
                  value={risk.advanceAmountBdt}
                  onChange={(e) => setRisk({ ...risk, advanceAmountBdt: Number(e.target.value) })}
                  placeholder="অগ্রিম (৳)"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-xs"
                />
                <input
                  type="text"
                  value={risk.advancePaymentNumber}
                  onChange={(e) => setRisk({ ...risk, advancePaymentNumber: e.target.value })}
                  placeholder="bKash/Nagad নম্বর"
                  className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-xs font-mono"
                />
              </div>
              <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={risk.autoVoiceConfirmMediumRisk}
                  onChange={(e) => setRisk({ ...risk, autoVoiceConfirmMediumRisk: e.target.checked })}
                  className="accent-blue-600"
                />
                মিডিয়াম রিস্কে AI ভয়েস কনফার্ম
              </label>
              <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={risk.autoCourierNotifyInTransit ?? true}
                  onChange={(e) => setRisk({ ...risk, autoCourierNotifyInTransit: e.target.checked })}
                  className="accent-blue-600"
                />
                🚚 কুরিয়ারে গেলে অটো ট্র্যাকিং মেসেজ
              </label>
              <label className="flex items-center gap-2 text-[11px] text-slate-600 dark:text-neutral-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={risk.autoReviewOnDelivery}
                  onChange={(e) => setRisk({ ...risk, autoReviewOnDelivery: e.target.checked })}
                  className="accent-emerald-600"
                />
                ⭐ ডেলিভার্ড হলে রিভিউ মেসেজ
              </label>
              {risk.autoReviewOnDelivery && (
                <label className="flex items-center gap-2 text-[11px] pl-4 text-slate-500 dark:text-neutral-400 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={risk.autoReviewRequireApproval ?? true}
                    onChange={(e) => setRisk({ ...risk, autoReviewRequireApproval: e.target.checked })}
                    className="accent-amber-600"
                  />
                  ✅ পাঠানোর আগে আমার অনুমোদন নেবে
                </label>
              )}
              <div className="flex gap-2">
                <button
                  type="button"
                  disabled={saving === "risk"}
                  onClick={() => void saveRisk()}
                  className="flex-1 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
                >
                  {saving === "risk" ? "সেভ হচ্ছে…" : "সেভ করুন"}
                </button>
                <button
                  type="button"
                  disabled={saving === "sync"}
                  onClick={() => void syncCourier()}
                  className="px-2.5 py-1.5 rounded-lg border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 text-xs font-semibold cursor-pointer shrink-0"
                  title="Steadfast লাইভ স্ট্যাটাস সিঙ্ক"
                >
                  {saving === "sync" ? "…" : "↻ সিঙ্ক"}
                </button>
              </div>
            </div>

            {/* 2. Clean Meta CAPI */}
            <form onSubmit={saveCapi} className="rounded-xl border border-slate-200 dark:border-neutral-800 p-3.5 space-y-2.5">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold text-slate-900 dark:text-white">📊 Meta CAPI</p>
                <input
                  type="checkbox"
                  checked={capiEnabled}
                  onChange={(e) => setCapiEnabled(e.target.checked)}
                  className="accent-blue-600 w-4 h-4 cursor-pointer"
                />
              </div>
              <input
                required
                value={pixelId}
                onChange={(e) => setPixelId(e.target.value)}
                placeholder="Meta Pixel ID"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-xs font-mono"
              />
              <input
                required={!capi?.configured}
                type="password"
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder={capi?.configured ? "নতুন CAPI Token (ঐচ্ছিক)" : "CAPI Access Token"}
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-xs font-mono"
              />
              <input
                value={testCode}
                onChange={(e) => setTestCode(e.target.value)}
                placeholder="Test Code (ঐচ্ছিক)"
                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-xs font-mono"
              />
              <p className="text-[10px] text-slate-400">শুধু Delivered অর্ডার Meta-তে পাঠায়।</p>
              <button
                type="submit"
                disabled={saving === "capi"}
                className="w-full py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
              >
                {saving === "capi" ? "সেভ হচ্ছে…" : "সংযুক্ত করুন"}
              </button>
            </form>

            {/* 3. Low Stock & Voice Link */}
            <div className="rounded-xl border border-slate-200 dark:border-neutral-800 p-3.5 space-y-2.5 flex flex-col justify-between">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <p className="text-xs font-bold text-slate-900 dark:text-white">📦 লো-স্টক অ্যালার্ট</p>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={risk.lowStockThreshold}
                    onChange={(e) => setRisk({ ...risk, lowStockThreshold: Number(e.target.value) })}
                    className="w-14 px-2 py-1 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-xs text-center"
                  />
                </div>
                {lowStock.items.length === 0 ? (
                  <p className="text-[11px] text-emerald-600 dark:text-emerald-400">✅ সব পণ্যের স্টক পর্যাপ্ত</p>
                ) : (
                  <ul className="space-y-1 max-h-24 overflow-y-auto">
                    {lowStock.items.slice(0, 6).map((p) => (
                      <li key={p.id} className="text-[11px] flex justify-between px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/30 text-rose-700 dark:text-rose-300">
                        <span className="truncate">{p.name}</span>
                        <span className="font-bold shrink-0">{p.stockQuantity}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <Link
                href="/voice"
                className="w-full py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 text-center text-xs font-semibold text-slate-700 dark:text-neutral-200 hover:bg-slate-50 dark:hover:bg-neutral-800"
              >
                🎙️ AI ভয়েস কল কনফার্ম →
              </Link>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
