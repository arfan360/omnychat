"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale } from "@/app/providers";

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export function DownloadClient() {
  const { locale, setLocale } = useLocale();
  const isBn = locale === "bn";

  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [pwaNotice, setPwaNotice] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const onPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setInstallPrompt(null);
      setPwaNotice(
        isBn
          ? "✅ অ্যাপটি সফলভাবে ইনস্টল হয়েছে! হোম স্ক্রিন/ডেস্কটপ থেকে সরাসরি খুলুন।"
          : "✅ App installed successfully! Open it right from your home screen or desktop."
      );
    };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, [isBn]);

  async function handleInstallPwa(target: "mobile" | "pc") {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setPwaNotice(
          isBn ? "ইনস্টল শুরু হয়েছে — কয়েক সেকেন্ডেই তৈরি হয়ে যাবে!" : "Installation started!"
        );
      }
      setInstallPrompt(null);
      return;
    }

    setPwaNotice(
      target === "mobile"
        ? isBn
          ? "মোবাইল Chrome-এর মেনু (⋮) → 'Install app' / 'Add to Home screen' চাপুন (অথবা iPhone Safari → Share → Add to Home Screen)।"
          : "In mobile Chrome, tap menu (⋮) → 'Install app' / 'Add to Home screen' (or Safari → Share → Add to Home Screen)."
        : isBn
          ? "PC Chrome/Edge অ্যাড্রেস বারের ডান পাশে ⊕ / Install আইকনে ক্লিক করলেই ডেস্কটপ অ্যাপ হয়ে যাবে!"
          : "Click the Install icon (⊕) on the right side of your Chrome/Edge address bar to install as a desktop app."
    );
  }

  async function handleCopyShareLink() {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/download`);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2500);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="min-h-screen w-full overflow-x-clip bg-slate-50 text-slate-900 dark:bg-neutral-950 dark:text-neutral-100">
      {/* Compact Header */}
      <header className="sticky top-0 z-40 border-b border-slate-200/80 dark:border-neutral-800/80 bg-white/85 dark:bg-neutral-950/85 backdrop-blur-xl">
        <div className="mx-auto max-w-5xl px-4 sm:px-6 h-16 flex items-center justify-between gap-3">
          <Link
            href="/"
            className="inline-flex items-center gap-2 text-sm font-semibold text-slate-700 dark:text-neutral-200 hover:text-emerald-600 dark:hover:text-emerald-400 transition"
          >
            <span aria-hidden="true">←</span>
            <span>{isBn ? "Omnichat হোম" : "Omnichat Home"}</span>
          </Link>

          <div className="flex items-center gap-2">
            <div className="flex rounded-lg border border-slate-200 dark:border-neutral-800 bg-slate-100 dark:bg-neutral-900 p-0.5 text-xs font-medium">
              <button
                type="button"
                onClick={() => setLocale("bn")}
                className={`px-2 py-1 rounded-md cursor-pointer transition ${
                  isBn ? "bg-white dark:bg-neutral-800 text-slate-900 dark:text-white shadow-xs" : "text-slate-500"
                }`}
              >
                বাং
              </button>
              <button
                type="button"
                onClick={() => setLocale("en")}
                className={`px-2 py-1 rounded-md cursor-pointer transition ${
                  !isBn ? "bg-white dark:bg-neutral-800 text-slate-900 dark:text-white shadow-xs" : "text-slate-500"
                }`}
              >
                EN
              </button>
            </div>
            <Link
              href="/assistant"
              className="rounded-xl bg-slate-900 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold px-3.5 py-2 whitespace-nowrap hover:opacity-90 transition"
            >
              {isBn ? "অ্যাপ খুলুন" : "Open App"}
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-5xl px-4 sm:px-6 py-12 sm:py-16 space-y-10">
        {/* Hero */}
        <div className="text-center max-w-2xl mx-auto space-y-4">
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            {isBn ? "১-ক্লিক ডাউনলোড • GitHub লাগবে না!" : "1-Click Download • No GitHub Needed!"}
          </div>
          <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight text-slate-900 dark:text-white leading-tight">
            {isBn ? "মোবাইল ও কম্পিউটারের জন্য Omnichat অ্যাপ" : "Download Omnichat for Mobile & PC"}
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-neutral-400 leading-relaxed">
            {isBn
              ? "সরাসরি আমাদের ব্রাউজার থেকেই মোবাইল অ্যাপ (APK বা PWA) এবং কম্পিউটার অ্যাপ ১ ক্লিকে নামিয়ে চালু করুন — কোনো টোকেন কপি-পেস্টের ঝামেলা নেই।"
              : "Install Omnichat directly from your browser on Android, iPhone, and Windows PC with zero manual token copy-paste."}
          </p>
        </div>

        {pwaNotice && (
          <div className="max-w-2xl mx-auto rounded-2xl border border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/35 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200 text-center">
            {pwaNotice}
          </div>
        )}

        {/* Two Main Download Cards */}
        <div className="grid md:grid-cols-2 gap-6">
          {/* Mobile Card */}
          <section className="rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 sm:p-8 shadow-sm flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-600 to-cyan-600 text-white flex items-center justify-center shadow-md">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="6" y="2.5" width="12" height="19" rx="2.5" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M11 18h2" />
                  </svg>
                </div>
                <span className="rounded-full bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 px-3 py-1 text-xs font-bold">
                  v2.2.0 Hybrid
                </span>
              </div>

              <div>
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  {isBn ? "মোবাইল অ্যাপ (Android ও iPhone)" : "Mobile App (Android & iPhone)"}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-neutral-400 leading-relaxed">
                  {isBn
                    ? "Android APK-তে ফুল ওয়েব অ্যাপ + ব্যাকগ্রাউন্ড সিম কল গেটওয়ে + পুশ নোটিফিকেশন + লাল STOP Kill Switch ও ১-ক্লিক লগইন অটো-কানেক্ট।"
                    : "Hybrid Android APK includes the full web UI, background SIM calling gateway, Wake-Lock, Kill Switch, and 1-click login auto-connect."}
                </p>
              </div>

              <ul className="space-y-2 text-xs text-slate-600 dark:text-neutral-300">
                <li>✓ {isBn ? "১. নিচের বাটনে ক্লিক করে APK নামান ও ইনস্টল করুন" : "1. Tap below to download & install the APK"}</li>
                <li>✓ {isBn ? "২. ইমেইল ও পাসওয়ার্ড দিয়ে লগইন করলেই অটো-কানেক্ট" : "2. Sign in with email & password to auto-connect"}</li>
                <li>✓ {isBn ? "৩. APK না চাইলে ব্রাউজার থেকেই PWA ইনস্টল করুন" : "3. Or install directly as a PWA from your browser"}</li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <button
                type="button"
                onClick={() => void handleInstallPwa("mobile")}
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white font-bold text-sm px-5 py-3.5 shadow-lg shadow-emerald-600/20 cursor-pointer transition"
              >
                <span aria-hidden="true">⚡</span>
                <span>{isBn ? "ব্রাউজার থেকে ইনস্টল করুন (PWA — ০ ব্লক)" : "Install from Browser (PWA — Zero Warnings)"}</span>
              </button>
              <a
                href="/api/downloads/android-apk?edition=lite"
                download="Omnichat-Lite-v2.2.0.apk"
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-50 dark:bg-emerald-950/35 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 text-emerald-900 dark:text-emerald-100 font-bold text-sm px-5 py-3 transition"
              >
                <span aria-hidden="true">⬇</span>
                <span>{isBn ? "Android Lite APK (SMS/Call-Log ছাড়া)" : "Download Android Lite APK (Recommended)"}</span>
              </a>
              <p className="text-[11px] leading-relaxed text-slate-600 dark:text-neutral-400 bg-slate-50 dark:bg-neutral-800/70 border border-slate-200 dark:border-neutral-700 rounded-xl px-3 py-2">
                {isBn
                  ? "Lite APK-তে READ_SMS / READ_CALL_LOG বাদ দেওয়া হয়েছে যাতে সাধারণ ফোনে নিরাপদে ইনস্টল হয়। শুধু আপনার ডেডিকেটেড SIM/SMS গেটওয়ে ফোনের জন্য নিচের Gateway APK ব্যবহার করুন।"
                  : "Lite APK removes READ_SMS / READ_CALL_LOG for everyday phones. Use Gateway APK below only on your dedicated SIM/SMS device."}
              </p>
              <a
                href="/api/downloads/android-apk?edition=gateway"
                download="Omnichat-Gateway-v2.2.0.apk"
                className="w-full inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 dark:border-neutral-800 text-slate-600 dark:text-neutral-400 hover:text-slate-900 dark:hover:text-white font-medium text-xs px-4 py-2 transition"
              >
                <span aria-hidden="true">⬇</span>
                <span>{isBn ? "SIM/SMS Gateway APK (শুধু গেটওয়ে ফোনের জন্য)" : "SIM/SMS Gateway APK (Dedicated Device Only)"}</span>
              </a>
              <div className="rounded-xl border border-amber-300/60 dark:border-amber-800/60 bg-amber-50/70 dark:bg-amber-950/25 px-3 py-2.5 text-[11px] text-amber-900 dark:text-amber-200 space-y-1 leading-relaxed">
                <p className="font-bold">
                  {isBn ? "⚠️ APK ইনস্টল না হলে এই ৩টি চেক করুন:" : "⚠️ APK won't install? Check these 3 steps:"}
                </p>
                <ol className="list-decimal pl-4 space-y-0.5">
                  <li>
                    {isBn
                      ? "ফোনে আগে থেকে পুরনো Omnichat অ্যাপ থাকলে প্রথমে Uninstall করে তারপর নতুন APK ইনস্টল করুন (পুরনো ও নতুন সিগনেচার ভিন্ন হলে Android ইনস্টল আটকায়)।"
                      : "Uninstall any older Omnichat APK first (different debug signing keys block in-place upgrades)."}
                  </li>
                  <li>
                    {isBn
                      ? "Play Protect ওয়ার্নিং দেখালে 'More details' → 'Install anyway' চাপুন।"
                      : "If Play Protect warns, tap 'More details' → 'Install anyway'."}
                  </li>
                  <li>
                    {isBn
                      ? "Chrome → Settings → Install unknown apps → Allow চালু রাখুন। সবচেয়ে ঝামেলাহীন উপায়: উপরের সবুজ PWA বাটন থেকে ইনস্টল করুন (০ ব্লক, সাউন্ড ও ভাইব্রেশন পুশসহ)।"
                      : "Allow 'Install unknown apps' for Chrome — or use the green PWA Install button above (zero blocks, full push alerts)."}
                  </li>
                </ol>
              </div>
            </div>
          </section>

          {/* Computer Card */}
          <section className="rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 sm:p-8 shadow-sm flex flex-col justify-between space-y-6">
            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="h-12 w-12 rounded-2xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white flex items-center justify-center shadow-md">
                  <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
                    <rect x="3" y="4" width="18" height="12" rx="2" />
                    <path strokeLinecap="round" strokeLinejoin="round" d="M8 20h8M12 16v4" />
                  </svg>
                </div>
                <span className="rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300 border border-blue-500/20 px-3 py-1 text-xs font-bold">
                  Windows • Lightweight
                </span>
              </div>

              <div>
                <h2 className="text-xl font-extrabold text-slate-900 dark:text-white">
                  {isBn ? "কম্পিউটার অ্যাপ (Windows PC)" : "Desktop App (Windows PC)"}
                </h2>
                <p className="mt-1.5 text-sm text-slate-600 dark:text-neutral-400 leading-relaxed">
                  {isBn
                    ? "i5-4670 / 8GB RAM উপযোগী হালকা PC Companion — কোনো GitHub বা কপি-পেস্ট ছাড়াই ১ ক্লিকে সেটআপ, ডেস্কটপ শর্টকাট, 720p JPEG স্ক্রিনশট ও Ctrl+Alt+X Kill Switch!"
                    : "Lightweight PC Companion (great for i5-4670 / 8GB RAM): 1-click setup, Desktop shortcut, 720p JPEG screen capture, and Ctrl+Alt+X Kill Switch."}
                </p>
              </div>

              <ul className="space-y-2 text-xs text-slate-600 dark:text-neutral-300">
                <li>✓ {isBn ? "১. নিচের বাটনে ক্লিক করে Setup ফাইল (.bat) নামান" : "1. Download the 1-click Setup file (.bat)"}</li>
                <li>✓ {isBn ? "২. ডাবল-ক্লিক করলেই ডেস্কটপ শর্টকাট তৈরি ও চালু হবে" : "2. Double-click to install & create Desktop shortcut"}</li>
                <li>✓ {isBn ? "৩. ব্রাউজারে 'অনুমোদন দিন' চাপলেই অটো কানেক্ট!" : "3. Click 'Allow' in your browser to auto-pair!"}</li>
              </ul>
            </div>

            <div className="space-y-2.5">
              <a
                href="/api/downloads/desktop-installer"
                download="Omnichat-PC-Setup.bat"
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-500 hover:to-indigo-500 text-white font-bold text-sm px-5 py-3.5 shadow-lg shadow-blue-600/20 transition"
              >
                <span aria-hidden="true">⬇</span>
                <span>{isBn ? "Windows অ্যাপ ডাউনলোড (.bat)" : "Download Windows App (.bat)"}</span>
              </a>
              <button
                type="button"
                onClick={() => void handleInstallPwa("pc")}
                className="w-full inline-flex items-center justify-center gap-2 rounded-2xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 dark:hover:bg-neutral-700 text-slate-800 dark:text-neutral-100 font-semibold text-sm px-5 py-3 cursor-pointer transition"
              >
                <span aria-hidden="true">⚡</span>
                <span>{isBn ? "ব্রাউজার থেকে Desktop অ্যাপ ইনস্টল" : "Install Desktop Web App (PWA)"}</span>
              </button>
            </div>
          </section>
        </div>

        {/* Shareable Link Box */}
        <section className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="text-center sm:text-left">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {isBn ? "অন্য কারো সাথে অ্যাপ শেয়ার করতে চান?" : "Want to share this app with others?"}
            </p>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              {isBn
                ? "এই লিংকটি পাঠালেই সে নিজের অ্যাকাউন্ট দিয়ে সরাসরি মোবাইল বা পিসিতে অ্যাপ নামিয়ে ব্যবহার করতে পারবে।"
                : "Anyone can open this page, install the app, and sign in with their own isolated account."}
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleCopyShareLink()}
            className="rounded-xl bg-slate-900 dark:bg-white text-white dark:text-neutral-950 text-xs font-semibold px-4 py-2.5 whitespace-nowrap cursor-pointer hover:opacity-90 transition shrink-0"
          >
            {copied
              ? isBn
                ? "কপি হয়েছে ✓"
                : "Copied ✓"
              : isBn
                ? "ডাউনলোড লিংক কপি করুন"
                : "Copy Download Link"}
          </button>
        </section>
      </main>
    </div>
  );
}
