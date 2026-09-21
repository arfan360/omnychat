"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface ChannelItem {
  id: string;
  channelType: string;
  displayName: string;
  externalAccountId: string | null;
  status: string;
}

interface Props {
  channel: ChannelItem;
  onDisconnectAction: (formData: FormData) => Promise<void>;
}

export default function ChannelRowCard({ channel, onDisconnectAction }: Props) {
  const router = useRouter();
  const [showConfirm, setShowConfirm] = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);

  const getChannelIcon = (type: string) => {
    switch (type.toLowerCase()) {
      case "facebook":
      case "messenger":
        return "📘";
      case "whatsapp":
        return "🟢";
      case "instagram":
        return "📷";
      case "telegram":
        return "✈️";
      default:
        return "🌐";
    }
  };

  const handleConfirmDelete = async () => {
    setIsDeleting(true);
    try {
      const formData = new FormData();
      formData.append("channelId", channel.id);
      await onDisconnectAction(formData);
      setShowConfirm(false);
      router.refresh();
    } catch {
      alert("চ্যানেল ডিলিট করতে সমস্যা হয়েছে। দয়া করে আবার চেষ্টা করুন।");
    } finally {
      setIsDeleting(false);
    }
  };

  return (
    <>
      <div className="flex flex-col sm:flex-row sm:items-center justify-between rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 gap-3 shadow-2xs hover:border-neutral-300 dark:hover:border-neutral-700 transition">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-neutral-100 dark:bg-neutral-800 flex items-center justify-center text-xl shrink-0">
            {getChannelIcon(channel.channelType)}
          </div>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 truncate">
              {channel.displayName}
            </p>
            <p className="text-xs text-neutral-500 dark:text-neutral-400 capitalize truncate">
              {channel.channelType === "facebook" ? "ফেসবুক পেজ (Facebook Page)" : channel.channelType}
              {channel.externalAccountId ? ` · ID: ${channel.externalAccountId}` : ""}
            </p>
          </div>
        </div>

        <div className="flex items-center justify-between sm:justify-end gap-2 pt-2 sm:pt-0 border-t sm:border-t-0 border-neutral-100 dark:border-neutral-800">
          <span
            className={`text-xs px-2.5 py-1 rounded-full font-medium ${
              channel.status === "connected"
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300"
                : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"
            }`}
          >
            {channel.status === "connected" ? "সক্রিয় (Connected ✓)" : channel.status}
          </span>

          <button
            type="button"
            onClick={() => setShowConfirm(true)}
            className="text-xs px-3 py-1.5 text-red-600 dark:text-red-400 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg border border-red-200 dark:border-red-900/50 font-medium transition cursor-pointer flex items-center gap-1.5"
            title="এই চ্যানেল/ফেসবুক পেজটি ডিলিট করুন"
          >
            <span>🗑️</span>
            <span>মুছে ফেলুন (Delete)</span>
          </button>
        </div>
      </div>

      {/* Confirmation Modal */}
      {showConfirm && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-md rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-6 shadow-2xl space-y-4">
            <div className="flex items-start gap-3.5">
              <div className="w-11 h-11 rounded-2xl bg-red-100 dark:bg-red-950/60 flex items-center justify-center text-xl text-red-600 shrink-0">
                🗑️
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                  {channel.channelType === "facebook" ? "ফেসবুক পেজটি ডিলিট করতে চান?" : "চ্যানেলটি ডিলিট করতে চান?"}
                </h3>
                <p className="text-xs text-neutral-600 dark:text-neutral-400 leading-relaxed">
                  আপনি কি নিশ্চিত যে <strong className="text-neutral-900 dark:text-neutral-100">&quot;{channel.displayName}&quot;</strong> পেজের সংযোগ সম্পূর্ণ মুছে ফেলতে চান?
                </p>
                <div className="p-3 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/40 text-[11px] text-amber-800 dark:text-amber-300 space-y-1 mt-2">
                  <p className="font-semibold">⚠️ এটি ডিলিট করলে:</p>
                  <ul className="list-disc list-inside space-y-0.5 opacity-90">
                    <li>এই পেজ থেকে স্বয়ংক্রিয় এআই উত্তর দেওয়া বন্ধ হয়ে যাবে।</li>
                    <li>পেজের সংযোগটি ওয়ার্কস্পেস থেকে অপসারিত হবে।</li>
                    <li>পরবর্তীতে আপনি চাইলে যেকোনো সময় এটি আবার ১-ক্লিকে কানেক্ট করতে পারবেন।</li>
                  </ul>
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 pt-3 border-t border-neutral-100 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setShowConfirm(false)}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl text-xs font-medium text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800 transition cursor-pointer"
              >
                বাতিল (Cancel)
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-white bg-red-600 hover:bg-red-700 disabled:opacity-50 transition cursor-pointer shadow-xs flex items-center gap-1.5"
              >
                <span>{isDeleting ? "ডিলিট হচ্ছে…" : "হ্যাঁ, পেজটি ডিলিট করুন (Confirm)"}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
