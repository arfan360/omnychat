"use client";

import { useEffect, useState } from "react";

/**
 * Compact desktop expand/collapse width toggle for the Super Admin Console.
 * Toggles `.admin-full-width` on `<main>` so the center panel stretches edge-to-edge.
 */
export default function AdminWidthToggle() {
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const saved = window.localStorage.getItem("omnichat-admin-wide") === "1";
    const t = window.setTimeout(() => {
      setExpanded(saved);
      const mainEl = document.getElementById("admin-main-content");
      if (mainEl) {
        mainEl.classList.toggle("max-w-7xl", !saved);
        mainEl.classList.toggle("max-w-none", saved);
      }
    }, 0);
    return () => window.clearTimeout(t);
  }, []);

  const toggle = () => {
    const next = !expanded;
    setExpanded(next);
    window.localStorage.setItem("omnichat-admin-wide", next ? "1" : "0");
    const mainEl = document.getElementById("admin-main-content");
    if (mainEl) {
      mainEl.classList.toggle("max-w-7xl", !next);
      mainEl.classList.toggle("max-w-none", next);
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      title={expanded ? "মাঝারি প্রস্থে ফিরুন" : "মূল প্যানেল পুরো স্ক্রিনে বড় করুন"}
      className="hidden lg:inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border border-slate-300 dark:border-slate-700/80 bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 text-[11px] font-semibold text-slate-700 dark:text-slate-200 transition cursor-pointer"
    >
      <span>{expanded ? "⤡" : "⤢"}</span>
      <span>{expanded ? "সংকুচিত" : "বড় ভিউ"}</span>
    </button>
  );
}
