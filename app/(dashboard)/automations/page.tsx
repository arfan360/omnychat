"use client";

import { useState, useEffect, useCallback } from "react";
import SystemMapGuide from "../SystemMapGuide";

interface RuleItem {
  id: string;
  name: string;
  channelType: string;
  triggerType: string;
  triggerKeyword: string | null;
  replyTemplate: string;
  delayMinutes: number;
  isActive: boolean;
  hitCount: number;
}

interface CannedItem {
  id: string;
  shortcut: string;
  title: string;
  body: string;
}

interface FraudResult {
  phone: string;
  totalOrders: number;
  delivered: number;
  cancelled: number;
  returned: number;
  riskScore: number;
  riskLevel: "low" | "medium" | "high" | "new";
  labelBn: string;
  courierApiConnected: boolean;
}

export default function AutomationsPage() {
  const [tab, setTab] = useState<"flows" | "macros" | "fraud">("flows");
  const [rules, setRules] = useState<RuleItem[]>([]);
  const [macros, setMacros] = useState<CannedItem[]>([]);
  const [msg, setMsg] = useState<string | null>(null);

  // New rule state
  const [rName, setRName] = useState("");
  const [rChannel, setRChannel] = useState("facebook");
  const [rTrigger, setRTrigger] = useState("comment_keyword");
  const [rKeyword, setRKeyword] = useState("");
  const [rReply, setRReply] = useState("");
  const [rDelay, setRDelay] = useState(0);

  // New canned reply state
  const [mShortcut, setMShortcut] = useState("");
  const [mTitle, setMTitle] = useState("");
  const [mBody, setMBody] = useState("");

  // Fraud check state
  const [fraudPhone, setFraudPhone] = useState("");
  const [fraudRes, setFraudRes] = useState<FraudResult | null>(null);
  const [fraudLoading, setFraudLoading] = useState(false);

  const loadAll = useCallback(async () => {
    const [rRes, mRes] = await Promise.all([
      fetch("/api/automations", { cache: "no-store" }),
      fetch("/api/canned-replies", { cache: "no-store" }),
    ]);
    if (rRes.ok) {
      const d = await rRes.json();
      setRules(d.rules || []);
    }
    if (mRes.ok) {
      const d = await mRes.json();
      setMacros(d.items || []);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void loadAll(), 0);
    return () => window.clearTimeout(t);
  }, [loadAll]);

  const handleCreateRule = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/automations", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        name: rName.trim(),
        channelType: rChannel,
        triggerType: rTrigger,
        triggerKeyword: rKeyword.trim() || undefined,
        replyTemplate: rReply.trim(),
        delayMinutes: Number(rDelay) || 0,
      }),
    });
    if (res.ok) {
      setRName("");
      setRKeyword("");
      setRReply("");
      setRDelay(0);
      setMsg("অটোমেশন ফ্লো সফলভাবে তৈরি হয়েছে।");
      await loadAll();
    }
  };

  const handleToggleRule = async (id: string, isActive: boolean) => {
    await fetch("/api/automations", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, isActive }),
    });
    await loadAll();
  };

  const handleDeleteRule = async (id: string) => {
    await fetch(`/api/automations?id=${id}`, { method: "DELETE" });
    await loadAll();
  };

  const handleCreateMacro = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/canned-replies", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ shortcut: mShortcut.trim(), title: mTitle.trim(), body: mBody.trim() }),
    });
    if (res.ok) {
      setMShortcut("");
      setMTitle("");
      setMBody("");
      setMsg("কুইক রিপ্লাই সেভ হয়েছে।");
      await loadAll();
    }
  };

  const handleDeleteMacro = async (id: string) => {
    await fetch(`/api/canned-replies?id=${id}`, { method: "DELETE" });
    await loadAll();
  };

  const handleFraudCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    setFraudLoading(true);
    setFraudRes(null);
    try {
      const res = await fetch(`/api/orders/fraud-check?phone=${encodeURIComponent(fraudPhone.trim())}`);
      if (res.ok) setFraudRes(await res.json());
    } finally {
      setFraudLoading(false);
    }
  };

  return (
    <div className="p-4 md:p-6 max-w-5xl mx-auto space-y-5">
      <div className="border-b border-slate-200 dark:border-neutral-800 pb-4">
        <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
          অটোমেশন, কুইক রিপ্লাই ও ফ্রড চেক
        </h1>
        <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
          কমেন্ট-টু-DM ফ্লো, অ্যাবান্ডনড অর্ডার ফলো-আপ, সেভ করা দ্রুত উত্তর এবং কুরিয়ার ফেক অর্ডার যাচাই।
        </p>
      </div>

      {msg && (
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-800 dark:text-emerald-200 flex justify-between">
          <span>{msg}</span>
          <button type="button" onClick={() => setMsg(null)} className="cursor-pointer font-bold">✕</button>
        </div>
      )}

      <div className="flex items-center gap-1 p-1 rounded-xl bg-slate-100 dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 w-fit">
        {([
          { id: "flows", label: `কমেন্ট-টু-DM ও ফলো-আপ (${rules.length})` },
          { id: "macros", label: `কুইক রিপ্লাই (${macros.length})` },
          { id: "fraud", label: "ফ্রড চেক" },
        ] as const).map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold cursor-pointer transition ${
              tab === t.id
                ? "bg-white dark:bg-neutral-800 text-slate-900 dark:text-white shadow-2xs"
                : "text-slate-500 dark:text-neutral-400"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* TAB 1: Comment-to-DM & Follow-Up */}
      {tab === "flows" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form onSubmit={(e) => void handleCreateRule(e)} className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">নতুন অটোমেশন রুল</h2>
            <input required value={rName} onChange={(e) => setRName(e.target.value)} placeholder="রুলের নাম (যেমন: দাম কমেন্ট → DM)" className="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs" />
            <div className="grid grid-cols-2 gap-2">
              <select value={rChannel} onChange={(e) => setRChannel(e.target.value)} className="rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 px-2.5 py-2 text-xs">
                <option value="all">সব চ্যানেল</option>
                <option value="facebook">Facebook</option>
                <option value="instagram">Instagram</option>
                <option value="whatsapp">WhatsApp</option>
                <option value="telegram">Telegram</option>
                <option value="website_chat">Website Chat</option>
              </select>
              <select value={rTrigger} onChange={(e) => setRTrigger(e.target.value)} className="rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 px-2.5 py-2 text-xs">
                <option value="comment_keyword">কমেন্ট কীওয়ার্ড → DM</option>
                <option value="message_keyword">মেসেজ কীওয়ার্ড</option>
                <option value="abandoned_order">অ্যাবান্ডনড অর্ডার</option>
                <option value="follow_up">ফলো-আপ রিমাইন্ডার</option>
              </select>
            </div>
            <input value={rKeyword} onChange={(e) => setRKeyword(e.target.value)} placeholder="কীওয়ার্ড (কমা দিয়ে, যেমন: price,দাম,pp)" className="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs" />
            <textarea required rows={3} value={rReply} onChange={(e) => setRReply(e.target.value)} placeholder="অটো রিপ্লাই বার্তা..." className="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs" />
            <div className="flex items-center justify-between gap-2">
              <label className="text-[11px] text-slate-500 flex items-center gap-1.5">
                বিলম্ব (মিনিট):
                <input type="number" min={0} max={10080} value={rDelay} onChange={(e) => setRDelay(Number(e.target.value))} className="w-16 rounded border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-2 py-1 text-xs" />
              </label>
              <button type="submit" className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer">
                + যোগ করুন
              </button>
            </div>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {rules.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 dark:border-neutral-800 p-8 text-center text-xs text-slate-400">
                এখনো কোনো অটোমেশন রুল নেই।
              </div>
            ) : (
              rules.map((r) => (
                <div key={r.id} className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex items-start justify-between gap-3">
                  <div className="space-y-1 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-bold text-slate-900 dark:text-white">{r.name}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 uppercase">{r.channelType}</span>
                      <span className="text-[10px] px-2 py-0.5 rounded bg-blue-50 dark:bg-blue-950/60 text-blue-700 dark:text-blue-300">{r.triggerType}</span>
                    </div>
                    {r.triggerKeyword && <p className="text-[11px] text-slate-500">কীওয়ার্ড: <span className="font-mono">{r.triggerKeyword}</span></p>}
                    <p className="text-xs text-slate-600 dark:text-neutral-300">{r.replyTemplate}</p>
                    {r.delayMinutes > 0 && <p className="text-[10px] text-slate-400">{r.delayMinutes} মিনিট পরে পাঠাবে</p>}
                  </div>
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button type="button" onClick={() => void handleToggleRule(r.id, !r.isActive)} className={`px-2.5 py-1 rounded-lg text-[10px] font-bold cursor-pointer ${r.isActive ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300" : "bg-slate-100 text-slate-500 dark:bg-neutral-800"}`}>
                      {r.isActive ? "চালু" : "বন্ধ"}
                    </button>
                    <button type="button" onClick={() => void handleDeleteRule(r.id)} className="px-2 py-1 text-[11px] text-red-500 cursor-pointer">মুছুন</button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 2: Canned Replies */}
      {tab === "macros" && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          <form onSubmit={(e) => void handleCreateMacro(e)} className="lg:col-span-5 rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">নতুন কুইক রিপ্লাই</h2>
            <input required value={mShortcut} onChange={(e) => setMShortcut(e.target.value)} placeholder="শর্টকাট (যেমন: delivery)" className="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs font-mono" />
            <input required value={mTitle} onChange={(e) => setMTitle(e.target.value)} placeholder="শিরোনাম (যেমন: ডেলিভারি চার্জ)" className="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs" />
            <textarea required rows={3} value={mBody} onChange={(e) => setMBody(e.target.value)} placeholder="দ্রুত উত্তর বার্তা..." className="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs" />
            <button type="submit" className="w-full py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer">
              সেভ করুন
            </button>
          </form>

          <div className="lg:col-span-7 space-y-2.5">
            {macros.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-200 dark:border-neutral-800 p-8 text-center text-xs text-slate-400">
                এখনো কোনো কুইক রিপ্লাই নেই।
              </div>
            ) : (
              macros.map((m) => (
                <div key={m.id} className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex items-start justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded bg-slate-100 dark:bg-neutral-800 text-slate-800 dark:text-neutral-200">/{m.shortcut}</span>
                      <span className="text-xs font-bold text-slate-900 dark:text-white">{m.title}</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-neutral-300">{m.body}</p>
                  </div>
                  <button type="button" onClick={() => void handleDeleteMacro(m.id)} className="text-[11px] text-red-500 cursor-pointer">মুছুন</button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {/* TAB 3: Courier Fraud Checker */}
      {tab === "fraud" && (
        <div className="max-w-xl space-y-4">
          <form onSubmit={(e) => void handleFraudCheck(e)} className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-3">
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">কাস্টমার অর্ডার ও ফেক-অর্ডার ঝুঁকি যাচাই</h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              কাস্টমারের ফোন নম্বর দিয়ে ডেলিভারি ও রিটার্ন ইতিহাস চেক করুন।
            </p>
            <div className="flex gap-2">
              <input required value={fraudPhone} onChange={(e) => setFraudPhone(e.target.value)} placeholder="017XXXXXXXX" className="flex-1 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3.5 py-2.5 text-sm font-mono" />
              <button type="submit" disabled={fraudLoading} className="px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer">
                {fraudLoading ? "চেক হচ্ছে…" : "যাচাই করুন"}
              </button>
            </div>
          </form>

          {fraudRes && (
            <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-slate-900 dark:text-white font-mono">{fraudRes.phone}</span>
                <span className={`text-xs font-bold px-2.5 py-1 rounded-full ${
                  fraudRes.riskLevel === "high" ? "bg-red-100 text-red-700" :
                  fraudRes.riskLevel === "medium" ? "bg-amber-100 text-amber-700" :
                  "bg-emerald-100 text-emerald-700"
                }`}>
                  {fraudRes.labelBn} (স্কোর: {fraudRes.riskScore}/100)
                </span>
              </div>
              <div className="grid grid-cols-4 gap-2 text-center text-xs">
                <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-neutral-950"><p className="font-bold text-base">{fraudRes.totalOrders}</p><p className="text-slate-500">মোট</p></div>
                <div className="p-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30"><p className="font-bold text-base text-emerald-700 dark:text-emerald-300">{fraudRes.delivered}</p><p className="text-slate-500">ডেলিভারড</p></div>
                <div className="p-2.5 rounded-xl bg-amber-50 dark:bg-amber-950/30"><p className="font-bold text-base text-amber-700 dark:text-amber-300">{fraudRes.cancelled}</p><p className="text-slate-500">বাতিল</p></div>
                <div className="p-2.5 rounded-xl bg-red-50 dark:bg-red-950/30"><p className="font-bold text-base text-red-700 dark:text-red-300">{fraudRes.returned}</p><p className="text-slate-500">রিটার্ন</p></div>
              </div>
              {!fraudRes.courierApiConnected && (
                <p className="text-[11px] text-slate-500">
                  নোট: এটি আপনার দোকানের নিজস্ব অর্ডার ইতিহাস থেকে হিসাব করা হয়েছে। Steadfast/Pathao API কী যুক্ত করলে বাহ্যিক কুরিয়ার ডেটাও যুক্ত হবে।
                </p>
              )}
            </div>
          )}
        </div>
      )}

      <SystemMapGuide />
    </div>
  );
}
