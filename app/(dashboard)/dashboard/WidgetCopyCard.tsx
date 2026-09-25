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

  // Must run client-side only to avoid SSR/client hydration mismatch
  useEffect(() => {
    // The browser origin is unavailable during SSR and must be copied into state after mount.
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
      // fallback
    }
  };

  return (
    <div className="bg-gradient-to-r from-blue-600 via-indigo-600 to-purple-600 text-white rounded-2xl p-5 md:p-6 shadow-md space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <span className="px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-white/20 text-white uppercase tracking-wider">
            Web Live Chat Widget
          </span>
          <h2 className="text-base md:text-lg font-bold mt-1">
            ১-লাইনে আপনার ওয়েবসাইটে AI চ্যাট ও ভয়েস উইজেট যুক্ত করুন
          </h2>
          <p className="text-xs text-blue-100 mt-0.5">
            নিচের কোডটি কপি করে {workspaceName}-এর ওয়েবসাইট বা ল্যান্ডিং পেইজের &lt;/body&gt; এর আগে বসিয়ে দিন।
          </p>
        </div>

        <div className="flex items-center gap-2 self-start sm:self-auto shrink-0">
          <a
            href={`/widget?workspaceId=${workspaceId}`}
            target="_blank"
            rel="noopener noreferrer"
            className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-white/20 hover:bg-white/30 text-white transition backdrop-blur-xs cursor-pointer flex items-center gap-1.5"
          >
            <span>👁️</span>
            <span>লাইভ প্রিভিউ দেখুন</span>
          </a>
          <button
            onClick={handleCopy}
            className="px-4 py-2 rounded-xl text-xs font-bold bg-white text-blue-700 hover:bg-blue-50 transition shadow-xs cursor-pointer flex items-center gap-1.5"
          >
            <span>{copied ? "✓ কপি হয়েছে!" : "📋 কোড কপি করুন"}</span>
          </button>
        </div>
      </div>

      <div className="bg-black/30 backdrop-blur-xs p-3 rounded-xl border border-white/10 font-mono text-[11px] text-blue-100 overflow-x-auto select-all">
        <code>{embedCode}</code>
      </div>
    </div>
  );
}
