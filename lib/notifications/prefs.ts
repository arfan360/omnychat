export type NotificationCategory =
  | "orders"
  | "payments"
  | "messages"
  | "tickets"
  | "bookings"
  | "leads"
  | "system";

export interface NotificationPrefs {
  soundEnabled: boolean;
  popupEnabled: boolean;
  vibrateEnabled: boolean;
  bubbleHidden: boolean;
  bubbleSide: "left" | "right";
  mutedCategories: NotificationCategory[];
}

export const DEFAULT_NOTIFICATION_PREFS: NotificationPrefs = {
  soundEnabled: true,
  popupEnabled: true,
  vibrateEnabled: true,
  bubbleHidden: false,
  bubbleSide: "left",
  mutedCategories: [],
};

export const NOTIFICATION_PREFS_STORAGE_KEY = "omnichat-notification-prefs-v1";
export const OPEN_NOTIFICATIONS_EVENT = "omnichat:open-notifications";

export const CATEGORY_META: Array<{
  id: NotificationCategory;
  icon: string;
  labelBn: string;
  labelEn: string;
}> = [
  { id: "orders", icon: "🛒", labelBn: "অর্ডার", labelEn: "Orders" },
  { id: "payments", icon: "💳", labelBn: "পেমেন্ট", labelEn: "Payments" },
  { id: "messages", icon: "💬", labelBn: "মেসেজ/বার্তা", labelEn: "Messages" },
  { id: "tickets", icon: "🎫", labelBn: "টিকিট/রিফান্ড", labelEn: "Tickets/Refunds" },
  { id: "bookings", icon: "📅", labelBn: "বুকিং", labelEn: "Bookings" },
  { id: "leads", icon: "🎯", labelBn: "লিড", labelEn: "Leads" },
  { id: "system", icon: "⚙️", labelBn: "সিস্টেম/অনুমোদন", labelEn: "System" },
];

export function resolveNotificationCategory(type: string): NotificationCategory {
  const t = (type || "").toLowerCase();
  if (t.includes("order") || t.includes("stock")) return "orders";
  if (t.includes("payment") || t.includes("billing") || t.includes("wallet") || t.includes("token")) {
    return "payments";
  }
  if (
    t.includes("message") ||
    t.includes("reply") ||
    t.includes("notice") ||
    t.includes("chat") ||
    t.includes("assign") ||
    t.includes("snooze")
  ) {
    return "messages";
  }
  if (t.includes("ticket") || t.includes("return") || t.includes("refund") || t.includes("complaint")) {
    return "tickets";
  }
  if (t.includes("booking")) return "bookings";
  if (t.includes("lead")) return "leads";
  return "system";
}

export function getNotificationIcon(type: string): string {
  const t = (type || "").toLowerCase();
  if (t === "payment_approved") return "✅";
  if (t === "payment_rejected") return "❌";
  if (t === "payment_submitted") return "💰";
  if (t === "workspace_approved") return "🎉";
  if (t === "workspace_suspended") return "🚫";
  if (t === "workspace_signup") return "🏪";
  if (t === "permission_request") return "🔐";
  if (t === "permission_approved") return "✅";
  if (t === "permission_rejected") return "⚠️";
  if (t === "feature_request") return "💡";
  if (t === "merchant_message") return "📩";
  if (t === "admin_reply") return "💬";
  if (t === "sent_message") return "📤";
  if (t === "admin_notice") return "📣";
  if (t === "new_order" || t === "high_risk_order") return "🛒";
  if (t === "return_request" || t === "refund_request") return "↩️";
  if (t === "ticket") return "🎫";
  if (t === "booking") return "📅";
  if (t === "lead") return "🎯";
  if (t === "customer_message") return "💬";
  if (t === "test_push") return "🔔";
  const cat = resolveNotificationCategory(t);
  return CATEGORY_META.find((c) => c.id === cat)?.icon || "🔔";
}

export function isReplyableNotification(type: string, isSuperAdmin: boolean): boolean {
  const t = (type || "").toLowerCase();
  if (isSuperAdmin) {
    return (
      t === "merchant_message" ||
      t === "feature_request" ||
      t === "payment_submitted" ||
      t === "permission_request" ||
      t === "workspace_signup"
    );
  }
  return t === "admin_reply" || t === "admin_notice" || t === "payment_rejected" || t === "permission_rejected";
}

export function loadNotificationPrefs(): NotificationPrefs {
  if (typeof window === "undefined") return DEFAULT_NOTIFICATION_PREFS;
  try {
    const raw = window.localStorage.getItem(NOTIFICATION_PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_NOTIFICATION_PREFS;
    const parsed = JSON.parse(raw) as Partial<NotificationPrefs>;
    return {
      soundEnabled: typeof parsed.soundEnabled === "boolean" ? parsed.soundEnabled : true,
      popupEnabled: typeof parsed.popupEnabled === "boolean" ? parsed.popupEnabled : true,
      vibrateEnabled: typeof parsed.vibrateEnabled === "boolean" ? parsed.vibrateEnabled : true,
      bubbleHidden: typeof parsed.bubbleHidden === "boolean" ? parsed.bubbleHidden : false,
      bubbleSide: parsed.bubbleSide === "right" ? "right" : "left",
      mutedCategories: Array.isArray(parsed.mutedCategories)
        ? (parsed.mutedCategories.filter((c) =>
            CATEGORY_META.some((m) => m.id === c)
          ) as NotificationCategory[])
        : [],
    };
  } catch {
    return DEFAULT_NOTIFICATION_PREFS;
  }
}

export function saveNotificationPrefs(prefs: NotificationPrefs): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(NOTIFICATION_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage quota errors
  }
}

/**
 * Plays a crisp Messenger-style double chime using Web Audio API (no external audio files needed).
 */
export function playNotificationChime(): void {
  if (typeof window === "undefined") return;
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    if (ctx.state === "suspended") {
      void ctx.resume().catch(() => {});
    }
    const now = ctx.currentTime;

    const note = (freq: number, start: number, dur: number, peak: number) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, start);
      gain.gain.setValueAtTime(0.0001, start);
      gain.gain.exponentialRampToValueAtTime(peak, start + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(start);
      osc.stop(start + dur);
    };

    note(880, now, 0.14, 0.16);
    note(1174.66, now + 0.11, 0.22, 0.18);
    window.setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 600);
  } catch {
    // ignore autoplay restriction
  }
}

export function safeInternalUrl(url?: string | null, fallback = "/dashboard"): string {
  if (!url || typeof url !== "string") return fallback;
  if (url.startsWith("/") && !url.startsWith("//")) return url;
  return fallback;
}

export function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const buffer = new ArrayBuffer(rawData.length);
  const outputArray = new Uint8Array(buffer);
  for (let i = 0; i < rawData.length; ++i) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function parseReplyWorkspaceId(linkUrl?: string | null): string | null {
  if (!linkUrl) return null;
  const match = linkUrl.match(/[?&]replyWorkspace=([0-9a-f-]{36})/i);
  return match ? match[1] : null;
}

export function detectDeviceLabel(): string {
  if (typeof navigator === "undefined") return "Browser";
  const ua = navigator.userAgent || "";
  if (/Android/i.test(ua)) return "Android Chrome";
  if (/iPhone|iPad|iPod/i.test(ua)) return "iOS Safari/Chrome";
  if (/Windows/i.test(ua)) return "Windows PC";
  if (/Macintosh/i.test(ua)) return "Mac";
  if (/Linux/i.test(ua)) return "Linux";
  return "Browser";
}
