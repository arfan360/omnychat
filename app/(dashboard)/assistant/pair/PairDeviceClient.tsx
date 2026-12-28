"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useLocale } from "@/app/providers";

interface PairingPreview {
  id: string;
  pairCode: string;
  deviceType: string;
  deviceName: string;
  osPlatform: string | null;
  status: string;
  expiresAt: string;
}

export function PairDeviceClient({
  initialCode,
  workspaceName,
}: {
  initialCode: string;
  workspaceName: string;
}) {
  const { locale } = useLocale();
  const isBn = locale === "bn";

  const [code, setCode] = useState(initialCode);
  const [preview, setPreview] = useState<PairingPreview | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<"approved" | "denied" | null>(null);

  useEffect(() => {
    const digits = initialCode.replace(/\D/g, "");
    if (digits.length !== 6) return;
    let cancelled = false;
    fetch(`/api/pairing/approve?code=${encodeURIComponent(digits)}`)
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (res.ok && data.session) {
          setPreview(data.session as PairingPreview);
          setError(null);
        } else {
          setPreview(null);
          setError(
            data.error === "CODE_EXPIRED"
              ? isBn
                ? "এই কোডটির মেয়াদ (৫ মিনিট) শেষ হয়ে গেছে। পিসি/অ্যাপ থেকে নতুন কোড নিন।"
                : "This code expired (5 min limit). Request a new code from your device."
              : isBn
                ? "কোডটি পাওয়া যায়নি বা ইতিমধ্যে ব্যবহার হয়ে গেছে।"
                : "Code not found or already used."
          );
        }
      })
      .catch(() => {
        if (!cancelled) setError(isBn ? "সার্ভারে সংযোগ করা যায়নি।" : "Could not reach server.");
      });
    return () => {
      cancelled = true;
    };
  }, [initialCode, isBn]);

  async function handleLookup() {
    const digits = code.replace(/\D/g, "");
    if (digits.length !== 6) {
      setError(isBn ? "সঠিক ৬-সংখ্যার কোড দিন (যেমন 482-915)।" : "Enter a valid 6-digit code (e.g. 482-915).");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/pairing/approve?code=${encodeURIComponent(digits)}`);
      const data = await res.json().catch(() => ({}));
      if (res.ok && data.session) {
        setPreview(data.session as PairingPreview);
      } else {
        setPreview(null);
        setError(
          data.error === "CODE_EXPIRED"
            ? isBn
              ? "এই কোডটির মেয়াদ শেষ হয়ে গেছে।"
              : "This code has expired."
            : isBn
              ? "কোডটি পাওয়া যায়নি বা ভুল।"
              : "Code not found or invalid."
        );
      }
    } finally {
      setLoading(false);
    }
  }

  async function handleDecision(action: "approve" | "deny") {
    const digits = (preview?.pairCode || code).replace(/\D/g, "");
    if (digits.length !== 6) return;
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/pairing/approve", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: digits, action }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(
          data.error === "CODE_INVALID_OR_EXPIRED"
            ? isBn
              ? "কোডটি মেয়াদোত্তীর্ণ বা ইতিমধ্যে ব্যবহার হয়ে গেছে।"
              : "Code expired or already used."
            : data.error || "Failed"
        );
        return;
      }
      setResult(action === "approve" ? "approved" : "denied");
    } finally {
      setLoading(false);
    }
  }

  const formattedCode = (() => {
    const d = code.replace(/\D/g, "").slice(0, 6);
    return d.length > 3 ? `${d.slice(0, 3)}-${d.slice(3)}` : d;
  })();

  return (
    <div className="min-h-[80vh] flex items-center justify-center px-4 py-10">
      <div className="w-full max-w-md rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 shadow-xl p-6 sm:p-8 space-y-6">
        <div className="text-center space-y-2">
          <div className="mx-auto h-12 w-12 rounded-2xl bg-gradient-to-br from-emerald-600 to-cyan-600 text-white flex items-center justify-center shadow-md">
            <svg className="w-6 h-6" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              <path strokeLinecap="round" strokeLinejoin="round" d="M9 12.75L11.25 15 15 9.75m-3-7.036A11.959 11.959 0 013.598 6 11.99 11.99 0 003 9.749c0 5.592 3.824 10.29 9 11.623 5.176-1.332 9-6.03 9-11.622 0-1.31-.21-2.571-.598-3.751h-.152c-3.196 0-6.1-1.248-8.25-3.285z" />
            </svg>
          </div>
          <h1 className="text-xl sm:text-2xl font-extrabold text-slate-900 dark:text-white">
            {isBn ? "১-ক্লিক ডিভাইস পেয়ারিং" : "One-Click Device Pairing"}
          </h1>
          <p className="text-xs sm:text-sm text-slate-600 dark:text-neutral-400">
            {isBn
              ? `${workspaceName} ওয়ার্কস্পেসের সাথে কোনো টোকেন কপি-পেস্ট ছাড়াই ডিভাইস যুক্ত করুন।`
              : `Connect a device to ${workspaceName} with zero manual token copy-paste.`}
          </p>
        </div>

        {result === "approved" ? (
          <div className="rounded-2xl border border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/30 p-5 text-center space-y-3">
            <p className="text-base font-bold text-emerald-800 dark:text-emerald-300">
              {isBn ? "✅ ডিভাইস অনুমোদিত ও কানেক্টেড!" : "✅ Device Approved & Connected!"}
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-200 leading-relaxed">
              {isBn
                ? "আপনার পিসি/অ্যাপ এখন অটোমেটিক টোকেন নিয়ে চালু হয়ে যাবে। এই পেজটি বন্ধ করতে পারেন বা /assistant-এ যেতে পারেন।"
                : "Your PC/app is now receiving its token automatically and connecting. You can return to /assistant."}
            </p>
            <Link
              href="/assistant"
              className="inline-flex items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-5 py-2.5 transition"
            >
              {isBn ? "AI সহকারীতে যান →" : "Open AI Assistant →"}
            </Link>
          </div>
        ) : result === "denied" ? (
          <div className="rounded-2xl border border-rose-500/35 bg-rose-50 dark:bg-rose-950/30 p-5 text-center space-y-3">
            <p className="text-base font-bold text-rose-700 dark:text-rose-300">
              {isBn ? "🚫 পেয়ারিং বাতিল করা হয়েছে" : "🚫 Pairing Denied"}
            </p>
            <p className="text-xs text-rose-600 dark:text-rose-200">
              {isBn ? "কোনো টোকেন তৈরি বা পাঠানো হয়নি।" : "No token was created or issued."}
            </p>
          </div>
        ) : (
          <div className="space-y-4">
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={formattedCode}
                onChange={(e) => {
                  setCode(e.target.value);
                  setError(null);
                }}
                placeholder="482-915"
                className="flex-1 rounded-xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 px-4 py-3 text-center font-mono text-xl font-bold tracking-[0.2em] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              <button
                type="button"
                disabled={loading}
                onClick={() => void handleLookup()}
                className="rounded-xl border border-slate-300 dark:border-neutral-700 bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 px-4 text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {isBn ? "চেক" : "Check"}
              </button>
            </div>

            {preview && (
              <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 p-4 space-y-1.5 text-xs">
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-neutral-400">
                    {isBn ? "ডিভাইসের নাম:" : "Device:"}
                  </span>
                  <span className="font-bold text-slate-900 dark:text-white">{preview.deviceName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-neutral-400">
                    {isBn ? "ধরন:" : "Type:"}
                  </span>
                  <span className="font-semibold text-emerald-700 dark:text-emerald-300 uppercase">
                    {preview.deviceType} {preview.osPlatform ? `(${preview.osPlatform})` : ""}
                  </span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-slate-500 dark:text-neutral-400">
                    {isBn ? "স্ট্যাটাস:" : "Status:"}
                  </span>
                  <span className="font-semibold text-amber-700 dark:text-amber-300 uppercase">
                    {preview.status}
                  </span>
                </div>
              </div>
            )}

            {error && (
              <p className="text-xs font-medium text-rose-600 dark:text-rose-400 text-center">
                {error}
              </p>
            )}

            <div className="grid grid-cols-2 gap-3">
              <button
                type="button"
                disabled={loading || !preview || preview.status !== "pending"}
                onClick={() => void handleDecision("deny")}
                className="rounded-xl border border-rose-500/35 bg-rose-50 dark:bg-rose-950/40 hover:bg-rose-100 text-rose-700 dark:text-rose-300 font-semibold text-sm py-3 cursor-pointer disabled:opacity-40 transition"
              >
                {isBn ? "বাতিল করুন" : "Deny"}
              </button>
              <button
                type="button"
                disabled={loading || !preview || preview.status !== "pending"}
                onClick={() => void handleDecision("approve")}
                className="rounded-xl bg-gradient-to-r from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white font-bold text-sm py-3 shadow-md cursor-pointer disabled:opacity-40 transition"
              >
                {isBn ? "অনুমোদন দিন" : "Allow this Device"}
              </button>
            </div>

            <p className="text-[11px] text-center text-slate-500 dark:text-neutral-400 leading-relaxed">
              {isBn
                ? "নিরাপত্তা: কোডটি ৫ মিনিট পর এক্সপায়ার হবে ও ১ বার ব্যবহারের পর অটো বাতিল হবে।"
                : "Security: Code expires in 5 minutes and is invalidated after single use."}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
