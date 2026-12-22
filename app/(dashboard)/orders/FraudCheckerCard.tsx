"use client";

import { useState } from "react";

interface FraudCheckResult {
  phone: string;
  totalOrders: number;
  delivered: number;
  cancelled: number;
  returned: number;
  successRate: number;
  duplicate24h: boolean;
  recent24hCount: number;
  riskScore: number;
  riskLevel: "low" | "medium" | "high" | "new";
  labelBn: string;
  decision: string;
  requireAdvancePayment: boolean;
  advanceRequiredBdt: number;
  customerMessageBn: string;
  externalFraudApiConnected: boolean;
  courierApiConnected: boolean;
  connectedCouriers: string[];
}

export default function FraudCheckerCard() {
  const [phone, setPhone] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState<FraudCheckResult | null>(null);

  const handleCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = phone.trim();
    if (!cleaned) return;
    setLoading(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch(`/api/orders/fraud-check?phone=${encodeURIComponent(cleaned)}`);
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "যাচাই করতে সমস্যা হয়েছে।");
      } else {
        setResult(data as FraudCheckResult);
      }
    } catch {
      setError("নেটওয়ার্ক সমস্যা, আবার চেষ্টা করুন।");
    } finally {
      setLoading(false);
    }
  };

  const badgeTone =
    result?.riskLevel === "high"
      ? "bg-rose-100 text-rose-800 dark:bg-rose-950/50 dark:text-rose-300 border-rose-200 dark:border-rose-800"
      : result?.riskLevel === "medium"
      ? "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300 border-amber-200 dark:border-amber-800"
      : result?.riskLevel === "low"
      ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
      : "bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300 border-neutral-200 dark:border-neutral-700";

  return (
    <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 shadow-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
            <span>🛡️</span>
            <span>কাস্টমার ফ্রড চেকার (Fraud Score &amp; Duplicate Check)</span>
          </h2>
          <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
            ফোন নম্বর দিয়ে আপনার স্টোরের ডেলিভারি, রিটার্ন, বাতিল ও ২৪ ঘণ্টার ডুপ্লিকেট অর্ডার ঝুঁকি যাচাই করুন।
          </p>
        </div>
        <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-300 border border-amber-200 dark:border-amber-800">
          সোর্স: ইন্টারনাল অর্ডার হিস্ট্রি (বাহ্যিক কুরিয়ার ফ্রড API Phase 2)
        </span>
      </div>

      <form onSubmit={handleCheck} className="flex flex-col sm:flex-row gap-2">
        <input
          type="tel"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
          placeholder="017XXXXXXXX"
          className="flex-1 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3 py-2 text-xs font-mono"
        />
        <button
          type="submit"
          disabled={loading}
          className="px-4 py-2 rounded-xl bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-xs font-bold hover:opacity-90 disabled:opacity-50 cursor-pointer"
        >
          {loading ? "চেক হচ্ছে…" : "🔍 স্কোর দেখুন"}
        </button>
      </form>

      {error && <p className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}

      {result && (
        <div className={`rounded-xl border p-3.5 space-y-2.5 text-xs ${badgeTone}`}>
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <p className="font-bold">{result.labelBn}</p>
              <p className="text-[11px] opacity-80 font-mono">নম্বর: {result.phone}</p>
            </div>
            <div className="text-right">
              <span className="text-lg font-black">{result.riskScore}</span>
              <span className="text-[10px] block opacity-80">Risk Score / 100</span>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
            <div className="rounded-lg bg-white/70 dark:bg-black/20 p-2">
              <span className="block text-[10px] opacity-75">মোট অর্ডার</span>
              <span className="font-bold text-sm">{result.totalOrders}</span>
            </div>
            <div className="rounded-lg bg-white/70 dark:bg-black/20 p-2">
              <span className="block text-[10px] opacity-75">ডেলিভারি</span>
              <span className="font-bold text-sm text-emerald-700 dark:text-emerald-400">{result.delivered}</span>
            </div>
            <div className="rounded-lg bg-white/70 dark:bg-black/20 p-2">
              <span className="block text-[10px] opacity-75">রিটার্ন</span>
              <span className="font-bold text-sm text-orange-700 dark:text-orange-400">{result.returned}</span>
            </div>
            <div className="rounded-lg bg-white/70 dark:bg-black/20 p-2">
              <span className="block text-[10px] opacity-75">বাতিল</span>
              <span className="font-bold text-sm text-rose-700 dark:text-rose-400">{result.cancelled}</span>
            </div>
            <div className="rounded-lg bg-white/70 dark:bg-black/20 p-2">
              <span className="block text-[10px] opacity-75">সাকসেস রেট</span>
              <span className="font-bold text-sm">{result.successRate}%</span>
            </div>
          </div>

          {result.duplicate24h && (
            <p className="text-[11px] font-bold">
              ⚠️ সতর্কতা: গত ২৪ ঘণ্টায় এই নম্বর থেকে {result.recent24hCount}টি অর্ডার এসেছে (সম্ভাব্য ডুপ্লিকেট)!
            </p>
          )}
          {result.customerMessageBn && (
            <p className="text-[11px] opacity-90">সুপারিশ: {result.customerMessageBn}</p>
          )}
        </div>
      )}
    </div>
  );
}
