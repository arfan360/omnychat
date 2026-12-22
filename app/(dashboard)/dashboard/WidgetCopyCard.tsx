"use client";

import { useState, useEffect } from "react";

export function WidgetCopyCard({
  workspaceId,
  workspaceName,
}: {
  workspaceId: string;
  workspaceName: string;
}) {
  const [copied, setCopied] = useState(false);
  const [origin, setOrigin] = useState("https://your-domain.com");

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOrigin(window.location.origin);
  }, []);

  const embedCode = `<script src="${origin}/widget.js" data-workspace="${workspaceId}" async></script>`;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(embedCode);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // clipboard fallback
    }
  };

  return (
    <div className="bg-slate-900 dark:bg-neutral-900 text-white rounded-2xl p-6 border border-slate-800 dark:border-neutral-800 shadow-sm space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="space-y-1">
          <span className="inline-flex px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-blue-500/20 text-blue-300 border border-blue-500/30">
            ওয়েব লাইভ চ্যাট উইজেট
          </span>
          <h2 className="text-base md:text-lg font-bold tracking-tight">
            ১-লাইনে আপনার ওয়েবসাইটে চ্যাট ও ভয়েস উইজেট যুক্ত করুন
          </h2>
          <p className="text-xs sm:text-[13px] text-slate-300 leading-relaxed">
            নিচের কোডটি কপি করে {workspaceName}-এর ওয়েবসাইটের <code className="font-mono text-emerald-300">&lt;/body&gt;</code> ট্যাগের আগে পেস্ট করুন।
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <a
            href={`/widget?workspaceId=${workspaceId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-slate-800 hover:bg-slate-700 border border-slate-700 text-white transition inline-flex items-center gap-1.5"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M10 6H6a2 2 0 00-2 2v10a2 2 0 002 2h10a2 2 0 002-2v-4M14 4h6m0 0v6m0-6L10 14" /></svg>
            <span>লাইভ প্রিভিউ</span>
          </a>
          <button
            type="button"
            onClick={() => void handleCopy()}
            className="px-4 py-2 rounded-xl text-xs font-semibold bg-white text-slate-900 hover:bg-slate-100 transition cursor-pointer inline-flex items-center gap-1.5"
          >
            {copied ? (
              <>
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2.5" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M5 13l4 4L19 7" /></svg>
                <span>কপি হয়েছে</span>
              </>
            ) : (
              <>
                <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8 16H6a2 2 0 01-2-2V6a2 2 0 012-2h8a2 2 0 012 2v2m-6 12h8a2 2 0 002-2v-8a2 2 0 00-2-2h-8a2 2 0 00-2 2v8a2 2 0 002 2z" /></svg>
                <span>কোড কপি করুন</span>
              </>
            )}
          </button>
        </div>
      </div>

      <div className="bg-slate-950 p-3.5 rounded-xl border border-slate-800 font-mono text-xs text-emerald-300 overflow-x-auto select-all">
        <code>{embedCode}</code>
      </div>
    </div>
  );
}
