"use client";

import { useState, useEffect, useCallback } from "react";

type BillingMode = "payg" | "hybrid" | "subscription";
type MeteringOverride = "inherit" | "on" | "off";

interface ConfigDTO {
  meteringEnabled: boolean;
  billingMode: BillingMode;
  zeroTokenRateBdt: string;
  fastRateBdt: string;
  balancedRateBdt: string;
  powerRateBdt: string;
  voiceCallRatePerMinBdt: string;
  freeStarterCreditBdt: string;
  chargeWhenOwnKey: boolean;
  blockWhenZero: boolean;
  manualBkashNumber: string;
  manualNagadNumber: string;
  manualRocketNumber: string;
  manualBankInfo: string;
  manualPaymentNote: string;
  tokenSystemEnabled: boolean;
  tokensPerMessage: number;
  starterTokens: number;
  tokensPerBdt: number;
  updatedByEmail: string | null;
  updatedAt: string | null;
}

interface WalletRow {
  workspaceId: string;
  workspaceName: string;
  plan: string;
  status: string;
  balanceBdt: string;
  totalSpentBdt: string;
  totalTopupBdt: string;
  meteringOverride: MeteringOverride;
  customRateMultiplier: string;
  tokenSystemOverride: MeteringOverride;
  customTokensPerMessage: number | null;
  effectiveTokenEnabled: boolean;
  effectiveTokensPerMessage: number;
  tokenBalance: number;
  totalTokensGranted: number;
  totalTokensUsed: number;
  tokenPaused: boolean;
  tokenPausedReason: string | null;
}

interface LedgerRow {
  id: string;
  workspaceName: string;
  entryType: string;
  channelType: string;
  tier: string;
  amountBdt: string;
  balanceAfterBdt: string;
  note: string;
  createdAt: string;
}

function poishaLabel(bdtStr: string): string {
  const n = Number(bdtStr);
  if (!Number.isFinite(n)) return "০ পয়সা";
  if (n === 0) return "ফ্রি (০ পয়সা)";
  if (n < 1) {
    const perTaka = Math.round(1 / n);
    return `${Math.round(n * 100)} পয়সা · ≈ ${perTaka}টি = ৳১`;
  }
  return `৳${n.toFixed(2)}`;
}

function tierIcon(tier: string, entryType: string): string {
  if (entryType === "topup" || entryType === "starter_credit") return "💰";
  if (entryType === "admin_adjust") return "🛠️";
  if (tier === "zero_token") return "⚡";
  if (tier === "fast") return "🚀";
  if (tier === "power") return "🧠";
  return "⚖️";
}

export default function AdminMeteringPanel() {
  const [loading, setLoading] = useState(true);
  const [schemaReady, setSchemaReady] = useState(true);
  const [saving, setSaving] = useState(false);
  const [busyWs, setBusyWs] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  const [config, setConfig] = useState<ConfigDTO>({
    meteringEnabled: false,
    billingMode: "hybrid",
    zeroTokenRateBdt: "0.00",
    fastRateBdt: "0.05",
    balancedRateBdt: "0.10",
    powerRateBdt: "0.20",
    voiceCallRatePerMinBdt: "1.00",
    freeStarterCreditBdt: "20.00",
    chargeWhenOwnKey: false,
    blockWhenZero: false,
    manualBkashNumber: "",
    manualNagadNumber: "",
    manualRocketNumber: "",
    manualBankInfo: "",
    manualPaymentNote: "",
    tokenSystemEnabled: false,
    tokensPerMessage: 1,
    starterTokens: 1000,
    tokensPerBdt: 10,
    updatedByEmail: null,
    updatedAt: null,
  });
  const [wallets, setWallets] = useState<WalletRow[]>([]);
  const [ledger, setLedger] = useState<LedgerRow[]>([]);
  const [topupAmounts, setTopupAmounts] = useState<Record<string, string>>({});
  const [tokenDeltas, setTokenDeltas] = useState<Record<string, string>>({});
  const [customCosts, setCustomCosts] = useState<Record<string, string>>({});

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/metering", { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      setSchemaReady(d.schemaReady !== false);
      if (d.config) {
        setConfig({
          ...d.config,
          zeroTokenRateBdt: Number(d.config.zeroTokenRateBdt).toFixed(2),
          fastRateBdt: Number(d.config.fastRateBdt).toFixed(2),
          balancedRateBdt: Number(d.config.balancedRateBdt).toFixed(2),
          powerRateBdt: Number(d.config.powerRateBdt).toFixed(2),
          voiceCallRatePerMinBdt: Number(d.config.voiceCallRatePerMinBdt).toFixed(2),
          freeStarterCreditBdt: Number(d.config.freeStarterCreditBdt).toFixed(2),
        });
      }
      setWallets(d.wallets || []);
      setLedger(d.recentLedger || []);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const saveConfig = async (override?: Partial<ConfigDTO>) => {
    setSaving(true);
    setToast(null);
    const merged = { ...config, ...(override || {}) };
    setConfig(merged);
    try {
      const res = await fetch("/api/admin/metering", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          meteringEnabled: merged.meteringEnabled,
          billingMode: merged.billingMode,
          zeroTokenRateBdt: Number(merged.zeroTokenRateBdt),
          fastRateBdt: Number(merged.fastRateBdt),
          balancedRateBdt: Number(merged.balancedRateBdt),
          powerRateBdt: Number(merged.powerRateBdt),
          voiceCallRatePerMinBdt: Number(merged.voiceCallRatePerMinBdt),
          freeStarterCreditBdt: Number(merged.freeStarterCreditBdt),
          chargeWhenOwnKey: merged.chargeWhenOwnKey,
          blockWhenZero: merged.blockWhenZero,
          manualBkashNumber: merged.manualBkashNumber,
          manualNagadNumber: merged.manualNagadNumber,
          manualRocketNumber: merged.manualRocketNumber,
          manualBankInfo: merged.manualBankInfo,
          manualPaymentNote: merged.manualPaymentNote,
          tokenSystemEnabled: merged.tokenSystemEnabled,
          tokensPerMessage: Math.max(1, Math.round(Number(merged.tokensPerMessage) || 1)),
          starterTokens: Math.max(0, Math.round(Number(merged.starterTokens) || 0)),
          tokensPerBdt: Math.max(1, Math.round(Number(merged.tokensPerBdt) || 10)),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "সেভ করা যায়নি।");
      setToast({ ok: true, msg: "✅ মিটারিং সেটিংস সেভ হয়েছে।" });
      await load();
    } catch (err) {
      setToast({ ok: false, msg: err instanceof Error ? err.message : "ত্রুটি হয়েছে।" });
    } finally {
      setSaving(false);
    }
  };

  const adjustWallet = async (workspaceId: string) => {
    const raw = Number(topupAmounts[workspaceId] || "0");
    if (!Number.isFinite(raw) || raw === 0) return;
    setBusyWs(workspaceId);
    setToast(null);
    try {
      const res = await fetch("/api/admin/metering", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "adjust_wallet",
          workspaceId,
          amountBdt: raw,
          note: raw > 0 ? "সুপার অ্যাডমিন ক্রেডিট" : "সুপার অ্যাডমিন সমন্বয়",
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "আপডেট হয়নি।");
      setTopupAmounts((prev) => ({ ...prev, [workspaceId]: "" }));
      setToast({ ok: true, msg: `✅ ব্যালেন্স আপডেট: ৳${Number(d.balanceAfterBdt).toFixed(2)}` });
      await load();
    } catch (err) {
      setToast({ ok: false, msg: err instanceof Error ? err.message : "ত্রুটি হয়েছে।" });
    } finally {
      setBusyWs(null);
    }
  };

  const adjustTokens = async (workspaceId: string) => {
    const raw = Math.round(Number(tokenDeltas[workspaceId] || "0"));
    if (!Number.isFinite(raw) || raw === 0) return;
    setBusyWs(workspaceId);
    setToast(null);
    try {
      const res = await fetch("/api/admin/metering", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "adjust_tokens",
          workspaceId,
          tokensDelta: raw,
          note: raw > 0 ? "সুপার অ্যাডমিন টোকেন প্রদান" : "সুপার অ্যাডমিন টোকেন সমন্বয়",
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "টোকেন আপডেট হয়নি।");
      setTokenDeltas((prev) => ({ ...prev, [workspaceId]: "" }));
      setToast({
        ok: true,
        msg: `✅ টোকেন আপডেট: ${d.tokenBalance} টোকেন (${d.tokenPaused ? "অটো-বন্ধ" : "AI চালু"})`,
      });
      await load();
    } catch (err) {
      setToast({ ok: false, msg: err instanceof Error ? err.message : "ত্রুটি হয়েছে।" });
    } finally {
      setBusyWs(null);
    }
  };

  const updateTokenPolicy = async (
    workspaceId: string,
    tokenSystemOverride: MeteringOverride,
    rawCost?: string
  ) => {
    setBusyWs(workspaceId);
    setToast(null);
    const trimmed = (rawCost ?? customCosts[workspaceId] ?? "").trim();
    const parsedCost =
      trimmed === "" ? null : Math.max(1, Math.min(1000, Math.round(Number(trimmed) || 1)));
    try {
      const res = await fetch("/api/admin/metering", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "update_token_policy",
          workspaceId,
          tokenSystemOverride,
          customTokensPerMessage: parsedCost,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "আপডেট হয়নি।");
      setToast({
        ok: true,
        msg: `✅ আলাদা কয়েন নিয়ম সেভ হয়েছে (${d.effectiveEnabled ? `চালু · প্রতি মেসেজে ${d.effectiveCost} কয়েন` : "বন্ধ"})`,
      });
      await load();
    } catch (err) {
      setToast({ ok: false, msg: err instanceof Error ? err.message : "ত্রুটি হয়েছে।" });
    } finally {
      setBusyWs(null);
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 overflow-hidden shadow-xs">
      {/* Header with Master ON/OFF Toggle */}
      <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center text-lg shrink-0">
            💰
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>পার-মেসেজ মিটারিং (৫–২০ পয়সা)</span>
              <span
                className={`text-[10px] font-bold px-2 py-0.5 rounded-full ${
                  config.meteringEnabled
                    ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                    : "bg-slate-200 text-slate-600 dark:bg-slate-800 dark:text-slate-400"
                }`}
              >
                {config.meteringEnabled ? "● চালু" : "○ বন্ধ"}
              </span>
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              প্রতি উত্তরের রেট কাস্টমাইজ করুন ও স্টোরভিত্তিক চালু/বন্ধ করুন
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={!schemaReady || saving}
            onClick={() => void saveConfig({ meteringEnabled: !config.meteringEnabled })}
            className={`relative inline-flex h-9 items-center gap-2 rounded-xl px-4 text-xs font-bold transition cursor-pointer disabled:opacity-50 ${
              config.meteringEnabled
                ? "bg-emerald-600 hover:bg-emerald-500 text-white"
                : "bg-slate-200 hover:bg-slate-300 text-slate-800 dark:bg-slate-800 dark:hover:bg-slate-700 dark:text-slate-200"
            }`}
          >
            <span>{config.meteringEnabled ? "✓ চালু আছে" : "⏻ চালু করুন"}</span>
          </button>
          <button
            type="button"
            onClick={() => void load()}
            className="px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs text-slate-700 dark:text-slate-200 cursor-pointer"
            title="রিফ্রেশ"
          >
            ↻
          </button>
        </div>
      </div>

      {!schemaReady && (
        <div className="m-5 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-3.5 text-xs text-amber-900 dark:text-amber-200">
          ⚠️ ডেটাবেস টেবিল এখনো তৈরি হয়নি — <code>db/migrations/manual/0006_usage_metering.sql</code> রান করলেই লাইভ মিটারিং চালু হবে।
        </div>
      )}

      {toast && (
        <div
          className={`mx-5 mt-4 px-3.5 py-2 rounded-xl text-xs font-medium border ${
            toast.ok
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
              : "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300"
          }`}
        >
          {toast.msg}
        </div>
      )}

      {loading ? (
        <div className="p-8 text-center text-xs text-slate-500">লোড হচ্ছে…</div>
      ) : (
        <div className="p-5 space-y-5">
          {/* Rate Customization Grid (Icon-first, compact) */}
          <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
            {[
              { key: "zeroTokenRateBdt", icon: "⚡", label: "০-টোকেন উত্তর" },
              { key: "fastRateBdt", icon: "🚀", label: "সহজ/দ্রুত উত্তর" },
              { key: "balancedRateBdt", icon: "⚖️", label: "সাধারণ উত্তর" },
              { key: "powerRateBdt", icon: "🧠", label: "শক্তিশালী / ছবি" },
              { key: "voiceCallRatePerMinBdt", icon: "📞", label: "ভয়েস কল / মিনিট" },
            ].map((item) => {
              const val = config[item.key as keyof ConfigDTO] as string;
              return (
                <div
                  key={item.key}
                  className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-1">
                    <span className="text-xs font-bold text-slate-800 dark:text-slate-100">
                      {item.icon} {item.label}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold text-slate-500">৳</span>
                    <input
                      type="number"
                      step="0.01"
                      min="0"
                      value={val}
                      onChange={(e) => setConfig((prev) => ({ ...prev, [item.key]: e.target.value }))}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-sm font-bold font-mono text-slate-900 dark:text-white"
                    />
                  </div>
                  <p className="text-[11px] font-semibold text-blue-600 dark:text-blue-400">
                    {poishaLabel(val)}
                  </p>
                </div>
              );
            })}
          </div>

          {/* Mode & Safety Switches */}
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex flex-col gap-1.5">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">🧾 বিলিং মোড</span>
              <select
                value={config.billingMode}
                onChange={(e) => setConfig((prev) => ({ ...prev, billingMode: e.target.value as BillingMode }))}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-semibold text-slate-900 dark:text-white cursor-pointer"
              >
                <option value="hybrid">হাইব্রিড (প্ল্যান + পয়সা)</option>
                <option value="payg">শুধু পয়সা (মাসিক ফি নেই)</option>
                <option value="subscription">শুধু মাসিক প্ল্যান</option>
              </select>
            </div>

            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 p-3 flex flex-col gap-1.5">
              <span className="text-[11px] font-bold text-slate-600 dark:text-slate-300">🎁 ফ্রি স্টার্টার ক্রেডিট (৳)</span>
              <input
                type="number"
                step="1"
                min="0"
                value={config.freeStarterCreditBdt}
                onChange={(e) => setConfig((prev) => ({ ...prev, freeStarterCreditBdt: e.target.value }))}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-xs font-bold font-mono text-slate-900 dark:text-white"
              />
            </div>

            <button
              type="button"
              onClick={() => setConfig((prev) => ({ ...prev, chargeWhenOwnKey: !prev.chargeWhenOwnKey }))}
              className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                config.chargeWhenOwnKey
                  ? "border-amber-400 bg-amber-50 dark:bg-amber-950/30"
                  : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60"
              }`}
            >
              <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100">🔑 নিজস্ব কী-তে চার্জ</p>
              <p className="text-[11px] font-semibold mt-1 text-slate-600 dark:text-slate-400">
                {config.chargeWhenOwnKey ? "✓ চালু (কাটবে)" : "○ বন্ধ (ফ্রি)"}
              </p>
            </button>

            <button
              type="button"
              onClick={() => setConfig((prev) => ({ ...prev, blockWhenZero: !prev.blockWhenZero }))}
              className={`rounded-xl border p-3 text-left transition cursor-pointer ${
                config.blockWhenZero
                  ? "border-red-400 bg-red-50 dark:bg-red-950/30"
                  : "border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60"
              }`}
            >
              <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100">🛑 ব্যালেন্স ০ হলে বিরতি</p>
              <p className="text-[11px] font-semibold mt-1 text-slate-600 dark:text-slate-400">
                {config.blockWhenZero ? "✓ চালু (AI থামবে)" : "○ বন্ধ (চলবে)"}
              </p>
            </button>
          </div>

          {/* Token Quota System Controls */}
          <div className="rounded-xl border border-indigo-200 dark:border-indigo-900/60 bg-indigo-50/40 dark:bg-indigo-950/20 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-xs font-bold text-indigo-950 dark:text-indigo-200">
                  🎟️ AI টোকেন কোটা সিস্টেম (কম হলে অটো-বন্ধ, অনুমোদনে অটো-চালু)
                </h3>
                <p className="text-[11px] text-indigo-700/80 dark:text-indigo-300/80 mt-0.5">
                  উদাহরণ: {config.starterTokens} টোকেন দিয়ে প্রতি মেসেজে {config.tokensPerMessage} টোকেন কাটলে — বাকি টোকেন {config.tokensPerMessage}-এর কম হলেই (যেমন {Math.max(0, config.tokensPerMessage - 1)} বাকি) AI স্বয়ংক্রিয়ভাবে বন্ধ হয়ে রিচার্জ চাইবে।
                </p>
              </div>
              <button
                type="button"
                disabled={!schemaReady || saving}
                onClick={() => void saveConfig({ tokenSystemEnabled: !config.tokenSystemEnabled })}
                className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50 ${
                  config.tokenSystemEnabled
                    ? "bg-indigo-600 text-white"
                    : "bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                }`}
              >
                {config.tokenSystemEnabled ? "✓ টোকেন সিস্টেম চালু" : "○ টোকেন সিস্টেম বন্ধ"}
              </button>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  প্রতি মেসেজে কয় টোকেন কাটবে
                </label>
                <input
                  type="number"
                  min={1}
                  max={1000}
                  value={config.tokensPerMessage}
                  onChange={(e) => setConfig((prev) => ({ ...prev, tokensPerMessage: Math.max(1, Number(e.target.value) || 1) }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  নতুন মার্চেন্ট ফ্রি স্টার্টার টোকেন
                </label>
                <input
                  type="number"
                  min={0}
                  value={config.starterTokens}
                  onChange={(e) => setConfig((prev) => ({ ...prev, starterTokens: Math.max(0, Number(e.target.value) || 0) }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono font-bold"
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 dark:text-slate-300 mb-1">
                  প্রতি ৳১ রিচার্জে কত টোকেন
                </label>
                <input
                  type="number"
                  min={1}
                  value={config.tokensPerBdt}
                  onChange={(e) => setConfig((prev) => ({ ...prev, tokensPerBdt: Math.max(1, Number(e.target.value) || 1) }))}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono font-bold"
                />
              </div>
            </div>
          </div>

          {/* Super Admin Editable Manual Payment Numbers */}
          <div className="rounded-xl border border-emerald-200 dark:border-emerald-900/60 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 space-y-3 text-xs">
            <h3 className="font-bold text-emerald-900 dark:text-emerald-200">
              📱 পেমেন্ট রিসিভ নম্বর (সরাসরি /admin থেকেই সেট করুন — .env বদলাতে হবে না)
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <input
                type="text"
                placeholder="bKash নম্বর (যেমন: 017XXXXXXXX)"
                value={config.manualBkashNumber}
                onChange={(e) => setConfig((prev) => ({ ...prev, manualBkashNumber: e.target.value }))}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
              />
              <input
                type="text"
                placeholder="Nagad নম্বর"
                value={config.manualNagadNumber}
                onChange={(e) => setConfig((prev) => ({ ...prev, manualNagadNumber: e.target.value }))}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
              />
              <input
                type="text"
                placeholder="Rocket নম্বর"
                value={config.manualRocketNumber}
                onChange={(e) => setConfig((prev) => ({ ...prev, manualRocketNumber: e.target.value }))}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 font-mono"
              />
              <input
                type="text"
                placeholder="ব্যাংক তথ্য (নাম, অ্যাকাউন্ট)"
                value={config.manualBankInfo}
                onChange={(e) => setConfig((prev) => ({ ...prev, manualBankInfo: e.target.value }))}
                className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
              />
            </div>
            <input
              type="text"
              placeholder="মার্চেন্টের জন্য নির্দেশনা (যেমন: Send Money করে TrxID দিন, ১০ মিনিটে চালু হবে)"
              value={config.manualPaymentNote}
              onChange={(e) => setConfig((prev) => ({ ...prev, manualPaymentNote: e.target.value }))}
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5"
            />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {config.updatedByEmail ? `শেষ আপডেট: ${config.updatedByEmail}` : "ডিফল্ট রেট সেট আছে"}
            </p>
            <button
              type="button"
              disabled={!schemaReady || saving}
              onClick={() => void saveConfig()}
              className="px-5 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white text-xs font-bold cursor-pointer disabled:opacity-50 transition"
            >
              {saving ? "সেভ হচ্ছে…" : "💾 রেট, টোকেন ও পেমেন্ট নম্বর সেভ করুন"}
            </button>
          </div>

          {/* Per-Workspace Wallet & Override Controls */}
          {wallets.length > 0 && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2.5">
              <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                🏪 স্টোরভিত্তিক ওয়ালেট ও কন্ট্রোল ({wallets.length})
              </h3>
              <div className="overflow-x-auto rounded-xl border border-slate-200 dark:border-slate-800">
                <table className="w-full text-xs text-left">
                  <thead className="bg-slate-50 dark:bg-slate-950 text-[10px] uppercase text-slate-500">
                    <tr>
                      <th className="px-3 py-2.5">দোকান / ইউজার</th>
                      <th className="px-3 py-2.5">কয়েন মোড (আলাদা)</th>
                      <th className="px-3 py-2.5">প্রতি মেসেজে কয়েন</th>
                      <th className="px-3 py-2.5">বাকি কয়েন / ৳</th>
                      <th className="px-3 py-2.5 text-right">দ্রুত +কয়েন / +৳</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                    {wallets.map((w) => (
                      <tr key={w.workspaceId} className="bg-white dark:bg-slate-900/40">
                        <td className="px-3 py-2.5 font-semibold text-slate-900 dark:text-white whitespace-nowrap">
                          {w.workspaceName}
                          <span className="ml-1.5 text-[10px] font-mono text-slate-400 uppercase">{w.plan}</span>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <select
                            disabled={busyWs === w.workspaceId}
                            value={w.tokenSystemOverride}
                            onChange={(e) =>
                              void updateTokenPolicy(
                                w.workspaceId,
                                e.target.value as MeteringOverride,
                                customCosts[w.workspaceId] ?? (w.customTokensPerMessage ? String(w.customTokensPerMessage) : "")
                              )
                            }
                            className="rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] font-semibold cursor-pointer"
                          >
                            <option value="inherit">গ্লোবাল</option>
                            <option value="on">● চালু (আলাদা)</option>
                            <option value="off">○ বন্ধ (ফ্রি)</option>
                          </select>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1">
                            <input
                              type="number"
                              min={1}
                              max={1000}
                              placeholder={String(config.tokensPerMessage)}
                              value={customCosts[w.workspaceId] ?? (w.customTokensPerMessage ? String(w.customTokensPerMessage) : "")}
                              onChange={(e) => setCustomCosts((prev) => ({ ...prev, [w.workspaceId]: e.target.value }))}
                              className="w-16 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] font-mono"
                            />
                            <button
                              type="button"
                              disabled={busyWs === w.workspaceId}
                              onClick={() => void updateTokenPolicy(w.workspaceId, w.tokenSystemOverride)}
                              className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-white text-[10px] font-bold cursor-pointer"
                            >
                              সেভ
                            </button>
                          </div>
                          <p className="text-[10px] text-slate-400 mt-0.5">
                            এখন: {w.effectiveTokenEnabled ? `${w.effectiveTokensPerMessage} কয়েন/মেসেজ` : "বন্ধ"}
                          </p>
                        </td>
                        <td className="px-3 py-2.5 whitespace-nowrap">
                          <div className="flex items-center gap-1.5">
                            <span className={`font-mono font-bold ${w.tokenPaused ? "text-rose-600 dark:text-rose-400" : "text-indigo-700 dark:text-indigo-300"}`}>
                              {w.tokenBalance} কয়েন
                            </span>
                            {w.tokenPaused && (
                              <span className="px-1.5 py-0.5 rounded bg-rose-100 text-rose-700 dark:bg-rose-950/60 dark:text-rose-300 text-[9px] font-bold">
                                অটো-বন্ধ
                              </span>
                            )}
                          </div>
                          <p className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                            ৳{Number(w.balanceBdt).toFixed(2)}
                          </p>
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap items-center justify-end gap-1.5">
                            <input
                              type="number"
                              step="100"
                              placeholder="1000"
                              value={tokenDeltas[w.workspaceId] ?? ""}
                              onChange={(e) => setTokenDeltas((prev) => ({ ...prev, [w.workspaceId]: e.target.value }))}
                              className="w-16 rounded-lg border border-indigo-300 dark:border-indigo-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] font-mono text-slate-900 dark:text-white"
                            />
                            <button
                              type="button"
                              disabled={busyWs === w.workspaceId || !tokenDeltas[w.workspaceId]}
                              onClick={() => void adjustTokens(w.workspaceId)}
                              className="px-2 py-1 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-40"
                            >
                              +কয়েন
                            </button>
                            <input
                              type="number"
                              step="10"
                              placeholder="৳100"
                              value={topupAmounts[w.workspaceId] ?? ""}
                              onChange={(e) => setTopupAmounts((prev) => ({ ...prev, [w.workspaceId]: e.target.value }))}
                              className="w-16 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-1 text-[11px] font-mono text-slate-900 dark:text-white"
                            />
                            <button
                              type="button"
                              disabled={busyWs === w.workspaceId || !topupAmounts[w.workspaceId]}
                              onClick={() => void adjustWallet(w.workspaceId)}
                              className="px-2 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-bold cursor-pointer disabled:opacity-40"
                            >
                              +৳
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {/* Compact Live Ledger Preview */}
          {ledger.length > 0 && (
            <div className="border-t border-slate-200 dark:border-slate-800 pt-4 space-y-2">
              <h3 className="text-xs font-bold text-slate-700 dark:text-slate-200">
                📜 সাম্প্রতিক লাইভ লেজার
              </h3>
              <div className="max-h-56 overflow-y-auto divide-y divide-slate-100 dark:divide-slate-800 rounded-xl border border-slate-200 dark:border-slate-800">
                {ledger.map((l) => {
                  const amt = Number(l.amountBdt);
                  return (
                    <div key={l.id} className="px-3 py-2 flex items-center justify-between gap-2 text-[11px]">
                      <div className="flex items-center gap-2 min-w-0">
                        <span>{tierIcon(l.tier, l.entryType)}</span>
                        <span className="font-bold text-slate-800 dark:text-slate-200 truncate">{l.workspaceName}</span>
                        <span className="text-slate-500 dark:text-slate-400 truncate">{l.note}</span>
                      </div>
                      <span
                        className={`font-mono font-bold shrink-0 ${
                          amt > 0
                            ? "text-emerald-600 dark:text-emerald-400"
                            : amt < 0
                            ? "text-amber-600 dark:text-amber-400"
                            : "text-slate-400"
                        }`}
                      >
                        {amt > 0 ? `+৳${amt.toFixed(2)}` : amt < 0 ? `-৳${Math.abs(amt).toFixed(2)}` : "ফ্রি"}
                      </span>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
