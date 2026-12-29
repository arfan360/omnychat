"use client";

import Link from "next/link";
import type { RefObject } from "react";
import type { CornerMessage } from "./types";

interface CornerMessageListProps {
  scrollRef: RefObject<HTMLDivElement | null>;
  messages: CornerMessage[];
  interimText: string;
  busy: boolean;
  isBn: boolean;
}

export function CornerMessageList({
  scrollRef,
  messages,
  interimText,
  busy,
  isBn,
}: CornerMessageListProps) {
  return (
    <div
      ref={scrollRef}
      className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5 min-h-[168px] max-h-[260px]"
    >
      {messages.length === 0 && (
        <div className="text-[11px] text-slate-500 dark:text-neutral-400 space-y-1.5 bg-slate-50 dark:bg-neutral-800/50 rounded-xl p-3">
          <p className="font-semibold text-slate-700 dark:text-neutral-200">
            {isBn ? "যেভাবে ব্যবহার করবেন:" : "Quick tips:"}
          </p>
          <p>{isBn ? '• হ্যান্ডস-ফ্রি চালু করে বলুন: "ভাই শুনছো?"' : '• Turn on Hands-Free & say "Hey assistant"'}</p>
          <p>{isBn ? '• মুখে বলুন: "উত্তর বন্ধ" / "কথা বলো"' : '• Say "Silent mode" or "Speak again"'}</p>
          <p>{isBn ? '• পিসির কাজ: "স্ক্রিনশট নাও", "নোটপ্যাড খোলো"' : '• PC actions: "screenshot", "open Notepad"'}</p>
          <p>{isBn ? "• লুকাতে/আনতে: Alt+A চাপুন" : "• Hide/Show shortcut: Alt+A"}</p>
        </div>
      )}

      {messages.map((m) => (
        <div key={m.id} className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}>
          <div
            className={`max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap space-y-1.5 ${
              m.role === "user"
                ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                : m.errorCode
                  ? "bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800"
                  : "bg-slate-100 dark:bg-neutral-800 text-slate-800 dark:text-neutral-100"
            }`}
          >
            {m.imagePreviews && m.imagePreviews.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {m.imagePreviews.map((src, idx) => (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    key={idx}
                    src={src}
                    alt={m.attachmentNames?.[idx] || "attachment"}
                    className="max-h-28 w-auto rounded-lg border border-white/20 object-cover"
                  />
                ))}
              </div>
            )}
            {m.attachmentNames && m.attachmentNames.length > 0 && (!m.imagePreviews || m.imagePreviews.length === 0) && (
              <div className="flex flex-wrap gap-1">
                {m.attachmentNames.map((n, idx) => (
                  <span key={idx} className="inline-flex items-center gap-1 rounded-md bg-white/15 px-1.5 py-0.5 text-[10px]">
                    📄 {n}
                  </span>
                ))}
              </div>
            )}
            <p>{m.text}</p>
          </div>
          {(m.errorCode === "NO_API_KEY" || m.errorCode === "DAILY_QUOTA_EXCEEDED" || m.errorCode === "ADMIN_API_DISABLED") && (
            <Link href="/settings" className="mt-1 inline-flex items-center text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline">
              {isBn ? "🔑 Settings-এ API Key যোগ করুন →" : "🔑 Add API Key in Settings →"}
            </Link>
          )}
          {m.pcQueued && (
            <Link href="/assistant" className="mt-1 inline-flex items-center text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline">
              {isBn ? "লাইভ টাস্ক দেখুন →" : "View live task →"}
            </Link>
          )}
        </div>
      ))}

      {interimText && (
        <div className="text-[11px] italic text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl px-2.5 py-1.5">
          🎙️ {interimText}
        </div>
      )}

      {busy && (
        <div className="text-[11px] text-slate-500 dark:text-neutral-400 animate-pulse">
          {isBn ? "কাজ করছি..." : "Working..."}
        </div>
      )}
    </div>
  );
}
