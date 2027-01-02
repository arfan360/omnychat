"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useLocale } from "@/app/providers";
import {
  CATEGORY_META,
  DEFAULT_NOTIFICATION_PREFS,
  OPEN_NOTIFICATIONS_EVENT,
  detectDeviceLabel,
  getNotificationIcon,
  isReplyableNotification,
  loadNotificationPrefs,
  parseReplyWorkspaceId,
  playNotificationChime,
  resolveNotificationCategory,
  safeInternalUrl,
  saveNotificationPrefs,
  urlBase64ToUint8Array,
  type NotificationCategory,
  type NotificationPrefs,
} from "@/lib/notifications/prefs";
import { NotificationSetupTab } from "./NotificationSetupTab";

export interface NotificationRow {
  id: string;
  workspaceId: string;
  type: string;
  title: string;
  body: string | null;
  linkUrl: string | null;
  isRead: boolean;
  createdAt: string;
}

type FilterId = "all" | "unread" | NotificationCategory;

export default function FloatingNotificationCenter({
  isAdminShell = false,
}: {
  isAdminShell?: boolean;
}) {
  const { locale } = useLocale();
  const isBn = locale === "bn";

  const [mounted, setMounted] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [open, setOpen] = useState(false);
  const [activeTab, setActiveTab] = useState<"inbox" | "setup">("inbox");
  const [items, setItems] = useState<NotificationRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [filter, setFilter] = useState<FilterId>("all");
  const [confirmClearAll, setConfirmClearAll] = useState(false);
  const [isSuperAdmin, setIsSuperAdmin] = useState(isAdminShell);

  const [prefs, setPrefs] = useState<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);
  const prefsRef = useRef<NotificationPrefs>(DEFAULT_NOTIFICATION_PREFS);

  // Web Push state
  const [pushConfigured, setPushConfigured] = useState(true);
  const [pushSubscriptionCount, setPushSubscriptionCount] = useState(0);
  const [permState, setPermState] = useState<NotificationPermission | "unsupported">("default");
  const [isSubscribed, setIsSubscribed] = useState(false);
  const [pushBusy, setPushBusy] = useState(false);
  const [testBusy, setTestBusy] = useState(false);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);

  // Toast preview popup when a new notification arrives while closed
  const [toastNotif, setToastNotif] = useState<NotificationRow | null>(null);
  const seenIdsRef = useRef<Set<string>>(new Set());
  const initialLoadedRef = useRef(false);

  // Inline quick reply state
  const [replyingId, setReplyingId] = useState<string | null>(null);
  const [replyText, setReplyText] = useState("");
  const [replySending, setReplySending] = useState(false);
  const [replyFeedback, setReplyFeedback] = useState<string | null>(null);

  // Reliable mobile tap + vertical drag support
  const [offsetY, setOffsetY] = useState(0);
  const dragStartRef = useRef<{ y: number; startOffset: number; moved: boolean } | null>(null);

  const updatePrefs = useCallback((next: NotificationPrefs) => {
    setPrefs(next);
    prefsRef.current = next;
    saveNotificationPrefs(next);
  }, []);

  const syncPushStatus = useCallback(async () => {
    if (typeof window === "undefined") return;
    if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
      setPermState("unsupported");
      setIsSubscribed(false);
      return;
    }
    setPermState(Notification.permission);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      if (reg) {
        const sub = await reg.pushManager.getSubscription();
        setIsSubscribed(Boolean(sub));
      } else {
        setIsSubscribed(false);
      }
    } catch {
      setIsSubscribed(false);
    }
  }, []);

  const loadNotifications = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/notifications?limit=80", { cache: "no-store" });
      if (!res.ok) return;
      const d = await res.json();
      const rows = (d.notifications || []) as NotificationRow[];
      setItems(rows);
      setIsSuperAdmin(Boolean(d.isSuperAdmin || isAdminShell));
      setPushConfigured(d.pushConfigured !== false);
      setPushSubscriptionCount(Number(d.pushSubscriptionCount || 0));

      // Detect newly arrived unread notifications for toast + chime + vibrate
      if (!initialLoadedRef.current) {
        for (const r of rows) seenIdsRef.current.add(r.id);
        initialLoadedRef.current = true;
      } else {
        const currentPrefs = prefsRef.current;
        const fresh = rows.find(
          (r) =>
            !r.isRead &&
            !seenIdsRef.current.has(r.id) &&
            !currentPrefs.mutedCategories.includes(resolveNotificationCategory(r.type))
        );
        for (const r of rows) seenIdsRef.current.add(r.id);

        if (fresh) {
          if (currentPrefs.soundEnabled) playNotificationChime();
          if (currentPrefs.vibrateEnabled && typeof navigator !== "undefined" && "vibrate" in navigator) {
            try {
              navigator.vibrate([180, 80, 180]);
            } catch {
              // ignore
            }
          }
          if (currentPrefs.popupEnabled) {
            setToastNotif(fresh);
          }
        }
      }

      // Broadcast unread count so sidebar/header NotificationBell stays in sync
      const unread = rows.filter((r) => !r.isRead).length;
      window.dispatchEvent(new CustomEvent("omnichat:unread-count", { detail: unread }));
    } catch {
      // ignore transient network error
    } finally {
      setLoading(false);
    }
  }, [isAdminShell]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const syncViewport = () => setIsDesktop(mq.matches);
    const saved = loadNotificationPrefs();
    prefsRef.current = saved;

    const timer = window.setTimeout(() => {
      setMounted(true);
      syncViewport();
      setPrefs(saved);
      void syncPushStatus();
      void loadNotifications();
    }, 0);

    const interval = window.setInterval(() => {
      void loadNotifications();
    }, 25_000);

    const onOpenEvent = (e: Event) => {
      const detail = (e as CustomEvent<{ tab?: "inbox" | "setup" }>).detail;
      if (detail?.tab) setActiveTab(detail.tab);
      setOpen(true);
      void loadNotifications();
      void syncPushStatus();
    };

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === "OMNICHAT_PUSH_RECEIVED") {
        void loadNotifications();
      } else if (event.data?.type === "OMNICHAT_PUSH_SUBSCRIPTION_CHANGE") {
        void syncPushStatus();
      }
    };

    mq.addEventListener("change", syncViewport);
    window.addEventListener(OPEN_NOTIFICATIONS_EVENT, onOpenEvent);
    navigator.serviceWorker?.addEventListener("message", onSwMessage);

    return () => {
      window.clearTimeout(timer);
      window.clearInterval(interval);
      mq.removeEventListener("change", syncViewport);
      window.removeEventListener(OPEN_NOTIFICATIONS_EVENT, onOpenEvent);
      navigator.serviceWorker?.removeEventListener("message", onSwMessage);
    };
  }, [loadNotifications, syncPushStatus]);

  useEffect(() => {
    if (!toastNotif) return;
    const t = window.setTimeout(() => setToastNotif(null), 6000);
    return () => window.clearTimeout(t);
  }, [toastNotif]);

  const handleEnablePush = async () => {
    setPushBusy(true);
    setStatusMsg(null);
    try {
      if (!("Notification" in window) || !("serviceWorker" in navigator) || !("PushManager" in window)) {
        setStatusMsg({
          ok: false,
          text: isBn ? "এই ব্রাউজারটি Web Push সমর্থন করে না।" : "Web Push is unsupported here.",
        });
        return;
      }

      const permission = await Notification.requestPermission();
      setPermState(permission);
      if (permission !== "granted") {
        setStatusMsg({
          ok: false,
          text: isBn
            ? "নোটিফিকেশন অনুমতি দেওয়া হয়নি। ব্রাউজার সেটিংস থেকে Allow করুন।"
            : "Notification permission was not granted.",
        });
        return;
      }

      const keyRes = await fetch("/api/push/public-key", { cache: "no-store" });
      const keyData = await keyRes.json().catch(() => ({}));
      if (!keyRes.ok || !keyData.configured || !keyData.publicKey) {
        setPushConfigured(false);
        setStatusMsg({
          ok: false,
          text: isBn
            ? "সার্ভারে VAPID কী সেট করা নেই — ইন-অ্যাপ অ্যালার্ট চালু আছে।"
            : "VAPID keys are missing on the server.",
        });
        return;
      }

      const reg = await navigator.serviceWorker.register("/sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
        });
      }

      const subJson = sub.toJSON();
      const saveRes = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          endpoint: sub.endpoint,
          keys: {
            p256dh: subJson.keys?.p256dh,
            auth: subJson.keys?.auth,
          },
          deviceLabel: detectDeviceLabel(),
        }),
      });

      if (!saveRes.ok) {
        setStatusMsg({
          ok: false,
          text: isBn ? "সাবস্ক্রিপশন সংরক্ষণ করা যায়নি।" : "Could not save subscription.",
        });
        return;
      }

      setIsSubscribed(true);
      setPushConfigured(true);
      await loadNotifications();
      setStatusMsg({
        ok: true,
        text: isBn
          ? "✅ এই ডিভাইসে রিয়েল পুশ নোটিফিকেশন সফলভাবে চালু হয়েছে!"
          : "✅ Push notifications enabled on this device!",
      });
    } catch (err) {
      setStatusMsg({
        ok: false,
        text: err instanceof Error ? err.message : isBn ? "পুশ চালু করা যায়নি।" : "Failed to enable push.",
      });
    } finally {
      setPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setPushBusy(true);
    setStatusMsg(null);
    try {
      const reg = await navigator.serviceWorker.getRegistration("/");
      const sub = await reg?.pushManager.getSubscription();
      if (sub) {
        await fetch("/api/push/subscribe", {
          method: "DELETE",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ endpoint: sub.endpoint }),
        }).catch(() => {});
        await sub.unsubscribe().catch(() => {});
      }
      setIsSubscribed(false);
      await loadNotifications();
      setStatusMsg({
        ok: true,
        text: isBn ? "এই ডিভাইস থেকে পুশ নোটিফিকেশন বন্ধ করা হয়েছে।" : "Push disabled on this device.",
      });
    } finally {
      setPushBusy(false);
    }
  };

  const handleSendTestPush = async () => {
    setTestBusy(true);
    setStatusMsg(null);
    try {
      const res = await fetch("/api/push/test", { method: "POST" });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setStatusMsg({ ok: false, text: d.error || (isBn ? "টেস্ট পাঠানো যায়নি।" : "Test failed.") });
      } else {
        setStatusMsg({
          ok: d.sent > 0,
          text:
            d.sent > 0
              ? isBn
                ? `✅ টেস্ট পুশ সফলভাবে ${d.sent}টি ডিভাইসে পাঠানো হয়েছে!`
                : `✅ Test push sent to ${d.sent} device(s)!`
              : isBn
              ? "⚠️ কোনো সক্রিয় সাবস্ক্রিপশন পাওয়া যায়নি। আবার Allow করুন।"
              : "No active push subscriptions found.",
        });
        await loadNotifications();
      }
    } finally {
      setTestBusy(false);
    }
  };

  const markRead = async (id: string, isRead: boolean) => {
    setItems((prev) => prev.map((i) => (i.id === id ? { ...i, isRead } : i)));
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id, isRead }),
    }).catch(() => {});
  };

  const markAllRead = async () => {
    setItems((prev) => prev.map((i) => ({ ...i, isRead: true })));
    await fetch("/api/notifications", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ markAll: true }),
    }).catch(() => {});
    window.dispatchEvent(new CustomEvent("omnichat:unread-count", { detail: 0 }));
  };

  const deleteOne = async (id: string) => {
    setItems((prev) => prev.filter((i) => i.id !== id));
    await fetch("/api/notifications", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => {});
  };

  const deleteRead = async () => {
    setItems((prev) => prev.filter((i) => !i.isRead));
    await fetch("/api/notifications", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deleteRead: true }),
    }).catch(() => {});
  };

  const deleteAll = async () => {
    setItems([]);
    setConfirmClearAll(false);
    await fetch("/api/notifications", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ deleteAll: true }),
    }).catch(() => {});
    window.dispatchEvent(new CustomEvent("omnichat:unread-count", { detail: 0 }));
  };

  const sendInlineReply = async (n: NotificationRow) => {
    const text = replyText.trim();
    if (text.length < 2) return;
    setReplySending(true);
    setReplyFeedback(null);
    try {
      const targetWorkspaceId = isSuperAdmin ? parseReplyWorkspaceId(n.linkUrl) : null;
      const res = await fetch("/api/messages", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...(targetWorkspaceId ? { targetWorkspaceId } : {}),
          subject: n.title.slice(0, 80),
          body: text,
          replyToNotificationId: n.id,
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        setReplyFeedback(d.error || (isBn ? "রিপ্লাই পাঠানো যায়নি।" : "Reply failed."));
      } else {
        setReplyFeedback(
          isBn ? "✅ রিপ্লাই সফলভাবে পাঠানো হয়েছে ও পুশ গেছে!" : "✅ Reply sent with push alert!"
        );
        setReplyText("");
        void markRead(n.id, true);
        window.setTimeout(() => {
          setReplyingId(null);
          setReplyFeedback(null);
        }, 1200);
      }
    } finally {
      setReplySending(false);
    }
  };

  const unreadCount = useMemo(() => items.filter((i) => !i.isRead).length, [items]);

  const filteredItems = useMemo(() => {
    return items.filter((n) => {
      if (filter === "unread") return !n.isRead;
      if (filter !== "all") return resolveNotificationCategory(n.type) === filter;
      return true;
    });
  }, [items, filter]);

  // Pointer drag handlers with strict 10px tap threshold so mobile taps ALWAYS fire cleanly
  const handleBubblePointerDown = (e: React.PointerEvent<HTMLButtonElement>) => {
    dragStartRef.current = { y: e.clientY, startOffset: offsetY, moved: false };
  };

  const handleBubblePointerMove = (e: React.PointerEvent<HTMLButtonElement>) => {
    const start = dragStartRef.current;
    if (!start) return;
    const dy = e.clientY - start.y;
    if (Math.abs(dy) > 10) {
      start.moved = true;
      const clamped = Math.max(-320, Math.min(20, start.startOffset - dy));
      setOffsetY(clamped);
    }
  };

  const handleBubbleClick = () => {
    if (dragStartRef.current?.moved) {
      dragStartRef.current = null;
      return;
    }
    dragStartRef.current = null;
    setOpen((prev) => {
      const next = !prev;
      if (next) {
        void loadNotifications();
        void syncPushStatus();
      }
      return next;
    });
  };

  if (!mounted) return null;

  const sideIsLeft = prefs.bubbleSide === "left";
  const baseBottom = isDesktop ? 20 : 80;
  const sideOffset = isDesktop
    ? sideIsLeft
      ? isAdminShell
        ? 20
        : 268
      : 84
    : 12;

  const containerStyle: React.CSSProperties = {
    position: "fixed",
    zIndex: 48,
    bottom: Math.max(isDesktop ? 16 : 74, baseBottom + offsetY),
    ...(sideIsLeft ? { left: sideOffset } : { right: sideOffset }),
  };

  if (prefs.bubbleHidden && !open) {
    return createPortal(
      <button
        type="button"
        onClick={() => {
          updatePrefs({ ...prefs, bubbleHidden: false });
          setOpen(true);
        }}
        aria-label={isBn ? "নোটিফিকেশন বাবল দেখান" : "Show notification bubble"}
        style={containerStyle}
        className="h-9 px-2.5 rounded-full bg-blue-600/80 hover:bg-blue-600 text-white text-[11px] font-bold shadow-lg backdrop-blur-xs cursor-pointer flex items-center gap-1"
      >
        <span>🔔</span>
        {unreadCount > 0 && <span>{unreadCount}</span>}
      </button>,
      document.body
    );
  }

  return createPortal(
    <>
      {/* Live Toast Popup (respects popupEnabled & mute settings) */}
      {toastNotif && !open && (
        <div
          style={{
            position: "fixed",
            zIndex: 55,
            top: isDesktop ? 20 : 12,
            right: 12,
            left: isDesktop ? "auto" : 12,
          }}
          className="md:w-80 rounded-2xl border border-blue-200 dark:border-blue-800 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md shadow-2xl p-3 flex items-start gap-2.5 cursor-pointer"
          onClick={() => {
            setToastNotif(null);
            setOpen(true);
          }}
        >
          <span className="text-xl shrink-0">{getNotificationIcon(toastNotif.type)}</span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{toastNotif.title}</p>
            {toastNotif.body && (
              <p className="text-[11px] text-slate-600 dark:text-neutral-300 line-clamp-2 mt-0.5">
                {toastNotif.body}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setToastNotif(null);
            }}
            aria-label="Close"
            className="text-slate-400 hover:text-slate-700 dark:hover:text-white text-xs px-1 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* Dim backdrop on mobile when panel is open */}
      {open && (
        <div
          className="fixed inset-0 z-[47] bg-black/35 md:bg-transparent backdrop-blur-[1px] md:backdrop-blur-none"
          onClick={() => setOpen(false)}
        />
      )}

      <div
        style={containerStyle}
        className={`flex flex-col ${sideIsLeft ? "items-start" : "items-end"} gap-2`}
      >
        {/* Notification Center Panel */}
        {open && (
          <div
            className="w-[360px] max-w-[calc(100vw-24px)] h-[520px] max-h-[calc(100dvh-160px)] rounded-2xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 shadow-2xl overflow-hidden flex flex-col"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="px-4 py-3 border-b border-slate-200 dark:border-neutral-800 flex items-center justify-between gap-2 bg-slate-50/80 dark:bg-neutral-950/60 shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-base">🔔</span>
                <div className="min-w-0">
                  <h3 className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                    {isBn ? "নোটিফিকেশন সেন্টার" : "Notifications"}
                  </h3>
                  <p className="text-[10px] text-slate-500 dark:text-neutral-400">
                    {unreadCount > 0
                      ? isBn
                        ? `${unreadCount}টি অপঠিত`
                        : `${unreadCount} unread`
                      : isBn
                      ? "সব পঠিত"
                      : "All caught up"}
                    {isSubscribed && permState === "granted"
                      ? isBn
                        ? " · পুশ চালু"
                        : " · Push ON"
                      : ""}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => void loadNotifications()}
                  title={isBn ? "রিফ্রেশ" : "Refresh"}
                  className="w-7 h-7 rounded-lg hover:bg-slate-200 dark:hover:bg-neutral-800 text-slate-600 dark:text-neutral-300 text-xs cursor-pointer"
                >
                  ↻
                </button>
                <button
                  type="button"
                  onClick={() => updatePrefs({ ...prefs, bubbleHidden: true })}
                  title={isBn ? "বাবল লুকান" : "Hide bubble"}
                  className="w-7 h-7 rounded-lg hover:bg-slate-200 dark:hover:bg-neutral-800 text-slate-500 text-xs cursor-pointer"
                >
                  −
                </button>
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  title={isBn ? "বন্ধ করুন" : "Close"}
                  className="w-7 h-7 rounded-lg hover:bg-slate-200 dark:hover:bg-neutral-800 text-slate-600 dark:text-neutral-300 text-xs font-bold cursor-pointer"
                >
                  ✕
                </button>
              </div>
            </div>

            {/* Tabs */}
            <div className="grid grid-cols-2 border-b border-slate-200 dark:border-neutral-800 text-[11px] font-bold shrink-0">
              <button
                type="button"
                onClick={() => setActiveTab("inbox")}
                className={`py-2 cursor-pointer transition border-b-2 ${
                  activeTab === "inbox"
                    ? "border-blue-600 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-slate-500 dark:text-neutral-400"
                }`}
              >
                {isBn ? `তালিকা (${items.length})` : `Alerts (${items.length})`}
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveTab("setup");
                  void syncPushStatus();
                }}
                className={`py-2 cursor-pointer transition border-b-2 ${
                  activeTab === "setup"
                    ? "border-blue-600 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-slate-500 dark:text-neutral-400"
                }`}
              >
                {isBn ? "⚙️ অ্যাপ ও সেটিংস" : "⚙️ App & Settings"}
                {(!isSubscribed || permState !== "granted") && (
                  <span className="ml-1 inline-block w-1.5 h-1.5 rounded-full bg-amber-500 align-middle" />
                )}
              </button>
            </div>

            {activeTab === "setup" ? (
              <NotificationSetupTab
                isBn={isBn}
                prefs={prefs}
                onUpdatePrefs={updatePrefs}
                pushConfigured={pushConfigured}
                pushSubscriptionCount={pushSubscriptionCount}
                permState={permState}
                isSubscribed={isSubscribed}
                pushBusy={pushBusy}
                testBusy={testBusy}
                statusMsg={statusMsg}
                onEnablePush={handleEnablePush}
                onDisablePush={handleDisablePush}
                onSendTestPush={handleSendTestPush}
              />
            ) : (
              <>
                {/* One-click Push Setup Banner when not enabled */}
                {permState !== "unsupported" && (!isSubscribed || permState !== "granted") && (
                  <button
                    type="button"
                    onClick={() => setActiveTab("setup")}
                    className="mx-3 mt-2.5 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800/70 text-left flex items-center justify-between gap-2 text-[11px] cursor-pointer shrink-0"
                  >
                    <span className="text-emerald-800 dark:text-emerald-200 font-semibold">
                      {isBn
                        ? "📲 ফোন ও PC-তে পুশ নোটিফিকেশন চালু করুন"
                        : "📲 Turn on background push alerts"}
                    </span>
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-600 text-white font-bold text-[10px] shrink-0">
                      {isBn ? "চালু" : "Enable"}
                    </span>
                  </button>
                )}

                {/* Filter Chips */}
                <div className="px-3 pt-2.5 pb-1.5 flex gap-1.5 overflow-x-auto no-scrollbar shrink-0">
                  {([
                    { id: "all", label: isBn ? "সব" : "All" },
                    { id: "unread", label: isBn ? `অপঠিত (${unreadCount})` : `Unread (${unreadCount})` },
                    ...CATEGORY_META.map((c) => ({
                      id: c.id,
                      label: `${c.icon} ${isBn ? c.labelBn : c.labelEn}`,
                    })),
                  ] as Array<{ id: FilterId; label: string }>).map((chip) => (
                    <button
                      key={chip.id}
                      type="button"
                      onClick={() => setFilter(chip.id)}
                      className={`px-2.5 py-1 rounded-full text-[10px] font-bold whitespace-nowrap border cursor-pointer transition shrink-0 ${
                        filter === chip.id
                          ? "bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-900 dark:border-white"
                          : "bg-slate-50 dark:bg-neutral-800/70 text-slate-600 dark:text-neutral-300 border-slate-200 dark:border-neutral-700"
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                {/* Bulk Actions */}
                {items.length > 0 && (
                  <div className="px-3 py-1.5 border-b border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-2 text-[10px] shrink-0">
                    <div className="flex items-center gap-2">
                      {unreadCount > 0 && (
                        <button
                          type="button"
                          onClick={() => void markAllRead()}
                          className="text-blue-600 dark:text-blue-400 font-bold hover:underline cursor-pointer"
                        >
                          {isBn ? "সব পঠিত" : "Mark all read"}
                        </button>
                      )}
                      {items.some((i) => i.isRead) && (
                        <button
                          type="button"
                          onClick={() => void deleteRead()}
                          className="text-slate-500 hover:text-rose-600 font-semibold cursor-pointer"
                        >
                          {isBn ? "পঠিত মুছুন" : "Clear read"}
                        </button>
                      )}
                    </div>
                    {!confirmClearAll ? (
                      <button
                        type="button"
                        onClick={() => setConfirmClearAll(true)}
                        className="text-rose-600 dark:text-rose-400 font-semibold hover:underline cursor-pointer"
                      >
                        {isBn ? "🗑️ সব মুছুন" : "🗑️ Clear all"}
                      </button>
                    ) : (
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => void deleteAll()}
                          className="px-2 py-0.5 rounded bg-rose-600 text-white font-bold cursor-pointer"
                        >
                          {isBn ? "নিশ্চিত" : "Confirm"}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmClearAll(false)}
                          className="text-slate-500 cursor-pointer"
                        >
                          {isBn ? "না" : "Cancel"}
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {/* List */}
                <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-neutral-800 text-xs">
                  {loading && items.length === 0 ? (
                    <p className="p-6 text-center text-slate-400 text-[11px]">
                      {isBn ? "লোড হচ্ছে…" : "Loading…"}
                    </p>
                  ) : filteredItems.length === 0 ? (
                    <p className="p-8 text-center text-slate-400 text-[11px]">
                      {isBn ? "কোনো নোটিফিকেশন নেই।" : "No notifications found."}
                    </p>
                  ) : (
                    filteredItems.map((n) => {
                      const targetUrl = safeInternalUrl(n.linkUrl, isAdminShell ? "/admin" : "/dashboard");
                      const canReply =
                        isReplyableNotification(n.type, isSuperAdmin) &&
                        (!isSuperAdmin || Boolean(parseReplyWorkspaceId(n.linkUrl)));

                      return (
                        <div
                          key={n.id}
                          className={`p-3 space-y-1.5 transition ${
                            n.isRead
                              ? "opacity-80 hover:opacity-100"
                              : "bg-blue-50/70 dark:bg-blue-950/25"
                          }`}
                        >
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-start gap-2 min-w-0">
                              <span className="text-base shrink-0 leading-none mt-0.5">
                                {getNotificationIcon(n.type)}
                              </span>
                              <p className="font-bold text-slate-900 dark:text-white leading-snug break-words">
                                {n.title}
                              </p>
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => void markRead(n.id, !n.isRead)}
                                title={n.isRead ? (isBn ? "অপঠিত করুন" : "Mark unread") : isBn ? "পঠিত করুন" : "Mark read"}
                                className="px-1.5 py-0.5 rounded hover:bg-slate-200 dark:hover:bg-neutral-800 text-[10px] text-blue-600 dark:text-blue-400 cursor-pointer"
                              >
                                {n.isRead ? "↺" : "✓"}
                              </button>
                              <button
                                type="button"
                                onClick={() => void deleteOne(n.id)}
                                title={isBn ? "মুছে ফেলুন" : "Delete"}
                                className="px-1.5 py-0.5 rounded hover:bg-rose-100 dark:hover:bg-rose-950/60 text-[10px] text-rose-500 cursor-pointer"
                              >
                                🗑️
                              </button>
                            </div>
                          </div>

                          {n.body && (
                            <p className="text-[11px] text-slate-600 dark:text-neutral-300 whitespace-pre-wrap pl-6 leading-relaxed">
                              {n.body}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center justify-between gap-2 pl-6 pt-0.5 text-[10px]">
                            <span className="text-slate-400">
                              {new Date(n.createdAt).toLocaleString(isBn ? "bn-BD" : "en-US", {
                                dateStyle: "short",
                                timeStyle: "short",
                              })}
                            </span>
                            <div className="flex items-center gap-2.5">
                              {canReply && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setReplyingId(replyingId === n.id ? null : n.id);
                                    setReplyText("");
                                    setReplyFeedback(null);
                                  }}
                                  className="text-emerald-600 dark:text-emerald-400 font-bold hover:underline cursor-pointer"
                                >
                                  💬 {isBn ? "রিপ্লাই" : "Reply"}
                                </button>
                              )}
                              <Link
                                href={targetUrl}
                                onClick={() => {
                                  if (!n.isRead) void markRead(n.id, true);
                                  setOpen(false);
                                }}
                                className="text-blue-600 dark:text-blue-400 font-bold hover:underline"
                              >
                                {isBn ? "দেখুন →" : "Open →"}
                              </Link>
                            </div>
                          </div>

                          {replyingId === n.id && (
                            <div className="pl-6 pt-1.5 space-y-1.5">
                              <textarea
                                rows={2}
                                value={replyText}
                                onChange={(e) => setReplyText(e.target.value)}
                                placeholder={
                                  isBn ? "সরাসরি রিপ্লাই লিখুন…" : "Type your reply…"
                                }
                                className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-[11px] text-slate-900 dark:text-white"
                              />
                              <div className="flex items-center justify-between gap-2">
                                {replyFeedback ? (
                                  <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-semibold">
                                    {replyFeedback}
                                  </span>
                                ) : (
                                  <span />
                                )}
                                <button
                                  type="button"
                                  disabled={replySending || replyText.trim().length < 2}
                                  onClick={() => void sendInlineReply(n)}
                                  className="px-3 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10px] font-bold cursor-pointer disabled:opacity-50"
                                >
                                  {replySending ? "…" : isBn ? "পাঠান" : "Send"}
                                </button>
                              </div>
                            </div>
                          )}
                        </div>
                      );
                    })
                  )}
                </div>

                {/* Footer Shortcut to Messages Inbox */}
                <div className="px-3 py-2 border-t border-slate-100 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-950/60 flex items-center justify-between text-[10px] shrink-0">
                  <Link
                    href={isAdminShell ? "/admin?tab=notices" : "/messages"}
                    onClick={() => setOpen(false)}
                    className="font-bold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    💬 {isAdminShell
                      ? isBn
                        ? "বার্তা ও নোটিস প্যানেল ↗"
                        : "Notices & Replies ↗"
                      : isBn
                      ? "সব বার্তা ইনবক্স (/messages) ↗"
                      : "Messages Inbox ↗"}
                  </Link>
                  <span className="text-slate-400">
                    {isSubscribed ? (isBn ? "🟢 পুশ সক্রিয়" : "🟢 Push active") : isBn ? "⚪ শুধু ইন-অ্যাপ" : "⚪ In-app only"}
                  </span>
                </div>
              </>
            )}
          </div>
        )}

        {/* Messenger-style Circular Floating Bubble (mobile-tap safe!) */}
        <button
          type="button"
          onPointerDown={handleBubblePointerDown}
          onPointerMove={handleBubblePointerMove}
          onClick={handleBubbleClick}
          aria-label={isBn ? "নোটিফিকেশন খুলুন" : "Open notifications"}
          style={{ touchAction: "manipulation" }}
          className={`relative w-12 h-12 rounded-full shadow-2xl flex items-center justify-center text-xl cursor-pointer transition select-none border-2 ${
            open
              ? "bg-blue-700 text-white border-blue-400 scale-95"
              : unreadCount > 0
              ? "bg-blue-600 hover:bg-blue-500 text-white border-white dark:border-neutral-900 ring-4 ring-blue-500/25"
              : "bg-slate-900 hover:bg-slate-800 dark:bg-white dark:hover:bg-neutral-200 text-white dark:text-slate-900 border-white/80 dark:border-neutral-800"
          }`}
        >
          <span>{open ? "✕" : "🔔"}</span>
          {unreadCount > 0 && !open && (
            <span className="absolute -top-1.5 -right-1.5 min-w-[20px] h-5 px-1 rounded-full bg-rose-600 text-white text-[10px] font-extrabold flex items-center justify-center border-2 border-white dark:border-neutral-900 animate-pulse">
              {unreadCount > 99 ? "99+" : unreadCount}
            </span>
          )}
        </button>
      </div>
    </>,
    document.body
  );
}
