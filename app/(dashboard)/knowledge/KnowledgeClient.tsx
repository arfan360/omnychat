"use client";

import { useState } from "react";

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

interface KnowledgeClientProps {
  initialItems: KnowledgeItemData[];
  workspaceName: string;
}

export default function KnowledgeClient({ initialItems, workspaceName }: KnowledgeClientProps) {
  const [items, setItems] = useState<KnowledgeItemData[]>(initialItems);

  // Scraper State
  const [url, setUrl] = useState("");
  const [customTitle, setCustomTitle] = useState("");
  const [isScraping, setIsScraping] = useState(false);
  const [isSyncingFb, setIsSyncingFb] = useState(false);
  const [scrapingStep, setScrapingStep] = useState<string | null>(null);
  const [scrapeError, setScrapeError] = useState<string | null>(null);

  // Direct Text State
  const [manualTitle, setManualTitle] = useState("");
  const [manualContent, setManualContent] = useState("");
  const [isSavingManual, setIsSavingManual] = useState(false);

  // Review & Edit Modal State
  const [editingItem, setEditingItem] = useState<{
    id?: string;
    title: string;
    content: string;
    sourceType: "url" | "text" | "faq";
    sourceUrl?: string;
    isNewFromScrape?: boolean;
    detectedPhones?: string[];
    detectedEmails?: string[];
  } | null>(null);
  const [isSavingEdit, setIsSavingEdit] = useState(false);
  const [saveSuccessMsg, setSaveSuccessMsg] = useState<string | null>(null);

  // Delete State
  const [deletingId, setDeletingId] = useState<string | null>(null);

  // Handle URL Scraping & AI Synthesis
  async function handleScrapeWebsite(e: React.FormEvent) {
    e.preventDefault();
    if (!url.trim()) return;

    setIsScraping(true);
    setScrapeError(null);
    setSaveSuccessMsg(null);
    setScrapingStep("🌐 ওয়েবসাইট ভিজিট ও ডাটা সংগ্রহ করা হচ্ছে...");

    try {
      const stepTimer = setTimeout(() => {
        setScrapingStep("🤖 গুগল এআই দিয়ে দোকানের তথ্য ও নিয়মাবলী সাজানো হচ্ছে...");
      }, 3500);

      const res = await fetch("/api/knowledge/scrape", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ url: url.trim(), customTitle: customTitle.trim() || undefined }),
      });

      clearTimeout(stepTimer);
      const data = await res.json();

      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ওয়েবসাইট থেকে তথ্য আনা সম্ভব হয়নি।");
      }

      // Open Interactive Review & Edit Modal
      setEditingItem({
        title: data.title || "স্টোর নলেজ প্রোফাইল",
        content: data.aiSummary || data.rawContentSnippet || "",
        sourceType: "url",
        sourceUrl: data.url,
        isNewFromScrape: true,
        detectedPhones: data.detectedPhones || [],
        detectedEmails: data.detectedEmails || [],
      });
      setUrl("");
      setCustomTitle("");
    } catch (err: unknown) {
      setScrapeError(err instanceof Error ? err.message : "ওয়েবসাইট স্ক্র্যাপ করার সময় ত্রুটি ঘটেছে।");
    } finally {
      setIsScraping(false);
      setScrapingStep(null);
    }
  }

  // Handle Facebook Page Auto-Sync via Graph API
  async function handleSyncFacebook() {
    setIsSyncingFb(true);
    setScrapeError(null);
    setSaveSuccessMsg(null);
    setScrapingStep("📘 ফেসবুক পেজের পোস্ট ও প্রোডাক্ট ডাটা সংগ্রহ করা হচ্ছে...");

    try {
      const stepTimer = setTimeout(() => {
        setScrapingStep("🤖 গুগল এআই দিয়ে ফেসবুক পেজের তথ্য ও অফার সাজানো হচ্ছে...");
      }, 3500);

      const res = await fetch("/api/knowledge/facebook-sync", { method: "POST" });
      clearTimeout(stepTimer);

      const data = await res.json();
      if (!res.ok || !data.ok) {
        throw new Error(data.error || "ফেসবুক পেজ থেকে তথ্য সিঙ্ক করা সম্ভব হয়নি।");
      }

      setEditingItem({
        title: `${data.pageName} - ফেসবুক পেজ নলেজ`,
        content: data.aiSummary || "",
        sourceType: "url",
        sourceUrl: data.sourceUrl,
        isNewFromScrape: true,
        detectedPhones: data.detectedPhones || [],
        detectedEmails: data.detectedEmails || [],
      });
    } catch (err: unknown) {
      setScrapeError(err instanceof Error ? err.message : "ফেসবুক ডাটা সিঙ্ক করার সময় ত্রুটি ঘটেছে।");
    } finally {
      setIsSyncingFb(false);
      setScrapingStep(null);
    }
  }

  // Handle Quick Insert Helper Snippets into Editor
  function insertSnippet(snippet: string) {
    if (!editingItem) return;
    setEditingItem({
      ...editingItem,
      content: `${editingItem.content.trim()}\n\n${snippet}`,
    });
  }

  // Save Reviewed / Edited Knowledge Item
  async function handleSaveEditedItem() {
    if (!editingItem || !editingItem.title.trim() || !editingItem.content.trim()) return;

    setIsSavingEdit(true);
    setScrapeError(null);

    try {
      if (editingItem.id) {
        // UPDATE existing item
        const res = await fetch("/api/knowledge/items", {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            id: editingItem.id,
            title: editingItem.title.trim(),
            content: editingItem.content.trim(),
          }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "আপডেট ব্যর্থ হয়েছে");

        setItems((prev) =>
          prev.map((item) => (item.id === editingItem.id ? { ...item, ...data.item, content: editingItem.content } : item))
        );
        setSaveSuccessMsg("✅ নলেজ আইটেমটি সফলভাবে আপডেট ও আরএজি (RAG) রি-ইনডেক্স করা হয়েছে!");
      } else {
        // CREATE new item
        const res = await fetch("/api/knowledge/items", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: editingItem.title.trim(),
            content: editingItem.content.trim(),
            sourceType: editingItem.sourceType,
            sourceUrl: editingItem.sourceUrl,
          }),
        });

        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "সংরক্ষণ ব্যর্থ হয়েছে");

        setItems((prev) => [data.item, ...prev]);
        setSaveSuccessMsg(
          `✅ সফলভাবে নলেজবেসে যুক্ত ও আরএজি (RAG) ইনডেক্স করা হয়েছে (${data.chunksIndexed || 1} টি ভেক্টর চাঙ্ক তৈরি হয়েছে)! এআই এখন কাস্টমারকে এই তথ্যের ওপর ভিত্তি করে সঠিক উত্তর দেবে।`
        );
      }

      setEditingItem(null);
    } catch (err: unknown) {
      setScrapeError(err instanceof Error ? err.message : "সেভ করার সময় ত্রুটি ঘটেছে।");
    } finally {
      setIsSavingEdit(false);
    }
  }

  // Handle Direct Manual Text Save
  async function handleSaveManual(e: React.FormEvent) {
    e.preventDefault();
    if (!manualTitle.trim() || !manualContent.trim()) return;

    setIsSavingManual(true);
    setScrapeError(null);
    setSaveSuccessMsg(null);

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
      if (!res.ok) throw new Error(data.error || "সেভ করা যায়নি।");

      setItems((prev) => [data.item, ...prev]);
      setManualTitle("");
      setManualContent("");
      setSaveSuccessMsg("✅ ম্যানুয়াল নলেজ আইটেম সফলভাবে যুক্ত ও আরএজি ইনডেক্স করা হয়েছে!");
    } catch (err: unknown) {
      setScrapeError(err instanceof Error ? err.message : "সংরক্ষণ করার সময় ত্রুটি ঘটেছে।");
    } finally {
      setIsSavingManual(false);
    }
  }

  // Handle Delete Item
  async function handleDeleteItem(id: string) {
    if (!confirm("আপনি কি নিশ্চিতভাবে এই নলেজ আইটেমটি মুছে ফেলতে চান?")) return;

    setDeletingId(id);
    try {
      const res = await fetch(`/api/knowledge/items?id=${id}`, { method: "DELETE" });
      if (res.ok) {
        setItems((prev) => prev.filter((item) => item.id !== id));
        setSaveSuccessMsg("নলেজ আইটেম মুছে ফেলা হয়েছে।");
      }
    } catch {
      alert("মুছে ফেলতে সমস্যা হয়েছে।");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
      {/* Top Banner */}
      <div className="border-b border-neutral-200 dark:border-neutral-800 pb-5">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
          <div>
            <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
              <span>🧠</span>
              <span>Knowledge Base & Store AI (দোকানের নলেজবেস)</span>
            </h1>
            <p className="text-xs md:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
              যেকোনো ওয়েবসাইটের লিংক দিলে এআই স্বয়ংক্রিয়ভাবে পুরো সাইট পড়ে পণ্যের বিবরণ, দাম ও নিয়মাবলী তৈরি করবে।
              দোকান মালিক এখানে নিজের মতো করে পড়ে তথ্য যোগ বা সংশোধন করতে পারবেন।
            </p>
          </div>
          <span className="text-xs font-medium px-3 py-1 bg-blue-50 dark:bg-blue-950 text-blue-700 dark:text-blue-300 rounded-full border border-blue-200 dark:border-blue-800 self-start md:self-auto">
            ওয়ার্কস্পেস: {workspaceName}
          </span>
        </div>
      </div>

      {/* Success Notification */}
      {saveSuccessMsg && (
        <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-300 dark:border-emerald-800 rounded-xl text-xs text-emerald-800 dark:text-emerald-300 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <span>✨</span>
            <span>{saveSuccessMsg}</span>
          </div>
          <button
            onClick={() => setSaveSuccessMsg(null)}
            className="text-emerald-600 hover:text-emerald-800 font-bold ml-2 text-sm"
          >
            ✕
          </button>
        </div>
      )}

      {/* Error Notification */}
      {scrapeError && (
        <div className="p-3.5 bg-red-50 dark:bg-red-950/40 border border-red-300 dark:border-red-800 rounded-xl text-xs text-red-800 dark:text-red-300 flex items-center justify-between shadow-xs">
          <div className="flex items-center gap-2">
            <span>⚠️</span>
            <span>{scrapeError}</span>
          </div>
          <button
            onClick={() => setScrapeError(null)}
            className="text-red-600 hover:text-red-800 font-bold ml-2 text-sm"
          >
            ✕
          </button>
        </div>
      )}

      {/* Ingestion Cards: Website + Facebook Page + Direct Text */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
        {/* Method 1: AI Website Scraper */}
        <div className="bg-white dark:bg-neutral-900 border-2 border-blue-500/20 dark:border-blue-500/30 rounded-2xl p-5 shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="absolute top-0 right-0 bg-blue-600 text-white text-[10px] font-bold px-3 py-0.5 rounded-bl-lg uppercase tracking-wide">
            ওয়েবসাইট এআই
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-blue-600 dark:text-blue-400">
              <span className="text-lg">🌐</span>
              <span>Website Scraper (ওয়েবসাইট লিংক)</span>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              আপনার ওয়েবসাইটের লিংক দিন। এআই পুরো সাইট পড়ে পণ্যের দাম, পলিসি ও নিয়মাবলী সাজিয়ে আনবে।
            </p>

            <form onSubmit={handleScrapeWebsite} className="space-y-3 pt-1">
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  ওয়েবসাইট লিংক (URL) *
                </label>
                <input
                  type="text"
                  required
                  disabled={isScraping}
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                  placeholder="e.g. mystore.com বা https://example.com/about"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  শিরোনাম / টাইটেল (ঐচ্ছিক)
                </label>
                <input
                  type="text"
                  disabled={isScraping}
                  value={customTitle}
                  onChange={(e) => setCustomTitle(e.target.value)}
                  placeholder="ফাঁকা রাখলে স্বয়ংক্রিয় সাইটের নাম নিবে"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                />
              </div>

              <button
                type="submit"
                disabled={isScraping || !url.trim()}
                className="w-full py-2.5 text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white cursor-pointer transition shadow-xs flex items-center justify-center gap-2"
              >
                {isScraping ? (
                  <>
                    <span className="animate-spin text-sm">⏳</span>
                    <span>{scrapingStep || "প্রসেসিং হচ্ছে..."}</span>
                  </>
                ) : (
                  <>
                    <span>🚀</span>
                    <span>তথ্য সংগ্রহ করুন ও এআই দিয়ে সাজান</span>
                  </>
                )}
              </button>
            </form>
          </div>

          <div className="mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-[11px] text-neutral-400">
            <span>✓ HTML ক্লিনিং ও সিকিউরিটি ফিল্টার</span>
            <span>✓ নোটিফিকেশন সহ এডিটর</span>
          </div>
        </div>

        {/* Method 2: Facebook Page Auto-Sync */}
        <div className="bg-white dark:bg-neutral-900 border-2 border-indigo-500/20 dark:border-indigo-500/30 rounded-2xl p-5 shadow-xs flex flex-col justify-between relative overflow-hidden">
          <div className="absolute top-0 right-0 bg-indigo-600 text-white text-[10px] font-bold px-3 py-0.5 rounded-bl-lg uppercase tracking-wide">
            ফেসবুক ১-ক্লিক
          </div>

          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-indigo-600 dark:text-indigo-400">
              <span className="text-lg">📘</span>
              <span>Facebook Page Sync (ফেসবুক পেজ)</span>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              আপনার কানেক্টেড ফেসবুক পেজের পোস্ট, বিবরণ, প্রোডাক্টের দাম ও ফোন নম্বর এআই স্বয়ংক্রিয়ভাবে পড়ে নলেজবেসে সাজিয়ে আনবে।
            </p>

            <div className="pt-2 space-y-2">
              <button
                type="button"
                onClick={handleSyncFacebook}
                disabled={isSyncingFb || isScraping}
                className="w-full py-2.5 text-xs font-semibold rounded-xl bg-indigo-600 hover:bg-indigo-700 disabled:opacity-50 text-white cursor-pointer transition shadow-xs flex items-center justify-center gap-2"
              >
                {isSyncingFb ? (
                  <>
                    <span className="animate-spin text-sm">⏳</span>
                    <span>{scrapingStep || "ফেসবুক ডাটা আনা হচ্ছে..."}</span>
                  </>
                ) : (
                  <>
                    <span>⚡</span>
                    <span>ফেসবুক পেজ থেকে তথ্য আনুন</span>
                  </>
                )}
              </button>
              <p className="text-[10px] text-neutral-400 text-center">
                (Channels পেজে ফেসবুক পেজ কানেক্ট থাকতে হবে)
              </p>
            </div>
          </div>

          <div className="mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-[11px] text-neutral-400">
            <span>✓ মেটা গ্রাফ এপিআই ইন্টিগ্রেশন</span>
            <span>✓ সাম্প্রতিক প্রোডাক্ট পোস্ট রিড</span>
          </div>
        </div>

        {/* Method 3: Manual Text / Custom Policy Ingestion */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs flex flex-col justify-between">
          <div className="space-y-3">
            <div className="flex items-center gap-2 text-sm font-bold text-neutral-900 dark:text-neutral-100">
              <span className="text-lg">📝</span>
              <span>Manual Text & Store Rules (ম্যানুয়াল নিয়ম)</span>
            </div>
            <p className="text-xs text-neutral-500 dark:text-neutral-400">
              আপনার ব্যবসার নিয়মাবলী, রিটার্ন পলিসি, ডেলিভারি চার্জ বা প্রশ্নোত্তর সরাসরি লিখে সেভ করুন।
            </p>

            <form onSubmit={handleSaveManual} className="space-y-3 pt-1">
              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  শিরোনাম / বিষয় *
                </label>
                <input
                  required
                  disabled={isSavingManual}
                  value={manualTitle}
                  onChange={(e) => setManualTitle(e.target.value)}
                  placeholder="e.g. ডেলিভারি চার্জ ও রিটার্ন পলিসি"
                  className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                />
              </div>

              <div>
                <label className="block text-[11px] font-medium text-neutral-600 dark:text-neutral-300 mb-1">
                  বিস্তারিত বিবরণ *
                </label>
                <textarea
                  required
                  rows={3}
                  disabled={isSavingManual}
                  value={manualContent}
                  onChange={(e) => setManualContent(e.target.value)}
                  placeholder="কাস্টমারকে জানানোর জন্য সঠিক নিয়মাবলী লিখুন..."
                  className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-neutral-900"
                />
              </div>

              <button
                type="submit"
                disabled={isSavingManual || !manualTitle.trim() || !manualContent.trim()}
                className="w-full py-2.5 text-xs font-semibold rounded-xl bg-neutral-900 hover:bg-black dark:bg-white dark:hover:bg-neutral-100 text-white dark:text-neutral-900 cursor-pointer transition shadow-xs flex items-center justify-center gap-2"
              >
                {isSavingManual ? (
                  <span>সংরক্ষণ হচ্ছে...</span>
                ) : (
                  <>
                    <span>+</span>
                    <span>নলেজবেসে সরাসরি যুক্ত করুন</span>
                  </>
                )}
              </button>
            </form>
          </div>

          <div className="mt-4 pt-3 border-t border-neutral-100 dark:border-neutral-800 flex items-center justify-between text-[11px] text-neutral-400">
            <span>✓ তাৎক্ষণিক RAG ইনডেক্সিং</span>
            <span>✓ চ্যাট ও ভয়েস বট কানেক্টেড</span>
          </div>
        </div>
      </div>

      {/* INTERACTIVE SHOP OWNER REVIEW & EDIT MODAL / DRAWER */}
      {editingItem && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 md:p-6 overflow-y-auto">
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl w-full max-w-3xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh]">
            {/* Modal Header */}
            <div className="p-4 md:p-5 border-b border-neutral-200 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/30 flex items-center justify-between">
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                  <span>🏪</span>
                  <span>
                    {editingItem.isNewFromScrape
                      ? "দোকান মালিকের এডিটর (Review & Edit Before Save)"
                      : "নলেজ আইটেম এডিট করুন"}
                  </span>
                </h3>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
                  {editingItem.isNewFromScrape
                    ? "এআই পুরো সাইট পড়ে নিচের তথ্যগুলো সাজিয়েছে। দয়া করে যাচাই করুন, নতুন তথ্য যোগ করুন বা ভুল মুছে দিন।"
                    : "তথ্য পরিবর্তন করুন এবং সেভ বাটনে ক্লিক করলে তা স্বয়ংক্রিয়ভাবে রি-ইনডেক্স হবে।"}
                </p>
              </div>
              <button
                onClick={() => setEditingItem(null)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 p-1 text-lg font-bold"
              >
                ✕
              </button>
            </div>

            {/* Modal Body */}
            <div className="p-4 md:p-6 space-y-4 overflow-y-auto flex-1">
              {/* Title & Source URL */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                    ডকুমেন্ট টাইটেল:
                  </label>
                  <input
                    type="text"
                    value={editingItem.title}
                    onChange={(e) => setEditingItem({ ...editingItem, title: e.target.value })}
                    className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                {editingItem.sourceUrl && (
                  <div>
                    <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300 mb-1">
                      উৎস ওয়েবসাইট (Source URL):
                    </label>
                    <input
                      type="text"
                      readOnly
                      value={editingItem.sourceUrl}
                      className="w-full px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-800 bg-neutral-100 dark:bg-neutral-800 text-neutral-500 truncate"
                    />
                  </div>
                )}
              </div>

              {/* Detected Phone & Email Badges if any */}
              {((editingItem.detectedPhones && editingItem.detectedPhones.length > 0) ||
                (editingItem.detectedEmails && editingItem.detectedEmails.length > 0)) && (
                <div className="p-2.5 bg-blue-50/60 dark:bg-blue-950/30 rounded-xl border border-blue-100 dark:border-blue-900/50 flex flex-wrap items-center gap-2 text-xs">
                  <span className="font-semibold text-blue-800 dark:text-blue-300 text-[11px]">সাইটে প্রাপ্ত যোগাযোগ:</span>
                  {editingItem.detectedPhones?.map((phone, idx) => (
                    <span key={idx} className="px-2 py-0.5 bg-white dark:bg-neutral-800 border border-blue-200 dark:border-blue-800 rounded-full text-blue-700 dark:text-blue-300 text-[11px]">
                      📞 {phone}
                    </span>
                  ))}
                  {editingItem.detectedEmails?.map((email, idx) => (
                    <span key={idx} className="px-2 py-0.5 bg-white dark:bg-neutral-800 border border-blue-200 dark:border-blue-800 rounded-full text-blue-700 dark:text-blue-300 text-[11px]">
                      ✉️ {email}
                    </span>
                  ))}
                </div>
              )}

              {/* Quick Template Inserters */}
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-semibold text-neutral-700 dark:text-neutral-300">
                    স্টোর নলেজ কনটেন্ট (এডিট বা নতুন নিয়ম যোগ করুন):
                  </label>
                  <span className="text-[11px] text-neutral-400">Markdown ফরম্যাট সমর্থিত</span>
                </div>

                <div className="flex flex-wrap gap-2 mb-2">
                  <button
                    type="button"
                    onClick={() => insertSnippet("\n- 🛍️ পণ্য: [নাম] | দাম: [৳ ০০০] | স্টক: [অ্যাভেইলেবল]")}
                    className="text-[11px] px-2.5 py-1 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-lg text-neutral-700 dark:text-neutral-300 transition"
                  >
                    + পণ্য যোগ করুন
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet("\n- 🚚 ডেলিভারি নিয়ম: ঢাকার ভেতর ৮০ টাকা (২৪-৪৮ ঘণ্টা), ঢাকার বাইরে ১৫০ টাকা (২-৪ দিন)।")}
                    className="text-[11px] px-2.5 py-1 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-lg text-neutral-700 dark:text-neutral-300 transition"
                  >
                    + ডেলিভারি চার্জ যোগ করুন
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet("\n- 🔄 রিটার্ন পলিসি: পণ্য ডেলিভারির ৩ দিনের মধ্যে কোনো ত্রুটি থাকলে সরাসরি রিপ্লেসমেন্ট প্রদান করা হয়।")}
                    className="text-[11px] px-2.5 py-1 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-lg text-neutral-700 dark:text-neutral-300 transition"
                  >
                    + রিটার্ন পলিসি যোগ করুন
                  </button>
                  <button
                    type="button"
                    onClick={() => insertSnippet("\n- 💳 পেমেন্ট মাধ্যম: ক্যাশ অন ডেলিভারি (COD), বিকাশ, নগদ ও রকেট।")}
                    className="text-[11px] px-2.5 py-1 bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 dark:hover:bg-neutral-700 rounded-lg text-neutral-700 dark:text-neutral-300 transition"
                  >
                    + পেমেন্ট মাধ্যম যোগ করুন
                  </button>
                </div>

                <textarea
                  rows={14}
                  value={editingItem.content}
                  onChange={(e) => setEditingItem({ ...editingItem, content: e.target.value })}
                  placeholder="এআই জেনারেটেড তথ্য এখানে শো করবে, আপনি ইচ্ছেমতো টাইপ বা এডিট করতে পারবেন..."
                  className="w-full px-3.5 py-3 text-xs font-mono rounded-xl border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-neutral-900 dark:text-neutral-100 focus:outline-hidden focus:ring-2 focus:ring-blue-500 leading-relaxed"
                />
              </div>
            </div>

            {/* Modal Footer */}
            <div className="p-4 border-t border-neutral-200 dark:border-neutral-800 bg-neutral-50 dark:bg-neutral-900/80 flex items-center justify-between gap-3">
              <button
                type="button"
                onClick={() => setEditingItem(null)}
                className="px-4 py-2 text-xs font-medium rounded-xl border border-neutral-300 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition"
              >
                বাতিল করুন (Cancel)
              </button>

              <button
                type="button"
                disabled={isSavingEdit || !editingItem.title.trim() || !editingItem.content.trim()}
                onClick={handleSaveEditedItem}
                className="px-5 py-2 text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white cursor-pointer transition shadow-xs flex items-center gap-2"
              >
                {isSavingEdit ? (
                  <span>সংরক্ষণ ও আরএজি ইনডেক্স হচ্ছে...</span>
                ) : (
                  <>
                    <span>✅</span>
                    <span>নলেজবেসে সেভ ও আরএজি ইনডেক্স করুন</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Active Knowledge Items Table / List */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
              <span>📚</span>
              <span>Active Knowledge Base Items ({items.length})</span>
            </h3>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
              এআই কাস্টমারদের প্রশ্নের উত্তর দিতে এই নলেজবেসের তথ্য ব্যবহার করে।
            </p>
          </div>
          <span className="text-[11px] px-2.5 py-0.5 bg-emerald-50 dark:bg-emerald-950 text-emerald-700 dark:text-emerald-300 rounded-full border border-emerald-200 dark:border-emerald-800 font-medium">
            Semantic Vector RAG Active
          </span>
        </div>

        {items.length === 0 ? (
          <div className="text-center py-10 border border-dashed border-neutral-200 dark:border-neutral-800 rounded-xl space-y-2">
            <span className="text-2xl">📖</span>
            <p className="text-neutral-500 text-xs">
              এখনো কোনো নলেজ আইটেম যুক্ত করা হয়নি।
            </p>
            <p className="text-neutral-400 text-[11px]">
              উপরের বক্স থেকে ওয়েবসাইটের লিংক দিন অথবা সরাসরি নিয়মাবলী লিখে সেভ করুন।
            </p>
          </div>
        ) : (
          <div className="divide-y divide-neutral-100 dark:divide-neutral-800">
            {items.map((item) => (
              <div
                key={item.id}
                className="py-3.5 flex flex-col md:flex-row md:items-center justify-between gap-3 hover:bg-neutral-50/60 dark:hover:bg-neutral-800/20 px-2 rounded-xl transition"
              >
                <div className="overflow-hidden space-y-1 flex-1">
                  <div className="flex items-center gap-2">
                    <span className="text-sm">
                      {item.sourceType === "url" ? "🌐" : item.sourceType === "faq" ? "❓" : "📄"}
                    </span>
                    <h4 className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 truncate">
                      {item.title}
                    </h4>
                    <span className="text-[10px] px-2 py-0.5 rounded-full font-medium bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 shrink-0">
                      {item.processedStatus === "processed" ? "RAG Indexed ✓" : "Processing"}
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-500 dark:text-neutral-400 line-clamp-2 leading-relaxed">
                    {item.content.replace(/^\[.*?\]\n+/, "")}
                  </p>
                </div>

                <div className="shrink-0 flex items-center gap-2 self-end md:self-auto">
                  <button
                    type="button"
                    onClick={() =>
                      setEditingItem({
                        id: item.id,
                        title: item.title,
                        content: item.content,
                        sourceType: (item.sourceType as "url" | "text" | "faq") || "text",
                        isNewFromScrape: false,
                      })
                    }
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 transition flex items-center gap-1 cursor-pointer"
                  >
                    <span>✏️</span>
                    <span>এডিট করুন</span>
                  </button>

                  <button
                    type="button"
                    disabled={deletingId === item.id}
                    onClick={() => handleDeleteItem(item.id)}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-red-200 dark:border-red-900/50 hover:bg-red-50 dark:hover:bg-red-950/30 text-red-600 dark:text-red-400 transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  >
                    <span>🗑️</span>
                    <span>{deletingId === item.id ? "মুছছে..." : "মুছুন"}</span>
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
