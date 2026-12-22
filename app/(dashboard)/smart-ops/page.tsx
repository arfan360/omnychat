"use client";

import { useCallback, useEffect, useState } from "react";

interface PendingSmartAction {
  id: string;
  toolName: string;
  actionSummary: string;
  status: string;
  createdAt: string;
}

interface ReadyOrder {
  id: string;
  orderNumber: string;
  customerName: string;
  deliveryCity: string;
  totalAmount: string;
  status: string;
}

interface ToneProfile {
  dialectLabelBn: string;
  sentiment: string;
  sentimentScore: number;
  energyLevel: string;
  speechRate: number;
  pitch: number;
  maxSentences: number;
  voiceStylePromptBn: string;
}

export default function SmartOpsPage() {
  const [tab, setTab] = useState<"pricing" | "fulfillment" | "tone">("pricing");
  const [actions, setActions] = useState<PendingSmartAction[]>([]);
  const [readyOrders, setReadyOrders] = useState<ReadyOrder[]>([]);
  const [toast, setToast] = useState("");
  const [busy, setBusy] = useState(false);

  // Voice Tone tester state
  const [sampleText, setSampleText] = useState("ভাই তাড়াতাড়ি বলেন, আজকেই আমার পাঞ্জাবিটা লাগবে!");
  const [rmsEnergy, setRmsEnergy] = useState(0.12);
  const [wpm, setWpm] = useState(165);
  const [toneResult, setToneResult] = useState<ToneProfile | null>(null);

  const loadAll = useCallback(async () => {
    const res = await fetch("/api/approvals/smart-actions");
    if (!res.ok) return;
    const data = await res.json();
    setActions(data.actions || []);
    setReadyOrders(data.readyOrders || []);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void loadAll(), 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  const proposePricing = async () => {
    setBusy(true);
    setToast("");
    try {
      const res = await fetch("/api/approvals/smart-actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "propose_pricing", saveAsPending: true }),
      });
      const data = await res.json();
      if (res.ok) {
        setToast(
          data.approvalsCreated > 0
            ? `✅ ${data.seasonTag}-এর জন্য ${data.approvalsCreated}টি দামের প্রস্তাব আপনার অনুমতির জন্য জমা হয়েছে!`
            : "বর্তমানে সব পণ্যের দাম ও স্টক ভারসাম্যপূর্ণ — নতুন কোনো প্রস্তাব নেই।"
        );
        await loadAll();
      } else {
        setToast(data.error || "প্রস্তাব তৈরি করা যায়নি।");
      }
    } finally {
      setBusy(false);
    }
  };

  const proposeFulfillment = async (orderId: string) => {
    setBusy(true);
    setToast("");
    try {
      const res = await fetch("/api/approvals/smart-actions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "propose_fulfillment", orderId }),
      });
      const data = await res.json();
      if (res.ok) {
        setToast(`✅ অর্ডার #${data.payload?.orderNumber}-এর 3PL পিকিং নির্দেশনা অনুমতির অপেক্ষায় জমা হয়েছে!`);
        await loadAll();
      } else {
        setToast(data.error || "প্রস্তাব জমা হয়নি।");
      }
    } finally {
      setBusy(false);
    }
  };

  const decide = async (actionId: string, decision: "approve" | "reject") => {
    setBusy(true);
    setToast("");
    try {
      const res = await fetch("/api/approvals/smart-actions", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actionId, decision }),
      });
      const data = await res.json();
      if (res.ok) {
        setToast(decision === "approve" ? "✅ অনুমোদিত এবং সফলভাবে কার্যকর হয়েছে!" : "❌ প্রস্তাবটি বাতিল করা হয়েছে (কোনো পরিবর্তন হয়নি)।");
        await loadAll();
      } else {
        setToast(data.error || "সিদ্ধান্ত কার্যকর হয়নি।");
      }
    } finally {
      setBusy(false);
    }
  };

  const testTone = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/approvals/smart-actions", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "analyze_tone", text: sampleText, rmsEnergy, wordsPerMinute: wpm }),
    });
    if (res.ok) {
      const data = await res.json();
      setToneResult(data.profile as ToneProfile);
    }
  };

  const pricingActions = actions.filter((a) => a.toolName === "dynamic_price_change");
  const fulfillmentActions = actions.filter((a) => a.toolName === "auto_fulfillment_dispatch");

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
          🧠 স্মার্ট অপস — অনুমোদন-ভিত্তিক AI কন্ট্রোল
        </h1>
        <p className="text-xs text-neutral-500 mt-1">
          ডায়নামিক প্রাইসিং ও 3PL ফুলফিলমেন্ট কখনোই আপনার অনুমতি ছাড়া কার্যকর হবে না — Approve করলে তবেই AI কাজটি করবে।
        </p>
      </div>

      {toast && (
        <div className="rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 px-3.5 py-2.5 text-xs font-semibold">
          {toast}
        </div>
      )}

      <div className="flex flex-wrap gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2 text-xs font-bold">
        {[
          { id: "pricing", label: `💰 ডায়নামিক প্রাইসিং (${pricingActions.length})` },
          { id: "fulfillment", label: `📦 অটো 3PL ফুলফিলমেন্ট (${fulfillmentActions.length})` },
          { id: "tone", label: "🎙️ ভয়েস টোন ও ডাইরেক্ট বিশ্লেষণ" },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as "pricing" | "fulfillment" | "tone")}
            className={`px-3 py-1.5 rounded-xl cursor-pointer ${
              tab === t.id
                ? "bg-neutral-900 text-white dark:bg-white dark:text-neutral-900"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-300"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === "pricing" && (
        <div className="space-y-4 text-xs">
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="font-bold text-sm">সিজন ও চাহিদা বিশ্লেষণ করে প্রস্তাব তৈরি করুন</h2>
              <p className="text-neutral-500 mt-0.5">স্টক ও গত ৩০ দিনের বিক্রি দেখে দাম/অফারের প্রস্তাব আপনার অনুমতির জন্য জমা হবে।</p>
            </div>
            <button
              onClick={proposePricing}
              disabled={busy}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer"
            >
              {busy ? "বিশ্লেষণ চলছে…" : "✨ প্রস্তাব তৈরি করুন"}
            </button>
          </div>

          <div className="space-y-2">
            {pricingActions.length === 0 ? (
              <p className="text-neutral-400">এখনো কোনো দামের প্রস্তাব নেই।</p>
            ) : (
              pricingActions.map((a) => (
                <div key={a.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="max-w-2xl">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800">{a.status}</span>
                    <p className="font-medium mt-1.5 leading-relaxed">{a.actionSummary}</p>
                  </div>
                  {a.status === "pending" && (
                    <div className="flex gap-2">
                      <button onClick={() => decide(a.id, "approve")} disabled={busy} className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">✅ অনুমতি দিন</button>
                      <button onClick={() => decide(a.id, "reject")} disabled={busy} className="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-700 font-bold cursor-pointer">বাতিল</button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "fulfillment" && (
        <div className="space-y-4 text-xs">
          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2.5">
            <h2 className="font-bold text-sm">প্রস্তুত অর্ডার থেকে 3PL পিকিং নির্দেশনা তৈরি করুন</h2>
            {readyOrders.length === 0 ? (
              <p className="text-neutral-400">কোনো pending/approved অর্ডার নেই।</p>
            ) : (
              readyOrders.map((o) => (
                <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2 border-b border-neutral-100 dark:border-neutral-800 last:border-0">
                  <span>
                    <b className="font-mono">{o.orderNumber}</b> • {o.customerName} ({o.deliveryCity}) • ৳{o.totalAmount}
                  </span>
                  <button
                    onClick={() => proposeFulfillment(o.id)}
                    disabled={busy}
                    className="px-3 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-semibold cursor-pointer"
                  >
                    3PL প্রস্তাব পাঠান
                  </button>
                </div>
              ))
            )}
          </div>

          <div className="space-y-2">
            {fulfillmentActions.length === 0 ? (
              <p className="text-neutral-400">এখনো কোনো 3PL অনুমোদনের প্রস্তাব নেই।</p>
            ) : (
              fulfillmentActions.map((a) => (
                <div key={a.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="max-w-2xl">
                    <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800">{a.status}</span>
                    <p className="font-medium mt-1.5 leading-relaxed">{a.actionSummary}</p>
                  </div>
                  {a.status === "pending" && (
                    <div className="flex gap-2">
                      <button onClick={() => decide(a.id, "approve")} disabled={busy} className="px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white font-bold cursor-pointer">✅ 3PL-এ পাঠান</button>
                      <button onClick={() => decide(a.id, "reject")} disabled={busy} className="px-3 py-1.5 rounded-xl bg-rose-100 text-rose-700 font-bold cursor-pointer">বাতিল</button>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {tab === "tone" && (
        <div className="space-y-4 text-xs">
          <form onSubmit={testTone} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
            <h2 className="font-bold text-sm">রিয়েল-টাইম ভয়েস টোন ও আঞ্চলিক ভাষা টেস্টার</h2>
            <textarea
              required
              rows={2}
              value={sampleText}
              onChange={(e) => setSampleText(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="space-y-1">
                <span className="font-semibold">কণ্ঠের তীব্রতা (RMS Energy): {rmsEnergy.toFixed(2)}</span>
                <input type="range" min={0.01} max={0.35} step={0.01} value={rmsEnergy} onChange={(e) => setRmsEnergy(Number(e.target.value))} className="w-full" />
              </label>
              <label className="space-y-1">
                <span className="font-semibold">কথা বলার গতি (WPM): {wpm}</span>
                <input type="range" min={60} max={220} step={5} value={wpm} onChange={(e) => setWpm(Number(e.target.value))} className="w-full" />
              </label>
            </div>
            <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold cursor-pointer">
              🔍 টোন ও গতি বিশ্লেষণ করুন
            </button>
          </form>

          {toneResult && (
            <div className="rounded-2xl border border-blue-200 dark:border-blue-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
                <div className="rounded-xl bg-neutral-50 dark:bg-neutral-800 p-2.5">
                  <span className="text-[10px] text-neutral-400 block">ভাষা / টান</span>
                  <b className="text-sm">{toneResult.dialectLabelBn}</b>
                </div>
                <div className="rounded-xl bg-neutral-50 dark:bg-neutral-800 p-2.5">
                  <span className="text-[10px] text-neutral-400 block">মুড</span>
                  <b className="text-sm uppercase">{toneResult.sentiment}</b>
                </div>
                <div className="rounded-xl bg-neutral-50 dark:bg-neutral-800 p-2.5">
                  <span className="text-[10px] text-neutral-400 block">AI স্পিচ গতি</span>
                  <b className="text-sm text-blue-600">{toneResult.speechRate}x</b>
                </div>
                <div className="rounded-xl bg-neutral-50 dark:bg-neutral-800 p-2.5">
                  <span className="text-[10px] text-neutral-400 block">Pitch</span>
                  <b className="text-sm">{toneResult.pitch}</b>
                </div>
                <div className="rounded-xl bg-neutral-50 dark:bg-neutral-800 p-2.5">
                  <span className="text-[10px] text-neutral-400 block">সর্বোচ্চ বাক্য</span>
                  <b className="text-sm">{toneResult.maxSentences}</b>
                </div>
              </div>
              <p className="bg-blue-50/70 dark:bg-blue-950/30 p-3 rounded-xl font-medium text-blue-900 dark:text-blue-200">
                AI রিয়েল-টাইম নির্দেশনা: {toneResult.voiceStylePromptBn}
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
