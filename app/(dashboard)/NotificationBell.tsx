"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";

interface NotificationRow {
  id: string;
  type: string;
  title: string;
  body: string | null;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

export function NotificationBell({ compact = false }: { compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/notifications", { cache: "no-store" });
      if (res.ok) {
        const d = await res.json();
        setItems((d.notifications || []) as NotificationRow[]);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void load(), 0);
    const interval = window.setInterval(() => void load(), 45_000);
    return () => {
      window.clearTimeout(id);
      window.clearInterval(interval);
    };
  }, [load]);

  const unreadCount = items.filter((i) => !i.isRead).length;

  const markAllRead = async () => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    });
    setItems((prev) => prev.map((i) => ({ ...i, isRead: true })));
  };

  const markOneRead = async (id: string) => {
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    });
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, isRead: true } : i)));
  };

  return (
    <div className="relative">
      <button
        type="button"
        onClick={() => {
          setOpen((p) => !p);
          if (!open) void load();
        }}
        className={`relative flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 hover:bg-slate-100 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-slate-700 dark:text-neutral-200 cursor-pointer transition ${
          compact ? "px-2 py-1.5 text-[11px]" : "w-full px-3 py-2 text-xs font-semibold"
        }`}
        aria-label="নোটিফিকেশন"
      >
        <span>🔔</span>
        {!compact && <span>নোটিফিকেশন</span>}
        {unreadCount > 0 && (
          <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold leading-none">
            {unreadCount}
          </span>
        )}
      </button>

      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div
            className={`absolute z-50 mt-2 w-80 max-w-[90vw] rounded-2xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 shadow-2xl overflow-hidden ${
              compact ? "right-0" : "left-0"
            }`}
          >
            <div className="px-4 py-2.5 border-b border-slate-100 dark:border-neutral-800 flex items-center justify-between text-xs">
              <span className="font-bold text-slate-900 dark:text-white">
                নোটিফিকেশন ({unreadCount} অপঠিত)
              </span>
              {unreadCount > 0 && (
                <button
                  type="button"
                  onClick={() => void markAllRead()}
                  className="text-blue-600 dark:text-blue-400 font-semibold cursor-pointer"
                >
                  সব পঠিত
                </button>
              )}
            </div>
            <div className="max-h-80 overflow-y-auto divide-y divide-slate-100 dark:divide-neutral-800 text-xs">
              {loading && items.length === 0 ? (
                <p className="p-4 text-center text-slate-400">লোড হচ্ছে…</p>
              ) : items.length === 0 ? (
                <p className="p-6 text-center text-slate-400">কোনো নোটিফিকেশন নেই।</p>
              ) : (
                items.map((n) => (
                  <div
                    key={n.id}
                    className={`p-3 space-y-1 ${
                      n.isRead ? "opacity-75" : "bg-blue-50/60 dark:bg-blue-950/20"
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-bold text-slate-900 dark:text-white">{n.title}</p>
                      {!n.isRead && (
                        <button
                          type="button"
                          onClick={() => void markOneRead(n.id)}
                          className="text-[10px] text-blue-600 shrink-0 cursor-pointer"
                        >
                          ✓
                        </button>
                      )}
                    </div>
                    {n.body && <p className="text-[11px] text-slate-600 dark:text-neutral-300">{n.body}</p>}
                    <div className="flex items-center justify-between text-[10px] text-slate-400 pt-0.5">
                      <span>{new Date(n.createdAt).toLocaleString("bn-BD", { dateStyle: "short", timeStyle: "short" })}</span>
                      {n.linkUrl && (
                        <Link
                          href={n.linkUrl}
                          onClick={() => setOpen(false)}
                          className="text-blue-600 dark:text-blue-400 font-semibold hover:underline"
                        >
                          দেখুন →
                        </Link>
                      )}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
