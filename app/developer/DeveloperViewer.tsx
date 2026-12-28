"use client";

import Link from "next/link";
import { useSyncExternalStore } from "react";
import { DEVELOPER_CREDIT } from "@/app/_components/HomeLanding";
import type { Locale } from "@/lib/i18n/dictionary";

const LOCALE_STORAGE_KEY = "omnichat-locale";

const subscribeLocaleStorage = (cb: () => void) => {
  window.addEventListener("storage", cb);
  return () => window.removeEventListener("storage", cb);
};

function readStoredLocale(): Locale {
  try {
    return window.localStorage.getItem(LOCALE_STORAGE_KEY) === "en" ? "en" : "bn";
  } catch {
    return "bn";
  }
}

export function DeveloperViewer() {
  const locale = useSyncExternalStore<Locale>(
    subscribeLocaleStorage,
    readStoredLocale,
    () => "bn"
  );

  const isBn = locale === "bn";
  const displayName = isBn ? DEVELOPER_CREDIT.nameBn : DEVELOPER_CREDIT.name;
  const backLabel = isBn ? "Omnichat-এ ফিরে যান" : "Back to Omnichat";
  const subtitle = isBn ? "ডেভেলপার পোর্টফোলিও" : "Developer Portfolio";
  const openNewTabLabel = isBn ? "নতুন ট্যাবে খুলুন" : "Open in new tab";

  return (
    <div className="h-dvh w-full flex flex-col bg-slate-50 dark:bg-neutral-950 text-slate-900 dark:text-neutral-100 overflow-hidden">
      {/* Compact Sticky Return Bar */}
      <header className="shrink-0 z-40 border-b border-slate-200/80 dark:border-neutral-800/80 bg-white/90 dark:bg-neutral-950/90 backdrop-blur-xl">
        <div className="mx-auto max-w-7xl px-3 sm:px-5 h-14 flex items-center justify-between gap-2 sm:gap-4">
          <Link
            href="/"
            className="group inline-flex items-center gap-1.5 sm:gap-2 whitespace-nowrap shrink-0 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-100/80 dark:bg-neutral-900 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 hover:border-emerald-500/40 px-2.5 sm:px-3.5 py-1.5 text-xs sm:text-sm font-semibold text-slate-800 dark:text-neutral-100 transition-all duration-200"
          >
            <svg
              className="w-4 h-4 transition-transform duration-200 group-hover:-translate-x-0.5 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M10.5 19.5L3 12m0 0l7.5-7.5M3 12h18" />
            </svg>
            <span className="hidden min-[380px]:inline">{backLabel}</span>
            <span className="min-[380px]:hidden">{isBn ? "ফিরে যান" : "Back"}</span>
          </Link>

          <div className="flex items-center gap-2 min-w-0">
            <span
              aria-hidden="true"
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gradient-to-br from-emerald-600 to-cyan-600 text-white text-[11px] font-extrabold shadow-xs"
            >
              RA
            </span>
            <div className="leading-tight min-w-0">
              <p className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white truncate">
                {displayName}
              </p>
              <p className="hidden sm:block text-[10px] font-medium text-slate-500 dark:text-neutral-400">
                {subtitle}
              </p>
            </div>
          </div>

          <a
            href={DEVELOPER_CREDIT.portfolioUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="group inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white text-[11px] sm:text-xs font-semibold px-2.5 sm:px-3.5 py-1.5 sm:py-2 shadow-xs transition-all duration-200"
          >
            <span className="hidden sm:inline">{openNewTabLabel}</span>
            <span className="sm:hidden">{isBn ? "আলাদা ট্যাব" : "New tab"}</span>
            <svg
              className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5 group-hover:-translate-y-0.5 shrink-0"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
              viewBox="0 0 24 24"
              aria-hidden="true"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M13.5 6H5.25A2.25 2.25 0 003 8.25v10.5A2.25 2.25 0 005.25 21h10.5A2.25 2.25 0 0018 18.75V10.5m-10.5 6L21 3m0 0h-5.25M21 3v5.25"
              />
            </svg>
          </a>
        </div>
      </header>

      {/* Embedded Portfolio Frame */}
      <main className="flex-1 min-h-0 w-full bg-slate-950">
        <iframe
          src={DEVELOPER_CREDIT.portfolioUrl}
          title={`${DEVELOPER_CREDIT.name} — Portfolio`}
          className="w-full h-full border-0"
          sandbox="allow-scripts allow-same-origin allow-forms allow-popups allow-popups-to-escape-sandbox"
          referrerPolicy="no-referrer-when-downgrade"
        />
      </main>
    </div>
  );
}
