"use client";

import { useCallback, useEffect, useState } from "react";

interface SpecialistInfo {
  role: string;
  titleBn: string;
  titleEn: string;
  icon: string;
  complexity: string;
  descriptionBn: string;
}

interface SupervisorReply {
  routedRole: string;
  specialist: { role: string; titleBn: string; icon: string };
  tone: { dialectLabelBn: string; sentiment: string; sentimentScore: number };
  routingMeta?: { provider: string; model: string; tier: string };
  reply: string;
}

interface WorkflowRow {
  id: string;
  name: string;
  triggerType: string;
  triggerKeyword: string | null;
  replyTemplate: string;
  isActive: boolean;
}

interface TemplatePack {
  id: string;
  category: string;
  titleBn: string;
  descriptionBn: string;
  priceBdt: number;
}

const TRIGGER_LABELS: Record<string, string> = {
  order_over_amount: "অর্ডার অ্যামাউন্ট সীমা ছাড়ালে",
  high_risk_order: "হাই-রিস্ক অর্ডার শনাক্ত হলে",
  comment_keyword: "ফেসবুক কমেন্ট কীওয়ার্ড",
  message_keyword: "ইনবক্স মেসেজ কীওয়ার্ড",
  abandoned_order: "অসম্পূর্ণ অর্ডার",
};

const ACTION_LABELS: Record<string, string> = {
  notify_whatsapp: "মালিককে WhatsApp অ্যালার্ট",
  tag_vip: "VIP ট্যাগ দিন",
  hold_for_advance: "অ্যাডভান্সের জন্য Hold",
  log_sheet: "Sheet-এ যোগ",
  create_ticket: "সাপোর্ট টিকিট খুলুন",
  send_reply: "অটো রিপ্লাই পাঠান",
};

function parseVisualWorkflow(w: WorkflowRow): { trigger: string; condition: string; actions: string[] } {
  try {
    const parsed = JSON.parse(w.replyTemplate) as {
      kind?: string;
      triggerType?: string;
      conditionValue?: string;
      actions?: string[];
    };
    if (parsed && parsed.kind === "visual_workflow") {
      return {
        trigger: parsed.triggerType || w.triggerType,
        condition: parsed.conditionValue || w.triggerKeyword || "যেকোনো",
        actions: Array.isArray(parsed.actions) ? parsed.actions : [],
      };
    }
  } catch {
    // Plain legacy automation rule
  }
  return {
    trigger: w.triggerType,
    condition: w.triggerKeyword || "সব",
    actions: ["send_reply"],
  };
}

export default function SupervisorHubPage() {
  const [tab, setTab] = useState<"team" | "workflows" | "marketplace">("team");
  const [specialists, setSpecialists] = useState<SpecialistInfo[]>([]);
  const [activeKeysCount, setActiveKeysCount] = useState(0);
  const [primaryProvider, setPrimaryProvider] = useState<string | null>(null);

  // Team prompt state
  const [selectedRole, setSelectedRole] = useState<string>("auto");
  const [prompt, setPrompt] = useState("");
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<SupervisorReply | null>(null);
  const [error, setError] = useState("");

  // Workflows state
  const [workflows, setWorkflows] = useState<WorkflowRow[]>([]);
  const [wfName, setWfName] = useState("");
  const [wfTrigger, setWfTrigger] = useState("order_over_amount");
  const [wfCond, setWfCond] = useState("5000");
  const [wfActions, setWfActions] = useState<string[]>(["notify_whatsapp", "tag_vip"]);

  // Marketplace state
  const [packs, setPacks] = useState<TemplatePack[]>([]);
  const [toast, setToast] = useState("");

  const loadAll = useCallback(async () => {
    const [sRes, wRes, mRes] = await Promise.all([
      fetch("/api/supervisor"),
      fetch("/api/workflows"),
      fetch("/api/marketplace"),
    ]);
    if (sRes.ok) {
      const sd = await sRes.json();
      setSpecialists(sd.specialists || []);
      setActiveKeysCount(sd.activeKeysCount || 0);
      setPrimaryProvider(sd.primaryProvider || null);
    }
    if (wRes.ok) setWorkflows(((await wRes.json()).workflows || []) as WorkflowRow[]);
    if (mRes.ok) setPacks(((await mRes.json()).packs || []) as TemplatePack[]);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void loadAll(), 0);
    return () => window.clearTimeout(id);
  }, [loadAll]);

  const runTask = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim()) return;
    setRunning(true);
    setError("");
    setResult(null);
    try {
      const res = await fetch("/api/supervisor", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, role: selectedRole }),
      });
      const data = await res.json();
      if (!res.ok) setError(data.error || "সমস্যা হয়েছে।");
      else setResult(data as SupervisorReply);
    } catch {
      setError("নেটওয়ার্ক সমস্যা।");
    } finally {
      setRunning(false);
    }
  };

  const toggleWfAction = (a: string) => {
    setWfActions((prev) => (prev.includes(a) ? prev.filter((x) => x !== a) : [...prev, a]));
  };

  const createWorkflow = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!wfName.trim() || wfActions.length === 0) return;
    const res = await fetch("/api/workflows", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name: wfName, triggerType: wfTrigger, conditionValue: wfCond, actions: wfActions }),
    });
    if (res.ok) {
      setWfName("");
      setToast("✅ ওয়ার্কফ্লো সেভ হয়েছে!");
      await loadAll();
    }
  };

  const deleteWorkflow = async (id: string) => {
    const res = await fetch(`/api/workflows?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) await loadAll();
  };

  const installPack = async (packId: string) => {
    const res = await fetch("/api/marketplace", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ packId }),
    });
    const data = await res.json();
    if (res.ok) {
      setToast(`✅ "${data.installed}" সফলভাবে ইনস্টল হয়েছে!`);
      await loadAll();
    } else {
      setToast(data.error || "ইনস্টল ব্যর্থ হয়েছে।");
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
            🤖 সুপারভাইজার AI টিম, ওয়ার্কফ্লো ও মার্কেটপ্লেস
          </h1>
          <p className="text-xs text-neutral-500 mt-1">
            একটিই API কী যোগ করুন — সুপারভাইজার AI নিজেই ৬ জন বিশেষজ্ঞ এজেন্টের মধ্যে সেটি শেয়ার ও রাউট করবে।
          </p>
        </div>
        <div className="px-3 py-1.5 rounded-full text-xs font-bold border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
          {activeKeysCount > 0
            ? `✅ ১টি কী (${primaryProvider}) → ৬ জন এজেন্টে শেয়ার্ড`
            : "⚠️ Settings → AI Provider-এ ১টি API কী যোগ করুন"}
        </div>
      </div>

      {toast && (
        <div className="text-xs font-semibold px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
          {toast}
        </div>
      )}

      <div className="flex gap-2 border-b border-neutral-200 dark:border-neutral-800 pb-2 text-xs font-bold">
        {[
          { id: "team", label: "🧠 AI বিশেষজ্ঞ টিম (৬ জন)" },
          { id: "workflows", label: `⚡ অটোমেশন ওয়ার্কফ্লো (${workflows.length})` },
          { id: "marketplace", label: `🏪 টেমপ্লেট মার্কেটপ্লেস (${packs.length})` },
        ].map((t) => (
          <button
            key={t.id}
            onClick={() => setTab(t.id as "team" | "workflows" | "marketplace")}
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

      {tab === "team" && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 text-xs">
            {specialists.map((s) => (
              <button
                key={s.role}
                type="button"
                onClick={() => setSelectedRole(selectedRole === s.role ? "auto" : s.role)}
                className={`text-left rounded-2xl border p-3.5 transition cursor-pointer ${
                  selectedRole === s.role
                    ? "border-blue-600 bg-blue-50/70 dark:bg-blue-950/30"
                    : "border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:border-neutral-300"
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="font-bold text-sm">{s.icon} {s.titleBn}</span>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800">{s.complexity}</span>
                </div>
                <p className="text-neutral-500 mt-1">{s.descriptionBn}</p>
              </button>
            ))}
          </div>

          <form onSubmit={runTask} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-bold">
                রাউটিং মোড: {selectedRole === "auto" ? "🤖 Auto (সুপারভাইজার নিজেই বিশেষজ্ঞ বাছবে)" : `নির্বাচিত: ${selectedRole}`}
              </span>
              {selectedRole !== "auto" && (
                <button type="button" onClick={() => setSelectedRole("auto")} className="text-blue-600 underline cursor-pointer">
                  Auto-তে ফিরুন
                </button>
              )}
            </div>
            <textarea
              required
              rows={3}
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              placeholder="যেকোনো কাজ লিখুন (যেমন: 'পাঞ্জাবির জন্য ৩০ সেকেন্ডের Reels স্ক্রিপ্ট বানাও', 'গত ৩০ দিনের লাভ-ক্ষতি বিশ্লেষণ করো', 'Facebook অ্যাড কপি লেখো')..."
              className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-3"
            />
            <button type="submit" disabled={running} className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer">
              {running ? "বিশেষজ্ঞ এজেন্ট কাজ করছে…" : "▶ সুপারভাইজার AI-কে কাজ দিন"}
            </button>
          </form>

          {error && <p className="text-xs text-rose-600">{error}</p>}

          {result && (
            <div className="rounded-2xl border border-emerald-200 dark:border-emerald-800 bg-white dark:bg-neutral-900 p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 dark:border-neutral-800 pb-2">
                <span className="font-bold text-sm">
                  {result.specialist.icon} {result.specialist.titleBn}
                </span>
                <div className="flex flex-wrap gap-1.5 text-[10px]">
                  <span className="px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800">ভাষা: {result.tone.dialectLabelBn}</span>
                  <span className="px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800">মুড: {result.tone.sentiment}</span>
                  {result.routingMeta && (
                    <span className="px-2 py-0.5 rounded-full bg-blue-100 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300">
                      {result.routingMeta.provider}/{result.routingMeta.model}
                    </span>
                  )}
                </div>
              </div>
              <pre className="whitespace-pre-wrap font-sans text-neutral-800 dark:text-neutral-200 leading-relaxed">
                {result.reply}
              </pre>
            </div>
          )}
        </div>
      )}

      {tab === "workflows" && (
        <div className="space-y-4 text-xs">
          <form onSubmit={createWorkflow} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
            <h2 className="font-bold text-sm">নতুন ভিজ্যুয়াল অটোমেশন নিয়ম তৈরি করুন</h2>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              <input required value={wfName} onChange={(e) => setWfName(e.target.value)} placeholder="নিয়মের নাম (যেমন: ৫০০০+ VIP অ্যালার্ট)" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
              <select value={wfTrigger} onChange={(e) => setWfTrigger(e.target.value)} className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5">
                <option value="order_over_amount">যদি অর্ডার অ্যামাউন্ট বেশি হয়</option>
                <option value="high_risk_order">যদি হাই-রিস্ক অর্ডার আসে</option>
                <option value="comment_keyword">ফেসবুক কমেন্ট কীওয়ার্ড</option>
                <option value="message_keyword">ইনবক্স মেসেজ কীওয়ার্ড</option>
              </select>
              <input value={wfCond} onChange={(e) => setWfCond(e.target.value)} placeholder="মান (যেমন: 5000 বা price)" className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
            </div>
            <div className="flex flex-wrap gap-2">
              {[
                { id: "notify_whatsapp", label: "মালিককে WhatsApp অ্যালার্ট" },
                { id: "tag_vip", label: "VIP ট্যাগ দিন" },
                { id: "hold_for_advance", label: "অ্যাডভান্সের জন্য Hold" },
                { id: "log_sheet", label: "Sheet-এ যোগ" },
                { id: "create_ticket", label: "সাপোর্ট টিকিট খুলুন" },
              ].map((ac) => (
                <button
                  key={ac.id}
                  type="button"
                  onClick={() => toggleWfAction(ac.id)}
                  className={`px-3 py-1.5 rounded-xl border font-semibold cursor-pointer ${
                    wfActions.includes(ac.id) ? "bg-emerald-600 text-white border-emerald-600" : "bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700"
                  }`}
                >
                  {ac.label}
                </button>
              ))}
            </div>
            {/* Live Visual Flow Preview */}
            <div className="rounded-xl bg-neutral-50 dark:bg-neutral-800/60 border border-dashed border-neutral-300 dark:border-neutral-700 p-3">
              <p className="text-[10px] font-bold uppercase tracking-wider text-neutral-500 mb-2">লাইভ ভিজ্যুয়াল ফ্লো প্রিভিউ</p>
              <div className="flex flex-wrap items-center gap-2">
                <div className="px-3 py-2 rounded-xl bg-blue-600 text-white font-semibold">
                  ⚡ {TRIGGER_LABELS[wfTrigger] || wfTrigger}
                </div>
                <span className="text-neutral-400 font-bold">→</span>
                <div className="px-3 py-2 rounded-xl bg-amber-100 text-amber-900 dark:bg-amber-950/60 dark:text-amber-200 border border-amber-300 dark:border-amber-800 font-semibold">
                  🔎 শর্ত: {wfCond || "সব"}
                </div>
                <span className="text-neutral-400 font-bold">→</span>
                <div className="flex flex-wrap gap-1.5">
                  {wfActions.length === 0 ? (
                    <span className="px-2.5 py-1.5 rounded-lg bg-neutral-200 dark:bg-neutral-700 text-neutral-500">অ্যাকশন বাছুন</span>
                  ) : (
                    wfActions.map((ac) => (
                      <span key={ac} className="px-2.5 py-1.5 rounded-lg bg-emerald-600 text-white font-semibold">
                        ✓ {ACTION_LABELS[ac] || ac}
                      </span>
                    ))
                  )}
                </div>
              </div>
            </div>
            <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold cursor-pointer">ওয়ার্কফ্লো সেভ করুন</button>
          </form>

          <div className="space-y-3">
            {workflows.map((w) => {
              const flow = parseVisualWorkflow(w);
              return (
                <div key={w.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full ${w.isActive ? "bg-emerald-500" : "bg-neutral-400"}`} />
                      <p className="font-bold text-sm">{w.name}</p>
                    </div>
                    <button onClick={() => deleteWorkflow(w.id)} className="px-2.5 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 font-semibold cursor-pointer">মুছুন</button>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 text-[11px]">
                    <span className="px-2.5 py-1.5 rounded-xl bg-blue-50 text-blue-800 dark:bg-blue-950/50 dark:text-blue-200 border border-blue-200 dark:border-blue-800 font-semibold">
                      ⚡ {TRIGGER_LABELS[flow.trigger] || flow.trigger}
                    </span>
                    <span className="text-neutral-400 font-bold">→</span>
                    <span className="px-2.5 py-1.5 rounded-xl bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200 border border-amber-200 dark:border-amber-800 font-semibold">
                      🔎 {flow.condition}
                    </span>
                    <span className="text-neutral-400 font-bold">→</span>
                    <div className="flex flex-wrap gap-1.5">
                      {flow.actions.map((ac) => (
                        <span key={ac} className="px-2.5 py-1.5 rounded-xl bg-emerald-50 text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-200 border border-emerald-200 dark:border-emerald-800 font-semibold">
                          ✓ {ACTION_LABELS[ac] || ac}
                        </span>
                      ))}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {tab === "marketplace" && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          {packs.map((p) => (
            <div key={p.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2 flex flex-col justify-between">
              <div>
                <div className="flex items-center justify-between">
                  <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800">{p.category}</span>
                  <span className="font-bold text-emerald-600">{p.priceBdt === 0 ? "ফ্রি" : `৳${p.priceBdt}`}</span>
                </div>
                <h3 className="font-bold text-sm mt-2">{p.titleBn}</h3>
                <p className="text-neutral-500 mt-1">{p.descriptionBn}</p>
              </div>
              <button onClick={() => installPack(p.id)} className="w-full py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer">
                ১ ক্লিকে ইনস্টল করুন
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
