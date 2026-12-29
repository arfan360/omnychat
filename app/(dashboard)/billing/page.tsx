"use client";

import { useState, useEffect, useCallback } from "react";
import { processComposerFiles, extractFilesFromDataTransfer } from "@/lib/ai/composer-attachments";

interface Plan {
  id: string;
  slug: string;
  name: string;
  priceBdt: string;
  monthlyMessagesLimit: number;
  monthlyCallsLimit: number;
  maxChannels: number;
  maxAgents: number;
  description: string;
}

interface Payment {
  id: string;
  planSlug: string;
  amountBdt: string;
  paymentMethod: string;
  senderNumber: string | null;
  trxId: string;
  receiptDataUrl?: string | null;
  status: string;
  adminNote: string | null;
  createdAt: string;
}

interface Usage {
  messages: number;
  calls: number;
  channels: number;
  members: number;
}

interface LedgerRow {
  id: string;
  entryType: string;
  channelType: string;
  tier: string;
  provider: string | null;
  model: string | null;
  amountBdt: string;
  balanceAfterBdt: string;
  note: string;
  createdAt: string;
}

interface MeteringData {
  schemaReady: boolean;
  effectiveEnabled: boolean;
  config: {
    meteringEnabled: boolean;
    billingMode: "payg" | "hybrid" | "subscription";
    zeroTokenRateBdt: string;
    fastRateBdt: string;
    balancedRateBdt: string;
    powerRateBdt: string;
    chargeWhenOwnKey: boolean;
    tokenSystemEnabled?: boolean;
    tokensPerMessage?: number;
    starterTokens?: number;
    tokensPerBdt?: number;
  };
  wallet: {
    balanceBdt: string;
    totalSpentBdt: string;
    totalTopupBdt: string;
    meteringOverride: string;
    customRateMultiplier: string;
    effectiveTokenEnabled?: boolean;
    effectiveTokensPerMessage?: number;
    tokenBalance?: number;
    totalTokensGranted?: number;
    totalTokensUsed?: number;
    tokenPaused?: boolean;
    tokenPausedReason?: string | null;
  };
  stats: {
    todayReplies: number;
    todaySpentBdt: number;
    zeroTokenSaved: number;
    totalChargedReplies: number;
  };
  ledger: LedgerRow[];
}

interface GatewayInfo {
  sslcommerzConfigured: boolean;
  sslcommerzLive: boolean;
  manualAccounts: {
    bkash: string;
    nagad: string;
    rocket: string;
    bank: string;
    note?: string;
  };
}

function poisha(bdt: string | number): string {
  const n = Number(bdt);
  if (!Number.isFinite(n) || n === 0) return "ফ্রি";
  if (Math.abs(n) < 1) return `${Math.round(Math.abs(n) * 100)} পয়সা`;
  return `৳${Math.abs(n).toFixed(2)}`;
}

function ledgerIcon(tier: string, entryType: string): string {
  if (entryType === "topup" || entryType === "starter_credit") return "💰";
  if (entryType === "admin_adjust") return "🛠️";
  if (tier === "zero_token") return "⚡";
  if (tier === "fast") return "🚀";
  if (tier === "power") return "🧠";
  return "⚖️";
}

export default function BillingPage() {
  const [loading, setLoading] = useState(true);
  const [currentPlan, setCurrentPlan] = useState("free");
  const [workspaceName, setWorkspaceName] = useState("");
  const [plans, setPlans] = useState<Plan[]>([]);
  const [payments, setPayments] = useState<Payment[]>([]);
  const [usage, setUsage] = useState<Usage>({ messages: 0, calls: 0, channels: 0, members: 0 });
  const [metering, setMetering] = useState<MeteringData | null>(null);
  const [gateways, setGateways] = useState<GatewayInfo | null>(null);

  const [selectedTarget, setSelectedTarget] = useState<"pro" | "enterprise" | "wallet_topup" | null>(null);
  const [topupAmount, setTopupAmount] = useState<number>(200);
  const [paymentMethod, setPaymentMethod] = useState<"bkash" | "nagad" | "rocket" | "bank" | "sslcommerz" | "stripe">("bkash");
  const [senderNumber, setSenderNumber] = useState("");
  const [trxId, setTrxId] = useState("");
  const [receiptDataUrl, setReceiptDataUrl] = useState<string | null>(null);
  const [receiptName, setReceiptName] = useState<string | null>(null);
  const [receiptError, setReceiptError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [sslBusy, setSslBusy] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  const loadBilling = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/billing", { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      setCurrentPlan(d.workspace?.plan || "free");
      setWorkspaceName(d.workspace?.name || "");
      setPlans(d.plans || []);
      setPayments(d.payments || []);
      setUsage(d.usage || { messages: 0, calls: 0, channels: 0, members: 0 });
      setMetering(d.metering || null);
      setGateways(d.gateways || null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      const sslState = new URLSearchParams(window.location.search).get("ssl");
      if (sslState === "success") {
        setToast({ ok: true, msg: "✅ SSLCommerz পেমেন্ট সফল! ব্যালেন্স/প্ল্যান আপডেট হয়েছে।" });
      } else if (sslState === "cancelled") {
        setToast({ ok: false, msg: "পেমেন্ট বাতিল করা হয়েছে।" });
      } else if (sslState === "failed") {
        setToast({ ok: false, msg: "SSLCommerz পেমেন্ট যাচাই ব্যর্থ হয়েছে।" });
      }
      void loadBilling();
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadBilling]);

  const handleCopyAccount = async (key: string, value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 1800);
    } catch {
      // ignore clipboard failures
    }
  };

  const handleSslCheckout = async () => {
    if (!selectedTarget) return;
    setSslBusy(true);
    setToast(null);
    try {
      const res = await fetch("/api/billing/sslcommerz/init", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planSlug: selectedTarget,
          ...(selectedTarget === "wallet_topup" ? { amountBdt: topupAmount } : {}),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok || !d.gatewayUrl) {
        setToast({ ok: false, msg: d.message || d.error || "SSLCommerz চালু করা যায়নি।" });
        return;
      }
      window.location.href = d.gatewayUrl;
    } catch {
      setToast({ ok: false, msg: "নেটওয়ার্ক ত্রুটির কারণে SSLCommerz খোলা যায়নি।" });
    } finally {
      setSslBusy(false);
    }
  };

  const activePlanObj = plans.find((p) => p.slug === currentPlan) ?? plans[0];

  const handleReceiptFiles = async (files: File[]) => {
    setReceiptError(null);
    const imgFiles = files.filter((f) => f.type.startsWith("image/") || /\.(png|jpe?g|webp)$/i.test(f.name));
    if (imgFiles.length === 0) {
      setReceiptError("শুধুমাত্র ছবি (PNG/JPG/WebP) আপলোড বা পেস্ট করুন।");
      return;
    }
    const res = await processComposerFiles([imgFiles[0]], true, 0);
    const first = res.attachments[0];
    if (first?.kind === "image" && first.dataUrl) {
      setReceiptDataUrl(first.dataUrl);
      setReceiptName(first.name);
    } else if (res.error) {
      setReceiptError(res.error);
    }
  };

  const handleSubmitPayment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTarget) return;
    setSubmitting(true);
    setToast(null);
    try {
      const idempotencyKey = `${selectedTarget}_${trxId.trim()}_${senderNumber.trim()}`.slice(0, 100);
      const res = await fetch("/api/billing", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          planSlug: selectedTarget,
          ...(selectedTarget === "wallet_topup" ? { amountBdt: topupAmount } : {}),
          paymentMethod,
          senderNumber: senderNumber.trim(),
          trxId: trxId.trim(),
          ...(receiptDataUrl ? { receiptDataUrl } : {}),
          idempotencyKey,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error || "পেমেন্ট জমা দেওয়া যায়নি।");
      setToast({
        ok: true,
        msg:
          selectedTarget === "wallet_topup"
            ? "✅ রিচার্জ অনুরোধ জমা হয়েছে — অনুমোদন হলেই ব্যালেন্স যোগ হবে।"
            : "✅ পেমেন্ট অনুরোধ জমা হয়েছে — অনুমোদন হলেই প্ল্যান আপগ্রেড হবে।",
      });
      setSelectedTarget(null);
      setSenderNumber("");
      setTrxId("");
      setReceiptDataUrl(null);
      setReceiptName(null);
      setReceiptError(null);
      await loadBilling();
    } catch (err) {
      setToast({ ok: false, msg: err instanceof Error ? err.message : "ত্রুটি হয়েছে।" });
    } finally {
      setSubmitting(false);
    }
  };

  const pct = (used: number, limit: number) =>
    Math.min(100, Math.round((used / Math.max(limit, 1)) * 100));

  const meteringOn = Boolean(metering?.effectiveEnabled);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-6">
      {/* Compact Icon-Rich Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-neutral-800 pb-4">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-2xl bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center text-xl">
            💳
          </div>
          <div>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              ওয়ালেট ও বিলিং
            </h1>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              {workspaceName} · প্ল্যান: <strong className="uppercase">{currentPlan}</strong>
            </p>
          </div>
        </div>
        <div className="flex items-center gap-2">
          <span
            className={`text-[11px] font-bold px-3 py-1 rounded-full ${
              meteringOn
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "bg-slate-100 text-slate-600 dark:bg-neutral-800 dark:text-neutral-300"
            }`}
          >
            {meteringOn ? "● পার-মেসেজ মিটারিং চালু" : "🔑 নিজস্ব API কী মোড"}
          </span>
          <button
            type="button"
            onClick={() => setSelectedTarget("wallet_topup")}
            className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer transition shadow-xs"
          >
            + রিচার্জ করুন
          </button>
        </div>
      </div>

      {toast && (
        <div
          className={`px-4 py-2.5 rounded-xl text-xs font-medium border ${
            toast.ok
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
              : "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300"
          }`}
        >
          {toast.msg}
        </div>
      )}

      {/* Low / Zero Balance or Exhausted Token Recharge Request Banner */}
      {(((metering?.wallet.effectiveTokenEnabled ?? metering?.config.tokenSystemEnabled)) &&
        (metering?.wallet.tokenPaused ||
          (metering?.wallet.tokenBalance ?? 0) < (metering?.wallet.effectiveTokensPerMessage ?? metering?.config.tokensPerMessage ?? 1)) ||
        (meteringOn && metering && Number(metering.wallet.balanceBdt) <= 10)) && (
        <div className="rounded-2xl border border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-rose-800 dark:text-rose-200">
            <p className="font-bold">
              {(metering?.wallet.effectiveTokenEnabled ?? metering?.config.tokenSystemEnabled) &&
              (metering?.wallet.tokenPaused ||
                (metering?.wallet.tokenBalance ?? 0) < (metering?.wallet.effectiveTokensPerMessage ?? metering?.config.tokensPerMessage ?? 1))
                ? `🛑 আপনার কয়েন/টোকেন শেষ হয়ে গেছে (বাকি ${metering?.wallet.tokenBalance ?? 0}, প্রতি মেসেজে ${metering?.wallet.effectiveTokensPerMessage ?? metering?.config.tokensPerMessage ?? 1} কয়েন লাগে) — AI স্বয়ংক্রিয়ভাবে বন্ধ!`
                : Number(metering?.wallet.balanceBdt ?? 0) <= 0
                ? "🛑 আপনার AI ওয়ালেট ব্যালেন্স শেষ!"
                : "⚠️ আপনার AI কয়েন/ওয়ালেট ব্যালেন্স প্রায় শেষ!"}
            </p>
            <p className="mt-0.5 opacity-90">
              AI রিপ্লাই পুনরায় চালু রাখতে bKash / Nagad / Rocket / Bank-এ টাকা পাঠিয়ে রিচার্জ অনুরোধ জমা দিন। অ্যাডমিন অনুমোদন করলেই স্বয়ংক্রিয়ভাবে চালু হবে।
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedTarget("wallet_topup")}
            className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-xs font-bold cursor-pointer shrink-0"
          >
            💰 এখনই রিচার্জ অনুরোধ পাঠান
          </button>
        </div>
      )}

      {/* Token Quota Card (uses this store's OWN independent coin policy!) */}
      {(metering?.wallet.effectiveTokenEnabled ?? metering?.config.tokenSystemEnabled) && metering && (
        <div className="rounded-2xl border border-indigo-200 dark:border-indigo-900 bg-indigo-50/50 dark:bg-indigo-950/20 p-4 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div>
            <p className="font-bold text-indigo-950 dark:text-indigo-200">
              🎟️ AI কয়েন/টোকেন ব্যালেন্স: <span className="font-mono text-lg">{metering.wallet.tokenBalance ?? 0}</span>
              {metering.wallet.tokenPaused && (
                <span className="ml-2 px-2 py-0.5 rounded-full bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300 text-[10px]">
                  অটো-বন্ধ
                </span>
              )}
            </p>
            <p className="text-indigo-700 dark:text-indigo-300 mt-0.5">
              প্রতি মেসেজে <strong>{metering.wallet.effectiveTokensPerMessage ?? metering.config.tokensPerMessage ?? 1}</strong> কয়েন কাটবে · মোট ব্যবহৃত: {metering.wallet.totalTokensUsed ?? 0}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setSelectedTarget("wallet_topup")}
            className="px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white font-bold cursor-pointer"
          >
            + টোকেন রিচার্জ
          </button>
        </div>
      )}

      {/* Hero Wallet & Savings Cards */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-white dark:bg-neutral-900 p-4 space-y-1">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">💰 ওয়ালেট ব্যালেন্স</p>
          <p className="text-2xl font-extrabold font-mono text-emerald-700 dark:text-emerald-400">
            ৳{Number(metering?.wallet.balanceBdt ?? 0).toFixed(2)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-1">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">⚡ ০-টোকেন সাশ্রয়</p>
          <p className="text-2xl font-extrabold font-mono text-blue-600 dark:text-blue-400">
            {metering?.stats.zeroTokenSaved ?? 0}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-1">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">💬 আজকের খরচ</p>
          <p className="text-2xl font-extrabold font-mono text-slate-900 dark:text-white">
            ৳{(metering?.stats.todaySpentBdt ?? 0).toFixed(2)}
          </p>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-1">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">🏷️ প্রতি উত্তর</p>
          <p className="text-lg font-extrabold text-slate-900 dark:text-white pt-1">
            {meteringOn && metering
              ? `${poisha(metering.config.fastRateBdt)}–${poisha(metering.config.powerRateBdt)}`
              : "ফ্রি (BYOK)"}
          </p>
        </div>
      </div>

      {/* Live Rate Legend Chips */}
      {metering && (
        <div className="flex flex-wrap gap-2 text-[11px] font-semibold">
          <span className="px-3 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800">
            ⚡ ০-টোকেন: <strong className="text-emerald-600 dark:text-emerald-400">{poisha(metering.config.zeroTokenRateBdt)}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800">
            🚀 সহজ: <strong>{poisha(metering.config.fastRateBdt)}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800">
            ⚖️ সাধারণ: <strong>{poisha(metering.config.balancedRateBdt)}</strong>
          </span>
          <span className="px-3 py-1.5 rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800">
            🧠 শক্তিশালী/ছবি: <strong>{poisha(metering.config.powerRateBdt)}</strong>
          </span>
        </div>
      )}

      {/* Top-up or Plan Payment Form */}
      {selectedTarget && (
        <form
          onSubmit={(e) => void handleSubmitPayment(e)}
          className="rounded-2xl border border-emerald-300 dark:border-emerald-800/70 bg-white dark:bg-neutral-900 p-5 space-y-4 shadow-xs"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <span>{selectedTarget === "wallet_topup" ? "💰 ওয়ালেট রিচার্জ" : `🚀 ${selectedTarget.toUpperCase()} আপগ্রেড`}</span>
            </h3>
            <button type="button" onClick={() => setSelectedTarget(null)} className="text-xs text-slate-400 cursor-pointer">
              ✕ বাতিল
            </button>
          </div>

          {selectedTarget === "wallet_topup" && (
            <div className="flex flex-wrap gap-2">
              {[100, 200, 500, 1000, 2000].map((amt) => (
                <button
                  key={amt}
                  type="button"
                  onClick={() => setTopupAmount(amt)}
                  className={`px-3.5 py-2 rounded-xl text-xs font-bold border cursor-pointer transition ${
                    topupAmount === amt
                      ? "bg-emerald-600 text-white border-emerald-600"
                      : "bg-slate-50 dark:bg-neutral-950 text-slate-700 dark:text-neutral-200 border-slate-200 dark:border-neutral-700"
                  }`}
                >
                  ৳{amt}
                </button>
              ))}
              <input
                type="number"
                min={50}
                max={50000}
                value={topupAmount}
                onChange={(e) => setTopupAmount(Math.max(50, Number(e.target.value) || 50))}
                className="w-28 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-1.5 text-xs font-bold font-mono text-slate-900 dark:text-white"
              />
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value as typeof paymentMethod)}
              className="rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 px-3 py-2.5 text-xs font-semibold text-slate-900 dark:text-white cursor-pointer"
            >
              <option value="bkash">bKash</option>
              <option value="nagad">Nagad</option>
              <option value="rocket">Rocket</option>
              <option value="bank">Bank Transfer</option>
              <option value="sslcommerz">SSLCommerz</option>
              <option value="stripe">Stripe</option>
            </select>
            <input
              type="text"
              required
              placeholder="📱 প্রেরকের নম্বর (017...)"
              value={senderNumber}
              onChange={(e) => setSenderNumber(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2.5 text-xs text-slate-900 dark:text-white"
            />
            <input
              type="text"
              required
              placeholder="🧾 Transaction ID (TrxID)"
              value={trxId}
              onChange={(e) => setTrxId(e.target.value)}
              className="rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2.5 text-xs font-mono text-slate-900 dark:text-white"
            />
          </div>

          {/* Easy 1-click Copy Manual Payment Numbers (when configured via env) */}
          {gateways?.manualAccounts &&
            (gateways.manualAccounts.bkash ||
              gateways.manualAccounts.nagad ||
              gateways.manualAccounts.rocket ||
              gateways.manualAccounts.bank) && (
              <div className="flex flex-wrap gap-2">
                {[
                  { key: "bkash", label: "bKash", value: gateways.manualAccounts.bkash },
                  { key: "nagad", label: "Nagad", value: gateways.manualAccounts.nagad },
                  { key: "rocket", label: "Rocket", value: gateways.manualAccounts.rocket },
                  { key: "bank", label: "Bank", value: gateways.manualAccounts.bank },
                ]
                  .filter((a) => Boolean(a.value))
                  .map((a) => (
                    <button
                      key={a.key}
                      type="button"
                      onClick={() => void handleCopyAccount(a.key, a.value)}
                      className="px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-700 text-xs font-semibold text-slate-800 dark:text-neutral-200 cursor-pointer hover:border-emerald-400 transition"
                    >
                      {a.label}: <span className="font-mono">{a.value}</span>{" "}
                      <span className="text-emerald-600 dark:text-emerald-400">
                        {copiedKey === a.key ? "✓ কপি" : "📋"}
                      </span>
                    </button>
                  ))}
                {gateways.manualAccounts.note && (
                  <p className="w-full text-[11px] text-emerald-700 dark:text-emerald-300 mt-1">
                    ℹ️ {gateways.manualAccounts.note}
                  </p>
                )}
              </div>
            )}

          {/* Payment Receipt / Screenshot Upload (Click OR Ctrl+V paste) */}
          <div
            onPaste={(e) => {
              const files = extractFilesFromDataTransfer(e.clipboardData);
              if (files.length > 0) {
                e.preventDefault();
                void handleReceiptFiles(files);
              }
            }}
            className="rounded-xl border border-dashed border-slate-300 dark:border-neutral-700 bg-slate-50/70 dark:bg-neutral-950/60 p-3 flex flex-wrap items-center justify-between gap-3"
          >
            {receiptDataUrl ? (
              <div className="flex items-center gap-3 min-w-0">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={receiptDataUrl}
                  alt="Payment receipt preview"
                  className="w-14 h-14 rounded-lg object-cover border border-slate-200 dark:border-neutral-700 shrink-0"
                />
                <div className="min-w-0">
                  <p className="text-xs font-bold text-emerald-700 dark:text-emerald-300 truncate">
                    ✓ রসিদ সংযুক্ত: {receiptName || "receipt.jpg"}
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setReceiptDataUrl(null);
                      setReceiptName(null);
                      setReceiptError(null);
                    }}
                    className="mt-1 text-[11px] font-semibold text-rose-600 dark:text-rose-400 hover:underline cursor-pointer"
                  >
                    ✕ বাদ দিন
                  </button>
                </div>
              </div>
            ) : (
              <div className="text-xs text-slate-600 dark:text-neutral-300">
                <p className="font-semibold">📸 পেমেন্ট রসিদ / স্ক্রিনশট (ঐচ্ছিক, দ্রুত যাচাইয়ের জন্য)</p>
                <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                  ছবি আপলোড করুন অথবা স্ক্রিনশট কপি করে এখানে <span className="font-mono">Ctrl+V</span> চাপুন।
                </p>
              </div>
            )}

            <label className="px-3.5 py-2 rounded-xl bg-white dark:bg-neutral-900 border border-slate-300 dark:border-neutral-700 hover:border-blue-500 text-xs font-semibold text-slate-800 dark:text-neutral-100 cursor-pointer transition shrink-0 touch-manipulation select-none">
              {receiptDataUrl ? "🔄 পরিবর্তন করুন" : "🖼️ ছবি আপলোড"}
              <input
                type="file"
                accept="image/*"
                className="sr-only"
                onChange={(e) => {
                  const list = e.target.files ? Array.from(e.target.files) : [];
                  e.target.value = "";
                  if (list.length > 0) void handleReceiptFiles(list);
                }}
              />
            </label>
            {receiptError && (
              <p className="w-full text-[11px] font-medium text-rose-600 dark:text-rose-400">{receiptError}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-neutral-800">
            <button
              type="button"
              disabled={!gateways?.sslcommerzConfigured || sslBusy}
              onClick={() => void handleSslCheckout()}
              className={`px-4 py-2 rounded-xl text-xs font-bold border transition ${
                gateways?.sslcommerzConfigured
                  ? "bg-blue-600 hover:bg-blue-700 text-white border-blue-600 cursor-pointer"
                  : "bg-slate-50 dark:bg-neutral-950 text-slate-400 dark:text-neutral-500 border-dashed border-slate-300 dark:border-neutral-700 cursor-not-allowed"
              }`}
            >
              {gateways?.sslcommerzConfigured
                ? sslBusy
                  ? "SSLCommerz খুলছে…"
                  : "🔒 SSLCommerz অটো-পে"
                : "🔒 SSLCommerz (অপশনাল · কী বসালে চালু হবে)"}
            </button>

            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
            >
              {submitting ? "জমা হচ্ছে…" : "✓ ম্যানুয়াল অনুরোধ পাঠান"}
            </button>
          </div>
        </form>
      )}

      {/* Line-by-Line Usage Ledger */}
      <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs">
        <div className="px-4 py-3 border-b border-slate-100 dark:border-neutral-800 flex items-center justify-between">
          <h2 className="text-xs font-bold text-slate-800 dark:text-neutral-200">
            📜 খরচের হিসাব (লাইন-বাই-লাইন লেজার)
          </h2>
          <button
            type="button"
            onClick={() => void loadBilling()}
            className="text-xs font-semibold text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
          >
            ↻ রিফ্রেশ
          </button>
        </div>
        {loading ? (
          <div className="p-6 text-center text-xs text-slate-400">লোড হচ্ছে…</div>
        ) : !metering || metering.ledger.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-500 dark:text-neutral-400">
            এখনো কোনো লেজার এন্ট্রি নেই। মিটারিং চালু থাকলে প্রতিটি উত্তরের হিসাব এখানে সাথে সাথে উঠবে।
          </div>
        ) : (
          <div className="divide-y divide-slate-100 dark:divide-neutral-800 max-h-80 overflow-y-auto">
            {metering.ledger.map((row) => {
              const amt = Number(row.amountBdt);
              return (
                <div key={row.id} className="px-4 py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="text-base shrink-0">{ledgerIcon(row.tier, row.entryType)}</span>
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900 dark:text-white truncate">{row.note}</p>
                      <p className="text-[10px] text-slate-500 dark:text-neutral-400 font-mono truncate">
                        {row.channelType} {row.model ? `· ${row.model}` : ""} · {new Date(row.createdAt).toLocaleString("bn-BD")}
                      </p>
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <p
                      className={`font-mono font-bold ${
                        amt > 0
                          ? "text-emerald-600 dark:text-emerald-400"
                          : amt < 0
                          ? "text-amber-600 dark:text-amber-400"
                          : "text-blue-600 dark:text-blue-400"
                      }`}
                    >
                      {amt > 0 ? `+৳${amt.toFixed(2)}` : amt < 0 ? `-${poisha(amt)}` : "০ পয়সা"}
                    </p>
                    <p className="text-[10px] font-mono text-slate-400">
                      ব্যালেন্স ৳{Number(row.balanceAfterBdt).toFixed(2)}
                    </p>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Live Plan Usage Bars */}
      {activePlanObj && (
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
          {[
            { icon: "💬", label: "মেসেজ", used: usage.messages, limit: activePlanObj.monthlyMessagesLimit },
            { icon: "📞", label: "AI কল", used: usage.calls, limit: activePlanObj.monthlyCallsLimit },
            { icon: "🔗", label: "চ্যানেল", used: usage.channels, limit: activePlanObj.maxChannels },
            { icon: "👥", label: "সদস্য", used: usage.members, limit: activePlanObj.maxAgents },
          ].map((m) => (
            <div key={m.label} className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5 space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="text-slate-500 dark:text-neutral-400 font-semibold">{m.icon} {m.label}</span>
                <span className="font-bold font-mono text-slate-900 dark:text-white">{m.used}/{m.limit}</span>
              </div>
              <div className="h-1.5 rounded-full bg-slate-100 dark:bg-neutral-800 overflow-hidden">
                <div
                  className={`h-full rounded-full ${pct(m.used, m.limit) >= 90 ? "bg-red-500" : "bg-blue-600"}`}
                  style={{ width: `${Math.max(pct(m.used, m.limit), 3)}%` }}
                />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Compact Plans Grid */}
      {!loading && plans.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {plans.map((p) => {
            const isCurrent = p.slug === currentPlan;
            return (
              <div
                key={p.id}
                className={`rounded-2xl border p-5 bg-white dark:bg-neutral-900 flex flex-col justify-between gap-4 ${
                  isCurrent ? "border-blue-500 ring-1 ring-blue-500/20" : "border-slate-200 dark:border-neutral-800"
                }`}
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                      {p.slug === "free" ? "🌱" : p.slug === "pro" ? "🚀" : "👑"} {p.name}
                    </h2>
                    {isCurrent && (
                      <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">
                        চালু
                      </span>
                    )}
                  </div>
                  <p className="text-2xl font-extrabold text-slate-900 dark:text-white font-mono">
                    ৳{Number(p.priceBdt).toLocaleString("en-US")}
                    <span className="text-xs font-normal text-slate-500 font-sans"> / মাস</span>
                  </p>
                  <div className="flex flex-wrap gap-1.5 pt-2 border-t border-slate-100 dark:border-neutral-800 text-[11px] text-slate-600 dark:text-neutral-300">
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-neutral-800">💬 {p.monthlyMessagesLimit.toLocaleString("en-US")}</span>
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-neutral-800">📞 {p.monthlyCallsLimit}</span>
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-neutral-800">🔗 {p.maxChannels}</span>
                    <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-neutral-800">👥 {p.maxAgents}</span>
                  </div>
                </div>
                {!isCurrent && (p.slug === "pro" || p.slug === "enterprise") && (
                  <button
                    type="button"
                    onClick={() => setSelectedTarget(p.slug as "pro" | "enterprise")}
                    className="w-full py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold hover:opacity-90 cursor-pointer transition"
                  >
                    আপগ্রেড করুন
                  </button>
                )}
              </div>
            );
          })}
        </div>
      )}

      {/* Payment Requests History */}
      {payments.length > 0 && (
        <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden">
          <div className="px-4 py-3 border-b border-slate-100 dark:border-neutral-800 text-xs font-bold text-slate-700 dark:text-neutral-300">
            🧾 পেমেন্ট অনুরোধ ({payments.length})
          </div>
          <div className="divide-y divide-slate-100 dark:divide-neutral-800 text-xs">
            {payments.map((pay) => (
              <div key={pay.id} className="px-4 py-3 space-y-1.5">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <div>
                    <span className="font-bold text-slate-900 dark:text-white">
                      {pay.planSlug === "wallet_topup" || pay.planSlug === "token_topup"
                        ? "💰 ওয়ালেট / টোকেন রিচার্জ"
                        : pay.planSlug.toUpperCase()}
                    </span>
                    <span className="text-slate-500 ml-2 font-mono">
                      ৳{Number(pay.amountBdt).toLocaleString("en-US")} · {pay.paymentMethod.toUpperCase()} · {pay.trxId}
                    </span>
                    {pay.receiptDataUrl && (
                      <span className="ml-2 inline-flex items-center px-2 py-0.5 rounded bg-blue-100 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300 text-[10px] font-semibold">
                        🖼️ রসিদ সংযুক্ত
                      </span>
                    )}
                  </div>
                  <span
                    className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full self-start sm:self-auto ${
                      pay.status === "approved"
                        ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                        : pay.status === "pending"
                        ? "bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300"
                        : "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300"
                    }`}
                  >
                    {pay.status === "approved" ? "✓ অনুমোদিত" : pay.status === "pending" ? "⏳ যাচাই চলছে" : "✕ প্রত্যাখ্যাত"}
                  </span>
                </div>
                {pay.adminNote && (
                  <p
                    className={`text-[11px] px-3 py-1.5 rounded-lg border ${
                      pay.status === "rejected"
                        ? "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
                        : "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300"
                    }`}
                  >
                    <strong>{pay.status === "rejected" ? "বাতিলের কারণ:" : "অ্যাডমিন নোট:"}</strong> {pay.adminNote}
                  </p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
