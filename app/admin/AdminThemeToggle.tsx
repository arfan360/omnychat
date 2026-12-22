"use client";

import { useEffect, useState } from "react";
import { useTheme } from "next-themes";

/**
 * Clean 3-mode theme switcher for the Super Admin Console:
 *   - Light ("নরমাল")
 *   - Dark ("নাইট")
 *   - System ("সিস্টেম")
 */
export default function AdminThemeToggle() {
  const { theme, resolvedTheme, setTheme } = useTheme();
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    const t = window.setTimeout(() => setMounted(true), 0);
    return () => window.clearTimeout(t);
  }, []);

  if (!mounted) {
    return (
      <div className="h-8 w-28 rounded-xl border border-slate-300 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-900" />
    );
  }

  const active = theme === "system" ? "system" : resolvedTheme === "light" ? "light" : "dark";

  return (
    <div
      className="inline-flex items-center p-0.5 rounded-xl border border-slate-300 dark:border-slate-700/80 bg-slate-100 dark:bg-slate-900 text-[11px] font-semibold"
      role="group"
      aria-label="থিম পরিবর্তন করুন"
    >
      <button
        type="button"
        onClick={() => setTheme("light")}
        title="নরমাল (Light) মোড"
        className={`px-2 py-1 rounded-lg transition cursor-pointer ${
          active === "light"
            ? "bg-white text-slate-900 shadow-xs"
            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
        }`}
      >
        ☀️ <span className="hidden sm:inline">নরমাল</span>
      </button>
      <button
        type="button"
        onClick={() => setTheme("dark")}
        title="নাইট (Dark) মোড"
        className={`px-2 py-1 rounded-lg transition cursor-pointer ${
          active === "dark"
            ? "bg-slate-800 text-white shadow-xs"
            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
        }`}
      >
        🌙 <span className="hidden sm:inline">নাইট</span>
      </button>
      <button
        type="button"
        onClick={() => setTheme("system")}
        title="সিস্টেম অনুযায়ী"
        className={`px-2 py-1 rounded-lg transition cursor-pointer ${
          active === "system"
            ? "bg-blue-600 text-white shadow-xs"
            : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
        }`}
      >
        🖥️
      </button>
    </div>
  );
}
