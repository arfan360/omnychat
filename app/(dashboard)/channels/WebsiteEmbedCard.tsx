"use client";

import { useState } from "react";

interface Props {
  workspaceId: string;
  workspaceName: string;
  appUrl?: string;
}

export default function WebsiteEmbedCard({ workspaceId, workspaceName, appUrl }: Props) {
  const [copiedType, setCopiedType] = useState<"script" | "iframe" | null>(null);

  const origin = typeof window !== "undefined" ? window.location.origin : (appUrl || "http://localhost:3000");

  const scriptCode = `<!-- Omnichat AI Live Chat Widget for ${workspaceName} -->\n<script src="${origin}/widget.js" data-workspace="${workspaceId}" async></script>`;

  const iframeCode = `<iframe src="${origin}/widget?workspaceId=${workspaceId}" width="380" height="560" style="border:none; border-radius:16px; box-shadow:0 10px 25px rgba(0,0,0,0.15);" allow="microphone"></iframe>`;

  const copyToClipboard = (text: string, type: "script" | "iframe") => {
    navigator.clipboard.writeText(text);
    setCopiedType(type);
    setTimeout(() => setCopiedType(null), 2500);
  };

  return (
    <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/60 bg-gradient-to-br from-emerald-50/70 via-teal-50/40 to-white dark:from-emerald-950/30 dark:via-teal-950/20 dark:to-neutral-900 p-5 shadow-sm space-y-4 mb-8">
      <div className="flex items-start justify-between gap-3">
        <div className="space-y-1">
          <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-600 text-white shadow-xs">
            <span>🌐</span> ওয়েবসাইট কানেক্টর (Universal Web Widget)
          </span>
          <h2 className="text-base font-bold text-neutral-900 dark:text-white">
            যেকোনো ওয়েবসাইটে AI চ্যাটবট যুক্ত করুন
          </h2>
          <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
            আপনার ওয়ার্ডপ্রেস (WordPress), শপিফাই (Shopify), লারাকাস্ট বা যেকোনো কাস্টম ওয়েবসাইটে এই ১ লাইনের কোড বসিয়ে দিলেই স্বয়ংক্রিয়ভাবে চ্যাটবট চালু হয়ে যাবে।
          </p>
        </div>
      </div>

      {/* Script Embed Code */}
      <div className="space-y-2">
        <div className="flex items-center justify-between">
          <label className="text-xs font-bold text-neutral-800 dark:text-neutral-200 flex items-center gap-1.5">
            <span>✨</span>
            <span>১-লাইনের স্ক্রিপ্ট কোড (ফ্লোটিং চ্যাট বাটন):</span>
          </label>
          <button
            type="button"
            onClick={() => copyToClipboard(scriptCode, "script")}
            className="text-xs px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-semibold transition cursor-pointer shadow-2xs flex items-center gap-1"
          >
            <span>{copiedType === "script" ? "✓ কপি হয়েছে!" : "📋 কোড কপি করুন"}</span>
          </button>
        </div>

        <pre className="p-3 rounded-xl bg-neutral-900 text-emerald-300 font-mono text-[11px] overflow-x-auto select-all leading-relaxed border border-neutral-800">
          {scriptCode}
        </pre>
      </div>

      {/* Iframe Option */}
      <div className="space-y-2 pt-1 border-t border-emerald-100 dark:border-emerald-900/40">
        <div className="flex items-center justify-between">
          <label className="text-[11px] font-semibold text-neutral-700 dark:text-neutral-300">
            বা পেজের ভেতরে সরাসরি চ্যাট উইন্ডো দেখাতে চাইলে (Iframe):
          </label>
          <button
            type="button"
            onClick={() => copyToClipboard(iframeCode, "iframe")}
            className="text-[11px] px-2.5 py-0.5 rounded-lg border border-neutral-300 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 font-medium transition cursor-pointer"
          >
            <span>{copiedType === "iframe" ? "✓ কপি হয়েছে" : "আইফ্রেম কোড কপি"}</span>
          </button>
        </div>
      </div>

      {/* Guide & Test Link */}
      <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-xl bg-white dark:bg-neutral-950 border border-emerald-100 dark:border-emerald-900/40 text-[11px]">
        <span className="text-neutral-500">
          💡 আপনার ওয়েবসাইটের HTML ফাইলের <code className="font-bold text-neutral-800 dark:text-neutral-200">&lt;/body&gt;</code> ট্যাগের ঠিক উপরে এই কোডটি পেস্ট করুন।
        </span>
        <a
          href={`/widget?workspaceId=${workspaceId}`}
          target="_blank"
          rel="noopener noreferrer"
          className="text-blue-600 dark:text-blue-400 font-bold hover:underline flex items-center gap-1"
        >
          <span>🚀</span>
          <span>লাইভ চ্যাট উইজেট টেস্ট করুন ↗</span>
        </a>
      </div>
    </div>
  );
}
