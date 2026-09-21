"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

interface Props {
  initialPhoneNumber: string | null;
}

export default function BusinessPhoneNumberCard({ initialPhoneNumber }: Props) {
  const router = useRouter();
  const [phoneNumber, setPhoneNumber] = useState(initialPhoneNumber || "");
  const [isEditing, setIsEditing] = useState(!initialPhoneNumber);
  const [isSaving, setIsSaving] = useState(false);
  const [savedSuccess, setSavedSuccess] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!phoneNumber.trim()) {
      setError("দয়া করে একটি বৈধ নম্বর দিন।");
      return;
    }

    setIsSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/voice/phone-number", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ phoneNumber: phoneNumber.trim() }),
      });
      if (res.ok) {
        setSavedSuccess(true);
        setIsEditing(false);
        setTimeout(() => setSavedSuccess(false), 3000);
        router.refresh();
      } else {
        setError("সংরক্ষণ করতে সমস্যা হয়েছে।");
      }
    } catch {
      setError("নেটওয়ার্ক এরর।");
    } finally {
      setIsSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-gradient-to-br from-blue-50/70 via-white dark:via-neutral-900 to-indigo-50/50 dark:to-neutral-900 p-5 shadow-xs space-y-4">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-blue-100 dark:border-blue-900/40 pb-3">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center text-lg shadow-sm">
            📞
          </div>
          <div>
            <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
              দোকান/মাদ্রাসার অফিসিয়াল নম্বর (Official SIM & Caller ID)
            </h3>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 mt-0.5">
              এই নম্বর থেকেই সকল কল যাবে এবং এই নম্বরেই সকল কাস্টমারের কল আসবে।
            </p>
          </div>
        </div>

        {!isEditing && (
          <button
            type="button"
            onClick={() => setIsEditing(true)}
            className="text-xs px-3 py-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 font-medium hover:bg-neutral-50 dark:hover:bg-neutral-700 transition cursor-pointer self-start sm:self-auto"
          >
            ✏️ নম্বর পরিবর্তন করুন
          </button>
        )}
      </div>

      {savedSuccess && (
        <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 text-xs font-semibold animate-in fade-in">
          ✅ আপনার অফিসিয়াল সিম নম্বর সফলভাবে সংরক্ষিত হয়েছে!
        </div>
      )}

      {error && (
        <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 text-xs font-semibold">
          ⚠️ {error}
        </div>
      )}

      {isEditing ? (
        <form onSubmit={handleSave} className="space-y-3">
          <div>
            <label className="text-xs font-bold text-neutral-700 dark:text-neutral-300 block mb-1">
              আপনার দোকানের সিম নম্বর লিখুন:
            </label>
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
              <input
                type="tel"
                required
                placeholder="যেমন: 017XXXXXXXX বা +8801XXXXXXXXX"
                value={phoneNumber}
                onChange={(e) => setPhoneNumber(e.target.value)}
                className="flex-1 rounded-xl border border-blue-300 dark:border-blue-700 bg-white dark:bg-neutral-950 px-4 py-2.5 text-sm font-mono text-neutral-900 dark:text-neutral-100 focus:ring-2 focus:ring-blue-500 shadow-2xs"
              />
              <div className="flex items-center gap-2">
                <button
                  type="submit"
                  disabled={isSaving}
                  className="flex-1 sm:flex-none px-5 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold transition shadow-xs cursor-pointer disabled:opacity-50"
                >
                  {isSaving ? "সংরক্ষণ হচ্ছে..." : "💾 নম্বর সেভ করুন"}
                </button>
                {initialPhoneNumber && (
                  <button
                    type="button"
                    onClick={() => {
                      setPhoneNumber(initialPhoneNumber);
                      setIsEditing(false);
                    }}
                    className="px-3 py-2.5 rounded-xl border border-neutral-300 text-neutral-600 dark:text-neutral-400 text-xs hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
                  >
                    বাতিল
                  </button>
                )}
              </div>
            </div>
          </div>
          <p className="text-[11px] text-neutral-500">
            💡 যে সিম কার্ডটি আপনার অ্যান্ড্রয়েড ফোনে লাগানো রয়েছে সেই নম্বরটি দিন।
          </p>
        </form>
      ) : (
        <div className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-xl bg-white dark:bg-neutral-950 border border-blue-100 dark:border-blue-900/40">
            <div className="flex items-center gap-3">
              <span className="text-2xl">📱</span>
              <div>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">
                  আপনার প্রতিষ্ঠানের সক্রিয় সিম:
                </p>
                <p className="text-base font-bold font-mono text-blue-700 dark:text-blue-300 tracking-wide">
                  {phoneNumber}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-emerald-100 text-emerald-800 dark:bg-emerald-950/60 dark:text-emerald-300 flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
                আউটগোয়িং কলার আইডি সক্রিয়
              </span>
              <span className="px-3 py-1 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300 flex items-center gap-1.5">
                <span>📥</span>
                ইনকামিং কল রিসিভার সক্রিয়
              </span>
            </div>
          </div>

          <div className="p-3 rounded-xl bg-blue-50/60 dark:bg-blue-950/20 text-[11px] text-blue-900 dark:text-blue-300 leading-relaxed border border-blue-100/80 dark:border-blue-900/30 space-y-1">
            <p>
              ✅ <strong>আউটবাউন্ড কল:</strong> যখনই কাস্টমারকে শিডিউল কল করা হবে, কাস্টমারের মোবাইলের স্ক্রিনে আপনার এই <strong>{phoneNumber}</strong> নম্বরটি কলার আইডি হিসেবে ভেসে উঠবে।
            </p>
            <p>
              ✅ <strong>ইনকামিং কল:</strong> কোনো কাস্টমার যদি আপনার এই <strong>{phoneNumber}</strong> নম্বরে সরাসরি ব্যাক-কল করে, তাহলে আপনার ফোনে থাকা Omnichat Gateway অ্যাপ রোবটের মাধ্যমে স্বয়ংক্রিয়ভাবে কল রিসিভ করে কথা বলবে!
            </p>
          </div>
        </div>
      )}
    </div>
  );
}
