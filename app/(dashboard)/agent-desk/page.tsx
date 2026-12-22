"use client";

import { useCallback, useEffect, useState } from "react";

interface VersionRow {
  id: string;
  versionNumber: number;
  instructionText: string;
  status: string;
  createdAt: string;
}

interface UnansweredRow {
  id: string;
  questionText: string;
  askCount: number;
}

export default function AgentDeskPage() {
  const [instruction, setInstruction] = useState("");
  const [currentPrompt, setCurrentPrompt] = useState("");
  const [versions, setVersions] = useState<VersionRow[]>([]);
  const [unanswered, setUnanswered] = useState<UnansweredRow[]>([]);
  const [answers, setAnswers] = useState<Record<string, string>>({});
  const [msg, setMsg] = useState("");

  const load = useCallback(async () => {
    const res = await fetch("/api/agent-desk");
    if (!res.ok) return;
    const data = await res.json();
    setCurrentPrompt(data.agent?.systemPrompt || "");
    setVersions(data.versions || []);
    setUnanswered(data.unanswered || []);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);

  const saveDraft = async (e: React.FormEvent) => {
    e.preventDefault();
    setMsg("");
    const res = await fetch("/api/agent-desk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "save_draft", instructionText: instruction }),
    });
    if (res.ok) {
      setInstruction("");
      setMsg("ড্রাফট সেভ হয়েছে — Approve করলে লাইভ হবে।");
      await load();
    }
  };

  const act = async (action: "approve" | "rollback", versionId: string) => {
    const res = await fetch("/api/agent-desk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action, versionId }),
    });
    if (res.ok) {
      setMsg(action === "approve" ? "✅ লাইভ করা হয়েছে!" : "↩️ আগের ভার্সনে রোলব্যাক করা হয়েছে!");
      await load();
    }
  };

  const teach = async (questionId: string) => {
    const answer = (answers[questionId] || "").trim();
    if (!answer) return;
    const res = await fetch("/api/agent-desk", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "teach_question", questionId, answer }),
    });
    if (res.ok) {
      setMsg("✅ উত্তর নলেজ বুকে যোগ করা হয়েছে!");
      await load();
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
          🧠 Agent Desk (নো-কোড ট্রেইনিং, ভার্সন ও আন-অ্যানসারড প্রশ্ন)
        </h1>
        <p className="text-xs text-neutral-500 mt-1">
          সাধারণ বাংলা/English/Banglish-এ নির্দেশনা লিখে ড্রাফট করুন, Approve করে লাইভ করুন, প্রয়োজনে ১ ক্লিকে Rollback করুন।
        </p>
      </div>

      {msg && <div className="text-xs font-semibold text-emerald-700 bg-emerald-50 dark:bg-emerald-950/40 dark:text-emerald-300 px-3 py-2 rounded-xl">{msg}</div>}

      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 text-xs">
        <h2 className="font-bold text-sm">বর্তমান লাইভ নির্দেশনা</h2>
        <p className="text-neutral-600 dark:text-neutral-400 whitespace-pre-wrap bg-neutral-50 dark:bg-neutral-800 p-3 rounded-xl">
          {currentPrompt || "এখনো কাস্টম নির্দেশনা নেই।"}
        </p>
        <form onSubmit={saveDraft} className="space-y-2">
          <textarea
            required
            rows={3}
            value={instruction}
            onChange={(e) => setInstruction(e.target.value)}
            placeholder="নতুন নির্দেশনা লিখুন (যেমন: সবসময় সম্মান করে স্যার/ম্যাম বলবে, ২টা নিলে ডেলিভারি ফ্রি জানাবে...)"
            className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-3"
          />
          <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold cursor-pointer">
            ড্রাফট ভার্সন সেভ করুন
          </button>
        </form>
      </div>

      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 text-xs">
        <h2 className="font-bold text-sm">ভার্সন হিস্ট্রি ও রোলব্যাক</h2>
        {versions.length === 0 ? (
          <p className="text-neutral-400">এখনো কোনো ভার্সন সেভ হয়নি।</p>
        ) : (
          <div className="space-y-2">
            {versions.map((v) => (
              <div key={v.id} className="rounded-xl border border-neutral-100 dark:border-neutral-800 p-3 flex flex-wrap justify-between gap-2">
                <div className="max-w-2xl">
                  <span className="font-bold">v{v.versionNumber}</span>{" "}
                  <span className="px-2 py-0.5 rounded-full text-[10px] bg-neutral-100 dark:bg-neutral-800">{v.status}</span>
                  <p className="text-neutral-600 dark:text-neutral-400 mt-1">{v.instructionText}</p>
                </div>
                <div className="flex gap-1.5 items-start">
                  <button onClick={() => act("approve", v.id)} className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer">Approve</button>
                  <button onClick={() => act("rollback", v.id)} className="px-2.5 py-1 rounded-lg bg-amber-600 text-white font-semibold cursor-pointer">Rollback</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>

      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 text-xs">
        <h2 className="font-bold text-sm">আন-অ্যানসারড প্রশ্নের তালিকা ({unanswered.length})</h2>
        {unanswered.length === 0 ? (
          <p className="text-neutral-400">কোনো অমীমাংসিত প্রশ্ন নেই।</p>
        ) : (
          <div className="space-y-2">
            {unanswered.map((q) => (
              <div key={q.id} className="rounded-xl border border-neutral-100 dark:border-neutral-800 p-3 space-y-2">
                <p className="font-semibold">{q.questionText} <span className="text-neutral-400">({q.askCount} বার)</span></p>
                <div className="flex gap-2">
                  <input
                    value={answers[q.id] || ""}
                    onChange={(e) => setAnswers((prev) => ({ ...prev, [q.id]: e.target.value }))}
                    placeholder="সঠিক উত্তর লিখুন..."
                    className="flex-1 rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3 py-1.5"
                  />
                  <button onClick={() => teach(q.id)} className="px-3 py-1.5 rounded-lg bg-blue-600 text-white font-semibold cursor-pointer">উত্তর শিখিয়ে দিন</button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
