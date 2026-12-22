"use client";

import { useCallback, useEffect, useState } from "react";

interface ProfitSummary {
  totalOrders: number;
  deliveredCount: number;
  returnedCount: number;
  cancelledCount: number;
  grossRevenue: number;
  cogs: number;
  deliveryCost: number;
  returnLoss: number;
  adSpend: number;
  netProfit: number;
}

interface SpendRow {
  id: string;
  spendDate: string;
  platform: string;
  amountBdt: string;
  note: string | null;
}

export default function ProfitPage() {
  const [summary, setSummary] = useState<ProfitSummary | null>(null);
  const [entries, setEntries] = useState<SpendRow[]>([]);
  const [spendDate, setSpendDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [platform, setPlatform] = useState<"facebook" | "tiktok" | "google">("facebook");
  const [amountBdt, setAmountBdt] = useState("");
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/profit?days=30");
    if (!res.ok) return;
    const data = await res.json();
    setSummary(data.summary);
    setEntries(data.adSpendEntries || []);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);

  const saveSpend = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/profit", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ spendDate, platform, amountBdt: Number(amountBdt), note }),
    });
    if (res.ok) {
      setAmountBdt("");
      setNote("");
      await load();
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
          💹 Net Profit Tracker (আসল লাভ-ক্ষতির হিসাব — গত ৩০ দিন)
        </h1>
        <p className="text-xs text-neutral-500 mt-1">
          বিক্রি থেকে কেনা দাম (COGS), ডেলিভারি চার্জ, রিটার্ন লস এবং ফেসবুক/টিকটক অ্যাড খরচ বাদ দিয়ে নিট লাভ দেখুন।
        </p>
      </div>

      {summary && (
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 text-xs">
          {[
            { label: "ডেলিভার্ড বিক্রি", value: `৳${summary.grossRevenue.toLocaleString()}`, tone: "text-blue-600" },
            { label: "পণ্যের কেনা দাম", value: `-৳${summary.cogs.toLocaleString()}`, tone: "text-neutral-700 dark:text-neutral-300" },
            { label: "ডেলিভারি খরচ", value: `-৳${summary.deliveryCost.toLocaleString()}`, tone: "text-amber-600" },
            { label: "রিটার্ন লস", value: `-৳${summary.returnLoss.toLocaleString()}`, tone: "text-orange-600" },
            { label: "অ্যাড খরচ", value: `-৳${summary.adSpend.toLocaleString()}`, tone: "text-rose-600" },
            { label: "আসল নিট লাভ", value: `৳${summary.netProfit.toLocaleString()}`, tone: summary.netProfit >= 0 ? "text-emerald-600" : "text-rose-600" },
          ].map((card) => (
            <div key={card.label} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4">
              <p className="text-[11px] text-neutral-500">{card.label}</p>
              <p className={`text-lg font-black mt-1 ${card.tone}`}>{card.value}</p>
            </div>
          ))}
        </div>
      )}

      <form onSubmit={saveSpend} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 grid grid-cols-1 sm:grid-cols-5 gap-2 text-xs">
        <input type="date" required value={spendDate} onChange={(e) => setSpendDate(e.target.value)} className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
        <select value={platform} onChange={(e) => setPlatform(e.target.value as "facebook" | "tiktok" | "google")} className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5">
          <option value="facebook">Facebook Ads</option>
          <option value="tiktok">TikTok Ads</option>
          <option value="google">Google Ads</option>
        </select>
        <input type="number" min={0} required placeholder="অ্যাড খরচ (৳)" value={amountBdt} onChange={(e) => setAmountBdt(e.target.value)} className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono" />
        <input placeholder="নোট (ঐচ্ছিক)" value={note} onChange={(e) => setNote(e.target.value)} className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
        <button type="submit" className="rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold px-4 py-2 cursor-pointer">+ অ্যাড খরচ যোগ</button>
      </form>

      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2 text-xs">
        <h2 className="font-bold text-sm">দৈনিক অ্যাড খরচ হিস্ট্রি</h2>
        {entries.length === 0 ? (
          <p className="text-neutral-400">এখনো কোনো অ্যাড খরচ যোগ করা হয়নি।</p>
        ) : (
          entries.map((en) => (
            <div key={en.id} className="flex justify-between py-2 border-b border-neutral-100 dark:border-neutral-800 last:border-0">
              <span>{en.spendDate} • <b className="uppercase">{en.platform}</b> {en.note ? `(${en.note})` : ""}</span>
              <span className="font-mono font-bold text-rose-600">৳{Number(en.amountBdt).toLocaleString()}</span>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
