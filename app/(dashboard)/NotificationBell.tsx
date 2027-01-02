"use client";

import { useEffect, useState } from "react";
import { OPEN_NOTIFICATIONS_EVENT } from "@/lib/notifications/prefs";

/**
 * Unified Notification Bell button for sidebar and mobile header.
 * Opens the global FloatingNotificationCenter panel so there is one clean,
 * feature-rich source of truth for alerts, filters, deletes, replies, and push setup.
 */
export function NotificationBell({ compact = false }: { compact?: boolean }) {
  const [unreadCount, setUnreadCount] = useState(0);

  useEffect(() => {
    const syncInitial = async () => {
      try {
        const res = await fetch("/api/notifications?unreadOnly=1&limit=99", { cache: "no-store" });
        if (res.ok) {
          const d = await res.json();
          setUnreadCount(Number(d.unreadCount ?? (d.notifications?.length || 0)));
        }
      } catch {
        // ignore
      }
    };
    const timer = window.setTimeout(() => void syncInitial(), 0);

    const onCount = (e: Event) => {
      const count = (e as CustomEvent<number>).detail;
      if (typeof count === "number") setUnreadCount(count);
    };
    window.addEventListener("omnichat:unread-count", onCount);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("omnichat:unread-count", onCount);
    };
  }, []);

  const openPanel = () => {
    window.dispatchEvent(new CustomEvent(OPEN_NOTIFICATIONS_EVENT, { detail: { tab: "inbox" } }));
  };

  return (
    <button
      type="button"
      onClick={openPanel}
      className={`relative flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 hover:bg-slate-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-slate-700 dark:text-neutral-200 cursor-pointer transition ${
        compact ? "px-2 py-1.5 text-[11px]" : "w-full px-3 py-2 text-xs font-semibold"
      }`}
      aria-label="নোটিফিকেশন"
    >
      <span>🔔</span>
      {!compact && <span>নোটিফিকেশন</span>}
      {unreadCount > 0 && (
        <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold leading-none">
          {unreadCount > 99 ? "99+" : unreadCount}
        </span>
      )}
    </button>
  );
}
