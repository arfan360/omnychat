"use client";

import { useCallback, useEffect, useState } from "react";

interface PlanRow {
  id: string;
  slug: string;
  name: string;
  priceBdt: string;
  monthlyMessagesLimit: number;
  monthlyCallsLimit: number;
  maxChannels: number;
  maxAgents: number;
  description: string;
  isActive: boolean;
  sortOrder: number;
}

export default function AdminPlansPanel() {
  const [plans, setPlans] = useState<PlanRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [toast, setToast] = useState<{ ok: boolean; msg: string } | null>(null);

  // Create form
  const [slug, setSlug] = useState("");
  const [name, setName] = useState("");
  const [priceBdt, setPriceBdt] = useState("999");
  const [msgLimit, setMsgLimit] = useState("5000");
  const [callLimit, setCallLimit] = useState("200");
  const [maxChannels, setMaxChannels] = useState("5");
  const [maxAgents, setMaxAgents] = useState("5");
  const [description, setDescription] = useState("");

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/admin/plans", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setPlans((d.plans || []) as PlanRow[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(t);
  }, [load]);

  const createPlan = async (e: React.FormEvent) => {
    e.preventDefault();
    setToast(null);
    const res = await fetch("/api/admin/plans", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        slug: slug.trim(),
        name: name.trim(),
        priceBdt: Number(priceBdt),
        monthlyMessagesLimit: Number(msgLimit),
        monthlyCallsLimit: Number(callLimit),
        maxChannels: Number(maxChannels),
        maxAgents: Number(maxAgents),
        description: description.trim(),
      }),
    });
    const d = await res.json().catch(() => ({}));
    if (!res.ok) {
      setToast({ ok: false, msg: d.error || "প্ল্যান তৈরি করা যায়নি।" });
      return;
    }
    setSlug("");
    setName("");
    setDescription("");
    setToast({ ok: true, msg: `✅ নতুন প্ল্যান "${d.plan.name}" তৈরি হয়েছে!` });
    await load();
  };

  const updateLocal = (id: string, patch: Partial<PlanRow>) => {
    setPlans((prev) => prev.map((p) => (p.id === id ? { ...p, ...patch } : p)));
  };

  const savePlan = async (plan: PlanRow) => {
    setBusyId(plan.id);
    setToast(null);
    try {
      const res = await fetch("/api/admin/plans", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: plan.id,
          name: plan.name,
          priceBdt: Number(plan.priceBdt),
          monthlyMessagesLimit: Number(plan.monthlyMessagesLimit),
          monthlyCallsLimit: Number(plan.monthlyCallsLimit),
          maxChannels: Number(plan.maxChannels),
          maxAgents: Number(plan.maxAgents),
          description: plan.description,
          isActive: plan.isActive,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) setToast({ ok: false, msg: d.error || "আপডেট ব্যর্থ।" });
      else {
        setToast({ ok: true, msg: `✅ "${plan.name}" প্ল্যান সেভ হয়েছে!` });
        await load();
      }
    } finally {
      setBusyId(null);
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

      {/* Create New Plan */}
      <form
        onSubmit={(e) => void createPlan(e)}
        className="rounded-2xl border border-neutral-800 bg-neutral-900/70 p-5 space-y-3"
      >
        <h2 className="text-sm font-bold text-white">📦 নতুন ডাইনামিক প্ল্যান / প্যাকেজ তৈরি করুন</h2>
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
          <input required value={slug} onChange={(e) => setSlug(e.target.value)} placeholder="slug (যেমন: starter)" className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white" />
          <input required value={name} onChange={(e) => setName(e.target.value)} placeholder="প্ল্যানের নাম" className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white" />
          <input required type="number" min={0} value={priceBdt} onChange={(e) => setPriceBdt(e.target.value)} placeholder="মাসিক দাম (৳)" className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono" />
          <input required type="number" min={1} value={msgLimit} onChange={(e) => setMsgLimit(e.target.value)} placeholder="মাসিক মেসেজ লিমিট" className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono" />
          <input required type="number" min={0} value={callLimit} onChange={(e) => setCallLimit(e.target.value)} placeholder="মাসিক কল লিমিট" className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono" />
          <input required type="number" min={1} value={maxChannels} onChange={(e) => setMaxChannels(e.target.value)} placeholder="সর্বোচ্চ চ্যানেল" className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono" />
          <input required type="number" min={1} value={maxAgents} onChange={(e) => setMaxAgents(e.target.value)} placeholder="সর্বোচ্চ সদস্য" className="px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono" />
          <button type="submit" className="px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer">
            + প্ল্যান তৈরি করুন
          </button>
        </div>
        <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="প্ল্যানের সংক্ষিপ্ত বিবরণ (ঐচ্ছিক)" className="w-full px-3 py-2 rounded-lg bg-neutral-950 border border-neutral-700 text-white" />
      </form>

      {/* Existing Plans Editor */}
      <div className="rounded-2xl border border-neutral-800 bg-neutral-900/70 overflow-hidden">
        <div className="px-5 py-3 border-b border-neutral-800 flex items-center justify-between">
          <h3 className="text-sm font-bold text-white">বিদ্যমান প্ল্যান ও লিমিট ({plans.length})</h3>
          <button type="button" onClick={() => void load()} className="px-3 py-1 rounded-lg bg-neutral-800 text-neutral-200 cursor-pointer">
            ↻ রিফ্রেশ
          </button>
        </div>
        {loading ? (
          <div className="p-6 text-center text-neutral-500">লোড হচ্ছে…</div>
        ) : plans.length === 0 ? (
          <div className="p-6 text-center text-neutral-500">কোনো প্ল্যান পাওয়া যায়নি।</div>
        ) : (
          <div className="divide-y divide-neutral-800">
            {plans.map((p) => (
              <div key={p.id} className="p-4 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-[10px] uppercase px-2 py-0.5 rounded bg-blue-500/20 text-blue-300 font-bold">
                      {p.slug}
                    </span>
                    <input
                      value={p.name}
                      onChange={(e) => updateLocal(p.id, { name: e.target.value })}
                      className="px-2.5 py-1 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-bold"
                    />
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => updateLocal(p.id, { isActive: !p.isActive })}
                      className={`px-2.5 py-1 rounded-lg font-bold cursor-pointer ${
                        p.isActive ? "bg-emerald-600/20 text-emerald-300" : "bg-neutral-800 text-neutral-400"
                      }`}
                    >
                      {p.isActive ? "● চালু" : "○ বন্ধ"}
                    </button>
                    <button
                      type="button"
                      disabled={busyId === p.id}
                      onClick={() => void savePlan(p)}
                      className="px-3.5 py-1 rounded-lg bg-blue-600 hover:bg-blue-500 text-white font-bold cursor-pointer disabled:opacity-50"
                    >
                      💾 সেভ
                    </button>
                  </div>
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400">দাম (৳)</span>
                    <input type="number" value={p.priceBdt} onChange={(e) => updateLocal(p.id, { priceBdt: e.target.value })} className="w-full px-2.5 py-1 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400">মেসেজ লিমিট</span>
                    <input type="number" value={p.monthlyMessagesLimit} onChange={(e) => updateLocal(p.id, { monthlyMessagesLimit: Number(e.target.value) })} className="w-full px-2.5 py-1 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400">কল লিমিট</span>
                    <input type="number" value={p.monthlyCallsLimit} onChange={(e) => updateLocal(p.id, { monthlyCallsLimit: Number(e.target.value) })} className="w-full px-2.5 py-1 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400">সর্বোচ্চ চ্যানেল</span>
                    <input type="number" value={p.maxChannels} onChange={(e) => updateLocal(p.id, { maxChannels: Number(e.target.value) })} className="w-full px-2.5 py-1 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono" />
                  </label>
                  <label className="space-y-1">
                    <span className="text-[10px] text-neutral-400">সর্বোচ্চ সদস্য</span>
                    <input type="number" value={p.maxAgents} onChange={(e) => updateLocal(p.id, { maxAgents: Number(e.target.value) })} className="w-full px-2.5 py-1 rounded-lg bg-neutral-950 border border-neutral-700 text-white font-mono" />
                  </label>
                </div>
                <input
                  value={p.description}
                  onChange={(e) => updateLocal(p.id, { description: e.target.value })}
                  placeholder="বিবরণ"
                  className="w-full px-2.5 py-1 rounded-lg bg-neutral-950 border border-neutral-700 text-neutral-300"
                />
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
