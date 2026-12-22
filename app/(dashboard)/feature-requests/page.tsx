"use client";

import { useCallback, useEffect, useState } from "react";

interface FeatureReq {
  id: string;
  title: string;
  description: string;
  category: string;
  status: string;
  votesCount: number;
}

export default function FeatureRequestsPage() {
  const [rows, setRows] = useState<FeatureReq[]>([]);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState<"feature" | "bug" | "integration" | "ui">("feature");

  const load = useCallback(async () => {
    const res = await fetch("/api/feature-requests");
    if (res.ok) setRows(((await res.json()).requests || []) as FeatureReq[]);
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(id);
  }, [load]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await fetch("/api/feature-requests", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ title, description, category }),
    });
    if (res.ok) {
      setTitle("");
      setDescription("");
      await load();
    }
  };

  const upvote = async (id: string) => {
    const res = await fetch("/api/feature-requests", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, upvote: true }),
    });
    if (res.ok) await load();
  };

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold">💡 ফিচার রিকোয়েস্ট ও আপডেট ট্র্যাকার</h1>
        <p className="text-xs text-neutral-500 mt-1">নতুন ফিচারের প্রস্তাব দিন বা বিদ্যমান অনুরোধে ভোট দিন।</p>
      </div>

      <form onSubmit={submit} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2 text-xs">
        <div className="flex flex-col sm:flex-row gap-2">
          <input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="ফিচারের শিরোনাম" className="flex-1 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
          <select value={category} onChange={(e) => setCategory(e.target.value as "feature" | "bug" | "integration" | "ui")} className="rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5">
            <option value="feature">Feature</option>
            <option value="integration">Integration</option>
            <option value="bug">Bug</option>
            <option value="ui">UI/UX</option>
          </select>
        </div>
        <textarea required rows={2} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="বিস্তারিত লিখুন..." className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5" />
        <button type="submit" className="px-4 py-2 rounded-xl bg-blue-600 text-white font-bold cursor-pointer">অনুরোধ পাঠান</button>
      </form>

      <div className="space-y-2 text-xs">
        {rows.length === 0 ? (
          <p className="text-neutral-400">এখনো কোনো ফিচার রিকোয়েস্ট নেই।</p>
        ) : (
          rows.map((r) => (
            <div key={r.id} className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex items-center justify-between gap-3">
              <div>
                <p className="font-bold">{r.title} <span className="text-[10px] px-2 py-0.5 rounded-full bg-neutral-100 dark:bg-neutral-800 ml-1">{r.status}</span></p>
                <p className="text-neutral-500 mt-0.5">{r.description}</p>
              </div>
              <button onClick={() => upvote(r.id)} className="px-3 py-1.5 rounded-xl bg-neutral-100 dark:bg-neutral-800 font-bold cursor-pointer shrink-0">
                ▲ {r.votesCount}
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
