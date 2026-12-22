"use client";

import { useState, useRef } from "react";

export interface KnowledgeItemData {
  id: string;
  title: string;
  content: string;
  sourceType: string;
  processedStatus: string;
  version?: number | null;
  createdAt: string | Date;
  updatedAt: string | Date;
}

type PlatformType = "website" | "facebook" | "instagram" | "whatsapp" | "twitter" | "tiktok" | "other";

interface LinkRow {
  id: number;
  platform: PlatformType;
  url: string;
}

interface LinkStatusResult {
  platform: string;
  url: string;
  status: "success" | "limited" | "failed";
  message: string;
  charCount: number;
}

const PLATFORM_OPTIONS: Array<{ value: PlatformType; label: string; placeholder: string }> = [
  { value: "website", label: "Website", placeholder: "https://yourstore.com" },
  { value: "facebook", label: "Facebook", placeholder: "https://facebook.com/yourpage" },
  { value: "instagram", label: "Instagram", placeholder: "https://instagram.com/yourshop" },
  { value: "whatsapp", label: "WhatsApp", placeholder: "https://wa.me/88017... বা নম্বর" },
  { value: "twitter", label: "Twitter / X", placeholder: "https://x.com/yourhandle" },
  { value: "tiktok", label: "TikTok", placeholder: "https://tiktok.com/@yourshop" },
  { value: "other", label: "অন্যান্য", placeholder: "https://..." },
];

export default function KnowledgeClient({
  initialItems,
  workspaceName,
}: {
  initialItems: KnowledgeItemData[];
  workspaceName: string;
}) {
  const [items, setItems] = useState<KnowledgeItemData[]>(initialItems);
  const [tab, setTab] = useState<"links" | "manual" | "facebook">("links");
  const nextRowId = useRef(3);

  // Multi-link builder state
  const [linkRows, setLinkRows] = useState<LinkRow[]>([
    { id: 1, platform: "website", url: "" },
    { id: 2, platform: "facebook", url: "" },
  ]);
  const [extraNotes, setExtraNotes] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);

  // Draft Review & Approval state (inline — compact and easy to edit)
  const [draft, setDraft] = useState<{
    id?: string;
    title: string;
    content: string;
    sourceType: "url" | "text" | "faq";
    linkResults?: LinkStatusResult[];
    usedAi?: boolean;
  } | null>(null);
  const [isSavingDraft, setIsSavingDraft] = useState(false);

  // Manual text tab
  const [manualTitle, setManualTitle] = useState("");
  const [manualContent, setManualContent] = useState("");
  const [isSavingManual, setIsSavingManual] = useState(false);

  // Facebook API sync tab
  const [isSyncingFb, setIsSyncingFb] = useState(false);

  // Compact list expand/delete state
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [deletingId, setDeletingId] = useState<string | null>(null);

  const addLinkRow = (platform: PlatformType = "instagram") => {
    const id = nextRowId.current++;
    setLinkRows((prev) => [...prev, { id, platform, url: "" }]);
  };

  const removeLinkRow = (id: number) => {
    setLinkRows((prev) => (prev.length > 1 ? prev.filter((r) => r.id !== id) : prev));
  };

  const updateLinkRow = (id: number, patch: Partial<LinkRow>) => {
    setLinkRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  };

  const handleAnalyzeLinks = async (e: React.FormEvent) => {
    e.preventDefault();
    const filled = linkRows.filter((r) => r.url.trim().length > 0);
    if (filled.length === 0) {
      setErrorMsg("কমপক্ষে একটি লিংক (যেমন আপনার ওয়েবসাইট বা Facebook পেজ) দিন।");
      return;
    }

    setIsAnalyzing(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/knowledge/analyze-links", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          links: filled.map((r) => ({ platform: r.platform, url: r.url.trim() })),
          extraNotes: extraNotes.trim() || undefined,
          customTitle: customTitle.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "লিংকগুলো বিশ্লেষণ করা যায়নি।");
      }
      setDraft({
        title: data.title || `${workspaceName} — মাস্টার ব্রেইন`,
        content: data.aiSummary || "",
        sourceType: "url",
        linkResults: data.linkResults || [],
        usedAi: Boolean(data.usedAi),
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "লিংক যাচাইয়ে ত্রুটি হয়েছে।");
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSaveDraft = async () => {
    if (!draft || !draft.title.trim() || !draft.content.trim()) return;
    setIsSavingDraft(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      if (draft.id) {
        const res = await fetch("/api/knowledge/items", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: draft.id,
            title: draft.title.trim(),
            content: draft.content.trim(),
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "আপডেট ব্যর্থ হয়েছে।");
        setItems((prev) =>
          prev.map((it) =>
            it.id === draft.id
              ? { ...it, title: draft.title.trim(), content: draft.content.trim(), updatedAt: new Date().toISOString() }
              : it
          )
        );
        setSuccessMsg("সংশোধিত তথ্য সফলভাবে ব্রেইনে আপডেট হয়েছে।");
      } else {
        const res = await fetch("/api/knowledge/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: draft.title.trim(),
            content: draft.content.trim(),
            sourceType: draft.sourceType,
          }),
        });
        const data = await res.json();
        if (!res.ok || !data.ok) throw new Error(data.error || "সেভ ব্যর্থ হয়েছে।");
        setItems((prev) => [data.item, ...prev]);
        setSuccessMsg("ব্রেইন অনুমোদিত ও সেভ হয়েছে — এখন চ্যাট ও ভয়েস AI এই তথ্য দিয়ে উত্তর দেবে।");
      }
      setDraft(null);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "সেভ করতে সমস্যা হয়েছে।");
    } finally {
      setIsSavingDraft(false);
    }
  };

  const handleSaveManual = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!manualTitle.trim() || !manualContent.trim()) return;
    setIsSavingManual(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/knowledge/items", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: manualTitle.trim(),
          content: manualContent.trim(),
          sourceType: "text",
        }),
      });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "সংরক্ষণ করা যায়নি।");
      setItems((prev) => [data.item, ...prev]);
      setManualTitle("");
      setManualContent("");
      setSuccessMsg("নতুন তথ্য সফলভাবে ব্রেইনে যুক্ত হয়েছে।");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "ত্রুটি ঘটেছে।");
    } finally {
      setIsSavingManual(false);
    }
  };

  const handleFacebookSync = async () => {
    setIsSyncingFb(true);
    setErrorMsg(null);
    setSuccessMsg(null);
    try {
      const res = await fetch("/api/knowledge/facebook-sync", { method: "POST" });
      const data = await res.json();
      if (!res.ok || !data.ok) throw new Error(data.error || "Facebook সিঙ্ক করা যায়নি।");
      setDraft({
        title: data.title || `${workspaceName} — Facebook পেজ তথ্য`,
        content: data.aiSummary || "",
        sourceType: "url",
      });
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "Facebook সিঙ্কে ত্রুটি হয়েছে।");
    } finally {
      setIsSyncingFb(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm("আপনি কি নিশ্চিত যে এই তথ্যটি ব্রেইন থেকে মুছে ফেলতে চান?")) return;
    setDeletingId(id);
    try {
      const res = await fetch(`/api/knowledge/items?id=${id}`, { method: "DELETE" });
      if (!res.ok) throw new Error("মুছে ফেলা যায়নি।");
      setItems((prev) => prev.filter((it) => it.id !== id));
      if (draft?.id === id) setDraft(null);
      setSuccessMsg("তথ্যটি মুছে ফেলা হয়েছে।");
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : "ডিলিট করতে সমস্যা হয়েছে।");
    } finally {
      setDeletingId(null);
    }
  };

  const totalChars = items.reduce((acc, it) => acc + (it.content?.length || 0), 0);

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-5">
      {/* Compact Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-neutral-800 pb-4">
        <div>
          <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
            AI নলেজ ব্রেইন — {workspaceName}
          </h1>
          <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
            একসাথে সব লিংক দিন → AI যাচাই করে ড্রাফট দেবে → আপনি সংশোধন করে সেভ করলেই সব চ্যানেল ও ভয়েস কলে কাজ করবে।
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0 text-[11px]">
          <span className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-300 font-semibold">
            {items.length} টি ডকুমেন্ট
          </span>
          <span className="px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border border-emerald-200/80 dark:border-emerald-800/60 font-semibold">
            {(totalChars / 1000).toFixed(1)}k অক্ষর
          </span>
        </div>
      </div>

      {/* Feedback Alerts */}
      {successMsg && (
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/60 text-xs font-medium text-emerald-800 dark:text-emerald-200 flex items-center justify-between">
          <span>{successMsg}</span>
          <button type="button" onClick={() => setSuccessMsg(null)} className="text-emerald-600 cursor-pointer ml-3 font-bold">✕</button>
        </div>
      )}
      {errorMsg && (
        <div className="px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800/60 text-xs font-medium text-red-700 dark:text-red-300 flex items-center justify-between">
          <span>{errorMsg}</span>
          <button type="button" onClick={() => setErrorMsg(null)} className="text-red-600 cursor-pointer ml-3 font-bold">✕</button>
        </div>
      )}

      {/* Main Compact 2-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* LEFT COLUMN: Builder & Draft Review */}
        <div className="lg:col-span-7 space-y-4">
          <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 overflow-hidden shadow-xs">
            {/* Compact Tabs */}
            <div className="flex items-center gap-1 p-1.5 border-b border-slate-100 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-950/60">
              {([
                { id: "links", label: "সব লিংক একসাথে" },
                { id: "manual", label: "সরাসরি লিখুন" },
                { id: "facebook", label: "Facebook সিঙ্ক" },
              ] as const).map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setTab(t.id)}
                  className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-semibold transition cursor-pointer ${
                    tab === t.id
                      ? "bg-white dark:bg-neutral-800 text-slate-900 dark:text-white shadow-2xs border border-slate-200/80 dark:border-neutral-700"
                      : "text-slate-500 dark:text-neutral-400 hover:text-slate-800 dark:hover:text-neutral-200"
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div className="p-4">
              {/* TAB 1: Multi-Link Analyzer */}
              {tab === "links" && (
                <form onSubmit={(e) => void handleAnalyzeLinks(e)} className="space-y-3">
                  <div className="space-y-2">
                    {linkRows.map((row) => {
                      const opt = PLATFORM_OPTIONS.find((o) => o.value === row.platform) ?? PLATFORM_OPTIONS[0];
                      return (
                        <div key={row.id} className="flex items-center gap-2">
                          <select
                            value={row.platform}
                            onChange={(e) => updateLinkRow(row.id, { platform: e.target.value as PlatformType })}
                            className="w-28 sm:w-32 rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 px-2.5 py-2 text-xs font-medium text-slate-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          >
                            {PLATFORM_OPTIONS.map((o) => (
                              <option key={o.value} value={o.value}>{o.label}</option>
                            ))}
                          </select>
                          <input
                            type="text"
                            value={row.url}
                            onChange={(e) => updateLinkRow(row.id, { url: e.target.value })}
                            placeholder={opt.placeholder}
                            className="flex-1 min-w-0 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                          />
                          {linkRows.length > 1 && (
                            <button
                              type="button"
                              onClick={() => removeLinkRow(row.id)}
                              className="w-7 h-7 rounded-lg text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 text-xs cursor-pointer shrink-0"
                              title="মুছে ফেলুন"
                            >
                              ✕
                            </button>
                          )}
                        </div>
                      );
                    })}
                  </div>

                  {/* Quick Add Buttons */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    {(["instagram", "whatsapp", "twitter", "tiktok", "website"] as PlatformType[]).map((p) => (
                      <button
                        key={p}
                        type="button"
                        onClick={() => addLinkRow(p)}
                        className="text-[11px] font-medium px-2.5 py-1 rounded-md bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-slate-700 dark:text-neutral-300 cursor-pointer transition"
                      >
                        + {PLATFORM_OPTIONS.find((o) => o.value === p)?.label}
                      </button>
                    ))}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                    <input
                      type="text"
                      value={customTitle}
                      onChange={(e) => setCustomTitle(e.target.value)}
                      placeholder="শিরোনাম (ঐচ্ছিক, যেমন: স্টোর মাস্টার ব্রেইন)"
                      className="rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                    <input
                      type="text"
                      value={extraNotes}
                      onChange={(e) => setExtraNotes(e.target.value)}
                      placeholder="অতিরিক্ত নোট/পলিসি (ঐচ্ছিক)"
                      className="rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                    />
                  </div>

                  <div className="flex items-center justify-between gap-2 pt-1">
                    <span className="text-[11px] text-slate-500 dark:text-neutral-400">
                      লিংক যাচাই করে আপনাকে একটি এডিটেবল ড্রাফট দেওয়া হবে।
                    </span>
                    <button
                      type="submit"
                      disabled={isAnalyzing}
                      className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0 transition"
                    >
                      {isAnalyzing ? "যাচাই হচ্ছে…" : "যাচাই করে ড্রাফট তৈরি করুন"}
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 2: Direct Manual Input */}
              {tab === "manual" && (
                <form onSubmit={(e) => void handleSaveManual(e)} className="space-y-3">
                  <input
                    type="text"
                    required
                    value={manualTitle}
                    onChange={(e) => setManualTitle(e.target.value)}
                    placeholder="বিষয় / শিরোনাম (যেমন: ডেলিভারি চার্জ ও রিটার্ন নিয়ম)"
                    className="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                  <textarea
                    required
                    rows={5}
                    value={manualContent}
                    onChange={(e) => setManualContent(e.target.value)}
                    placeholder="পণ্য, দাম, ডেলিভারি সময়, বিকাশ/নগদ নম্বর বা যেকোনো নিয়ম এখানে লিখুন..."
                    className="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2 text-xs leading-relaxed text-slate-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
                  />
                  <div className="flex justify-end">
                    <button
                      type="submit"
                      disabled={isSavingManual}
                      className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer"
                    >
                      {isSavingManual ? "সেভ হচ্ছে…" : "ব্রেইনে সেভ করুন"}
                    </button>
                  </div>
                </form>
              )}

              {/* TAB 3: Facebook Page API Sync */}
              {tab === "facebook" && (
                <div className="py-3 space-y-3 text-center">
                  <p className="text-xs text-slate-600 dark:text-neutral-400 max-w-md mx-auto leading-relaxed">
                    আপনার সংযুক্ত Facebook পেজের পোস্ট ও তথ্য স্বয়ংক্রিয়ভাবে এনে ড্রাফট তৈরি করতে নিচের বাটনে চাপুন।
                  </p>
                  <button
                    type="button"
                    disabled={isSyncingFb}
                    onClick={() => void handleFacebookSync()}
                    className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                  >
                    {isSyncingFb ? "সিঙ্ক হচ্ছে…" : "Facebook পেজ থেকে তথ্য আনুন"}
                  </button>
                </div>
              )}
            </div>
          </div>

          {/* INLINE VERIFY & EDIT DRAFT PANEL */}
          {draft && (
            <div className="rounded-2xl border border-blue-200 dark:border-blue-800/70 bg-white dark:bg-neutral-900 p-4 space-y-3 shadow-xs">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                    {draft.id ? "তথ্য সংশোধন করুন" : "AI যা বুঝেছে — যাচাই ও সংশোধন করুন"}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                    ভুল কিছু থাকলে এখানে ঠিক করুন; সেভ করলেই সব চ্যানেল ও ভয়েস কলে এই তথ্য ব্যবহার হবে।
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setDraft(null)}
                  className="text-xs text-slate-400 hover:text-slate-700 dark:hover:text-neutral-200 px-2 py-1 cursor-pointer"
                >
                  বাতিল
                </button>
              </div>

              {draft.linkResults && draft.linkResults.length > 0 && (
                <div className="flex flex-wrap gap-1.5">
                  {draft.linkResults.map((lr, i) => (
                    <span
                      key={`${lr.url}_${i}`}
                      title={lr.message}
                      className={`text-[10px] font-semibold px-2 py-1 rounded-md border ${
                        lr.status === "success"
                          ? "bg-emerald-50 dark:bg-emerald-950/50 text-emerald-700 dark:text-emerald-300 border-emerald-200 dark:border-emerald-800"
                          : lr.status === "limited"
                          ? "bg-amber-50 dark:bg-amber-950/50 text-amber-700 dark:text-amber-300 border-amber-200 dark:border-amber-800"
                          : "bg-red-50 dark:bg-red-950/50 text-red-700 dark:text-red-300 border-red-200 dark:border-red-800"
                      }`}
                    >
                      {lr.platform.toUpperCase()}: {lr.status === "success" ? "পড়া হয়েছে" : lr.status === "limited" ? "লিংক সেভ (ম্যানুয়াল)" : "ব্যর্থ"}
                    </span>
                  ))}
                </div>
              )}

              <input
                type="text"
                value={draft.title}
                onChange={(e) => setDraft({ ...draft, title: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 px-3 py-2 text-xs font-semibold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />

              <textarea
                rows={10}
                value={draft.content}
                onChange={(e) => setDraft({ ...draft, content: e.target.value })}
                className="w-full rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 px-3 py-2.5 text-xs leading-relaxed font-sans text-slate-800 dark:text-neutral-200 focus:outline-none focus:ring-2 focus:ring-blue-500/30"
              />

              <div className="flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setDraft(null)}
                  className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 text-xs font-medium text-slate-600 dark:text-neutral-300 cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="button"
                  disabled={isSavingDraft}
                  onClick={() => void handleSaveDraft()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {isSavingDraft ? "সেভ হচ্ছে…" : "অনুমোদন ও ব্রেইনে সেভ করুন"}
                </button>
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Compact Saved Brain Items */}
        <div className="lg:col-span-5 space-y-2.5">
          <h2 className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400 px-0.5">
            সংরক্ষিত ব্রেইন তালিকা ({items.length})
          </h2>

          {items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-8 text-center text-xs text-slate-500 dark:text-neutral-400">
              এখনো কোনো তথ্য সেভ করা হয়নি। বাম পাশ থেকে লিংক যাচাই করে প্রথম ব্রেইন তৈরি করুন।
            </div>
          ) : (
            <div className="space-y-2">
              {items.map((item) => {
                const isOpen = expandedId === item.id;
                return (
                  <div
                    key={item.id}
                    className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5 space-y-2"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <button
                        type="button"
                        onClick={() => setExpandedId(isOpen ? null : item.id)}
                        className="text-left min-w-0 flex-1 cursor-pointer"
                      >
                        <p className="text-xs font-bold text-slate-900 dark:text-white truncate">
                          {item.title}
                        </p>
                        <div className="flex items-center gap-2 mt-1 text-[10px] text-slate-400">
                          <span className="uppercase font-semibold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300">
                            {item.sourceType}
                          </span>
                          <span>{item.content.length} অক্ষর</span>
                          <span>{new Date(item.updatedAt).toLocaleDateString("bn-BD")}</span>
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            setDraft({
                              id: item.id,
                              title: item.title,
                              content: item.content,
                              sourceType: item.sourceType === "url" ? "url" : "text",
                            })
                          }
                          className="px-2 py-1 rounded-md text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:bg-blue-50 dark:hover:bg-blue-950/40 cursor-pointer"
                        >
                          এডিট
                        </button>
                        <button
                          type="button"
                          disabled={deletingId === item.id}
                          onClick={() => void handleDelete(item.id)}
                          className="px-2 py-1 rounded-md text-[11px] font-medium text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer disabled:opacity-50"
                        >
                          মুছুন
                        </button>
                      </div>
                    </div>

                    {isOpen && (
                      <pre className="text-[11px] text-slate-600 dark:text-neutral-300 whitespace-pre-wrap font-sans bg-slate-50 dark:bg-neutral-950 rounded-lg p-2.5 border border-slate-100 dark:border-neutral-800 max-h-48 overflow-y-auto leading-relaxed">
                        {item.content}
                      </pre>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
