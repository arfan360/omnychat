"use client";

import { useEffect, useState } from "react";
import {
  CATEGORY_META,
  playNotificationChime,
  type NotificationCategory,
  type NotificationPrefs,
} from "@/lib/notifications/prefs";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface NotificationSetupTabProps {
  isBn: boolean;
  prefs: NotificationPrefs;
  onUpdatePrefs: (next: NotificationPrefs) => void;
  pushConfigured: boolean;
  pushSubscriptionCount: number;
  permState: NotificationPermission | "unsupported";
  isSubscribed: boolean;
  pushBusy: boolean;
  testBusy: boolean;
  statusMsg: { ok: boolean; text: string } | null;
  onEnablePush: () => Promise<void>;
  onDisablePush: () => Promise<void>;
  onSendTestPush: () => Promise<void>;
}

export function NotificationSetupTab({
  isBn,
  prefs,
  onUpdatePrefs,
  pushConfigured,
  pushSubscriptionCount,
  permState,
  isSubscribed,
  pushBusy,
  testBusy,
  statusMsg,
  onEnablePush,
  onDisablePush,
  onSendTestPush,
}: NotificationSetupTabProps) {
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState(false);
  const [installNote, setInstallNote] = useState<string | null>(null);

  useEffect(() => {
    const checkStandalone = () => {
      const standalone =
        window.matchMedia?.("(display-mode: standalone)").matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true;
      setIsInstalled(Boolean(standalone));
    };
    const timer = window.setTimeout(checkStandalone, 0);

    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      setInstallNote(
        isBn ? "✅ অ্যাপটি হোম স্ক্রিনে সফলভাবে ইনস্টল হয়েছে!" : "✅ App installed successfully!"
      );
    };

    window.addEventListener("beforeinstallprompt", onBeforeInstall);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onBeforeInstall);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [isBn]);

  const handleInstallClick = async () => {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setIsInstalled(true);
        setInstallPrompt(null);
      }
    } else {
      setInstallNote(
        isBn
          ? "Chrome মেনু (⋮) → 'Install app' / 'Add to Home screen' চাপুন (iPhone-এ Safari Share → Add to Home Screen)।"
          : "Tap Chrome menu (⋮) → 'Install app' / 'Add to Home screen' (iOS: Share → Add to Home Screen)."
      );
    }
  };

  const toggleMutedCategory = (cat: NotificationCategory) => {
    const exists = prefs.mutedCategories.includes(cat);
    const nextMuted = exists
      ? prefs.mutedCategories.filter((c) => c !== cat)
      : [...prefs.mutedCategories, cat];
    onUpdatePrefs({ ...prefs, mutedCategories: nextMuted });
  };

  return (
    <div className="p-3.5 space-y-3 text-xs overflow-y-auto flex-1">
      {statusMsg && (
        <div
          className={`px-3 py-2 rounded-xl border text-[11px] font-medium ${
            statusMsg.ok
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
              : "bg-rose-50 dark:bg-rose-950/40 border-rose-200 dark:border-rose-800 text-rose-700 dark:text-rose-300"
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* 1. Push Notification Permission & Test */}
      <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-950/60 p-3 space-y-2.5">
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-bold text-slate-900 dark:text-white">
              🔔 {isBn ? "পুশ নোটিফিকেশন (অ্যাপ বন্ধ থাকলেও)" : "Push Notifications"}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">
              {permState === "unsupported"
                ? isBn
                  ? "এই ব্রাউজারে Web Push সমর্থিত নয়।"
                  : "Web Push is not supported in this browser."
                : permState === "denied"
                ? isBn
                  ? "নোটিফিকেশন ব্লক করা আছে — ব্রাউজার সেটিংস থেকে Allow করুন।"
                  : "Blocked — allow notifications in browser settings."
                : isSubscribed
                ? isBn
                  ? `চালু ও সক্রিয় (${pushSubscriptionCount}টি ডিভাইস যুক্ত)`
                  : `Active (${pushSubscriptionCount} device(s) subscribed)`
                : isBn
                ? "অ্যাপ বন্ধ ও স্ক্রিন অফ থাকলেও অ্যালার্ট পেতে চালু করুন।"
                : "Enable alerts even when the app is closed."}
            </p>
          </div>
          <span
            className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
              isSubscribed && permState === "granted"
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                : permState === "denied"
                ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                : "bg-amber-500/15 text-amber-700 dark:text-amber-300"
            }`}
          >
            {isSubscribed && permState === "granted"
              ? isBn
                ? "চালু"
                : "ON"
              : permState === "denied"
              ? isBn
                ? "ব্লক"
                : "Blocked"
              : isBn
              ? "বন্ধ"
              : "OFF"}
          </span>
        </div>

        {!pushConfigured && (
          <p className="text-[10px] text-amber-700 dark:text-amber-300 bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-800/60 rounded-lg px-2.5 py-1.5">
            {isBn
              ? "সার্ভারে VAPID_PUBLIC_KEY / VAPID_PRIVATE_KEY সেট নেই — ইন-অ্যাপ নোটিফিকেশন কাজ করবে।"
              : "VAPID keys are not configured on the server yet."}
          </p>
        )}

        <div className="flex flex-wrap gap-2">
          {!isSubscribed || permState !== "granted" ? (
            <button
              type="button"
              disabled={pushBusy || permState === "unsupported"}
              onClick={() => void onEnablePush()}
              className="flex-1 min-w-[130px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50 transition"
            >
              {pushBusy
                ? isBn
                  ? "চালু হচ্ছে…"
                  : "Enabling…"
                : isBn
                ? "✓ নোটিফিকেশন Allow করুন"
                : "✓ Allow Notifications"}
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={testBusy || !pushConfigured}
                onClick={() => void onSendTestPush()}
                className="flex-1 px-3 py-2 rounded-xl bg-blue-600 hover:bg-blue-500 text-white font-bold text-[11px] cursor-pointer disabled:opacity-50 transition"
              >
                {testBusy
                  ? isBn
                    ? "পাঠানো হচ্ছে…"
                    : "Sending…"
                  : isBn
                  ? "🔔 টেস্ট পুশ পাঠান"
                  : "🔔 Send Test Push"}
              </button>
              <button
                type="button"
                disabled={pushBusy}
                onClick={() => void onDisablePush()}
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-700 dark:text-neutral-200 font-semibold text-[11px] cursor-pointer disabled:opacity-50"
              >
                {isBn ? "বন্ধ করুন" : "Turn off"}
              </button>
            </>
          )}
        </div>
      </div>

      {/* 2. PWA App Install */}
      <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-950/60 p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="font-bold text-slate-900 dark:text-white">
              📲 {isBn ? "ফোন ও কম্পিউটারে অ্যাপ ইনস্টল" : "Install App (PWA)"}
            </p>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400">
              {isInstalled
                ? isBn
                  ? "✅ অ্যাপটি ইনস্টল করা আছে!"
                  : "✅ Installed on this device."
                : isBn
                ? "হোম স্ক্রিন থেকে সরাসরি অ্যাপ হিসেবে চালান।"
                : "Install to home screen for instant alerts."}
            </p>
          </div>
          {!isInstalled && (
            <button
              type="button"
              onClick={() => void handleInstallClick()}
              className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 font-bold text-[11px] cursor-pointer shrink-0"
            >
              {isBn ? "ইনস্টল" : "Install"}
            </button>
          )}
        </div>
        {installNote && (
          <p className="text-[10px] text-slate-600 dark:text-neutral-300 bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-lg px-2.5 py-1.5">
            {installNote}
          </p>
        )}
      </div>

      {/* 3. Android Battery Unrestricted Honest Guide */}
      <div className="rounded-xl border border-amber-200/80 dark:border-amber-900/50 bg-amber-50/60 dark:bg-amber-950/20 p-3 space-y-1">
        <p className="font-bold text-amber-900 dark:text-amber-200 text-[11px]">
          🔋 {isBn ? "Android ব্যাটারি সেটিংস (Unrestricted)" : "Android Battery (Unrestricted)"}
        </p>
        <p className="text-[10px] text-amber-800 dark:text-amber-300/90 leading-relaxed">
          {isBn
            ? "Android-এর নিরাপত্তার কারণে ওয়েব/Chrome অ্যাপ থেকে ব্যাটারি সেটিংস সরাসরি খোলা বা বদলানো যায় না। ফোনে নোটিফিকেশন দেরি হলে একবার ম্যানুয়ালি করুন: Settings → Apps → Omnichat (বা Chrome) → Battery → Unrestricted।"
            : "Due to Android limits, web apps cannot open or change battery settings automatically. If alerts arrive late, manually set: Settings → Apps → Omnichat (or Chrome) → Battery → Unrestricted."}
        </p>
      </div>

      {/* 4. Sound, Popup, Vibration & Bubble Controls */}
      <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/70 p-3 space-y-2.5">
        <p className="font-bold text-slate-900 dark:text-white">
          🎛️ {isBn ? "কাস্টমাইজেশন সেটিংস" : "Customization"}
        </p>

        <div className="grid grid-cols-1 gap-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-700 dark:text-neutral-200">
              🔊 {isBn ? "নোটিফিকেশন সাউন্ড" : "Notification Sound"}
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => playNotificationChime()}
                className="px-2 py-0.5 rounded-lg border border-slate-200 dark:border-neutral-700 text-[10px] text-slate-600 dark:text-neutral-300 cursor-pointer"
              >
                {isBn ? "টেস্ট" : "Test"}
              </button>
              <TogglePill
                checked={prefs.soundEnabled}
                onToggle={() => onUpdatePrefs({ ...prefs, soundEnabled: !prefs.soundEnabled })}
              />
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-700 dark:text-neutral-200">
              💬 {isBn ? "স্ক্রিন পপ-আপ (Toast)" : "Popup Toast"}
            </span>
            <TogglePill
              checked={prefs.popupEnabled}
              onToggle={() => onUpdatePrefs({ ...prefs, popupEnabled: !prefs.popupEnabled })}
            />
          </div>

          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] text-slate-700 dark:text-neutral-200">
              📳 {isBn ? "ভাইব্রেশন" : "Vibration"}
            </span>
            <TogglePill
              checked={prefs.vibrateEnabled}
              onToggle={() => onUpdatePrefs({ ...prefs, vibrateEnabled: !prefs.vibrateEnabled })}
            />
          </div>

          <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-neutral-800">
            <span className="text-[11px] text-slate-700 dark:text-neutral-200">
              🫧 {isBn ? "বাবলের অবস্থান" : "Bubble Side"}
            </span>
            <div className="flex gap-1">
              {(["left", "right"] as const).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => onUpdatePrefs({ ...prefs, bubbleSide: s })}
                  className={`px-2.5 py-0.5 rounded-lg text-[10px] font-bold cursor-pointer ${
                    prefs.bubbleSide === s
                      ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900"
                      : "bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300"
                  }`}
                >
                  {s === "left" ? (isBn ? "বাম" : "Left") : isBn ? "ডান" : "Right"}
                </button>
              ))}
            </div>
          </div>
        </div>
      </div>

      {/* 5. Category Mute / Unmute */}
      <div className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900/70 p-3 space-y-2">
        <p className="font-bold text-slate-900 dark:text-white">
          🔇 {isBn ? "টাইপ অনুযায়ী মিউট / আনমিউট" : "Mute by Category"}
        </p>
        <p className="text-[10px] text-slate-500 dark:text-neutral-400">
          {isBn
            ? "যেগুলোতে ট্যাপ করে বন্ধ করবেন, সেগুলোর সাউন্ড/পপ-আপ আসবে না।"
            : "Muted categories won't trigger sound or popup alerts."}
        </p>
        <div className="flex flex-wrap gap-1.5">
          {CATEGORY_META.map((cat) => {
            const muted = prefs.mutedCategories.includes(cat.id);
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => toggleMutedCategory(cat.id)}
                className={`px-2.5 py-1 rounded-full text-[10px] font-semibold border cursor-pointer transition ${
                  muted
                    ? "bg-slate-100 dark:bg-neutral-800 border-slate-300 dark:border-neutral-700 text-slate-400 line-through"
                    : "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                }`}
              >
                {muted ? "🔇" : cat.icon} {isBn ? cat.labelBn : cat.labelEn}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function TogglePill({ checked, onToggle }: { checked: boolean; onToggle: () => void }) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={checked}
      className={`w-10 h-5 rounded-full transition relative cursor-pointer ${
        checked ? "bg-emerald-600" : "bg-slate-300 dark:bg-neutral-700"
      }`}
    >
      <span
        className={`block w-4 h-4 rounded-full bg-white shadow transition-transform absolute top-0.5 ${
          checked ? "translate-x-5" : "translate-x-0.5"
        }`}
      />
    </button>
  );
}
