"use client";

import { useState, useEffect } from "react";

interface Props {
  workspaceId: string;
  workspaceName: string;
  appUrl?: string;
}

export default function WebsiteEmbedCard({ workspaceId, workspaceName, appUrl }: Props) {
  const [copiedType, setCopiedType] = useState<"script" | "iframe" | null>(null);
  const [origin, setOrigin] = useState(appUrl || "http://localhost:3000");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrigin(window.location.origin);
  }, []);

  const scriptCode = `<!-- Omnichat Live Chat Widget for ${workspaceName} -->\n<script src="${origin}/widget.js" data-workspace="${workspaceId}" async></script>`;
  const iframeCode = `<iframe src="${origin}/widget?workspaceId=${workspaceId}" width="380" height="560" style="border:none; border-radius:16px; box-shadow:0 10px 25px rgba(0,0,0,0.15);" allow="microphone"></iframe>`;

  const copyToClipboard = async (text: string, type: "script" | "iframe") => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 2200);
    } catch {
      // Clipboard blocked in restricted context
    }
  };

  return (
    <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 shadow-xs space-y-5 mb-8">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4">
        <div className="flex items-start gap-3.5">
          <div className="w-10 h-10 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 border border-emerald-200/80 dark:border-emerald-800/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth="1.9" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 21a9 9 0 100-18 9 9 0 000 18zm0 0c2.2 0 4-4.03 4-9s-1.8-9-4-9-4 4.03-4 9 1.8 9 4 9zM3.6 9h16.8M3.6 15h16.8" />
            </svg>
          </div>
          <div className="space-y-1">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-emerald-100/80 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-300">
              ওয়েবসাইট কানেক্টর
            </span>
            <h2 className="text-base font-bold text-slate-900 dark:text-white leading-snug">
              যেকোনো ওয়েবসাইটে লাইভ চ্যাট ও AI উইজেট যুক্ত করুন
            </h2>
            <p className="text-xs sm:text-[13px] text-slate-600 dark:text-neutral-400 leading-relaxed max-w-2xl">
              আপনার WordPress, Shopify অথবা কাস্টম HTML ওয়েবসাইটে নিচের কোডটি বসালেই স্বয়ংক্রিয়ভাবে চ্যাট বাটন চালু হয়ে যাবে।
            </p>
          </div>
        </div>

        <a
          href={`/widget?workspaceId=${workspaceId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 dark:hover:bg-neutral-700 text-xs font-semibold text-slate-800 dark:text-neutral-200 transition shrink-0 self-start"
        >
          <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" />
          </svg>
          <span>লাইভ প্রিভিউ</span>
        </a>
      </div>

      {/* Script Embed Code */}
      <div className="space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="text-xs sm:text-[13px] font-semibold text-slate-800 dark:text-neutral-200 flex items-center gap-2">
            <svg className="w-4 h-4 text-slate-500 dark:text-neutral-400 shrink-0" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M10 20l4-16m4 4l4 4-4 4M6 16l-4-4 4-4" />
            </svg>
            <span>১-লাইনের স্ক্রিপ্ট কোড (ফ্লোটিং চ্যাট বাটন)</span>
          </label>
          <button
            type="button"
            onClick={() => void copyToClipboard(scriptCode, "script")}
            className="inline-flex items-center gap-1.5 text-xs px-3.5 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 font-semibold transition cursor-pointer"
          >
            {copiedType === "script" ? (
              <>
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" />
                </svg>
                <span>কপি হয়েছে</span>
              </>
            ) : (
              <>
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" />
                </svg>
                <span>কোড কপি করুন</span>
              </>
            )}
          </button>
        </div>

        <pre className="p-4 rounded-xl bg-slate-950 text-emerald-300 font-mono text-xs overflow-x-auto select-all leading-relaxed border border-slate-800">
          {scriptCode}
        </pre>
      </div>

      {/* Iframe & Install Hint */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-4 border-t border-slate-100 dark:border-neutral-800">
        <p className="text-xs text-slate-600 dark:text-neutral-400">
          ওয়েবসাইটের HTML ফাইলের <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-neutral-800 font-mono text-[11px] font-semibold text-slate-900 dark:text-neutral-200">&lt;/body&gt;</code> ট্যাগের ঠিক আগে কোডটি পেস্ট করুন।
        </p>
        <button
          type="button"
          onClick={() => void copyToClipboard(iframeCode, "iframe")}
          className="inline-flex items-center gap-1.5 text-xs px-3 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-300 font-semibold transition cursor-pointer shrink-0 self-start sm:self-auto"
        >
          <span>{copiedType === "iframe" ? "আইফ্রেম কপি হয়েছে" : "আইফ্রেম কোড কপি করুন"}</span>
        </button>
      </div>
    </div>
  );
}
