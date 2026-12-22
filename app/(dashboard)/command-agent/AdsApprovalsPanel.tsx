"use client";

import { useState, useEffect, useCallback } from "react";

type AdPlatform = "facebook_ads" | "tiktok_ads" | "google_ads";

interface AdDraft {
  id: string;
  actionSummary: string;
  status: string;
  createdAt: string;
  decidedAt: string | null;
  payload: {
    platform: AdPlatform;
    campaignName: string;
    objective: string;
    dailyBudget: number;
    currency: string;
    durationDays: number;
    targetAudience: string;
    adCopy: string;
    destinationUrl?: string;
  };
}

interface AdAccount {
  id: string;
  channelType: AdPlatform;
  displayName: string;
  externalAccountId: string | null;
  status: string;
  lastError: string | null;
}

interface BillingLink {
  platform: AdPlatform;
  labelBn: string;
  url: string;
  noteBn: string;
}

const AD_META: Record<AdPlatform, { icon: string; name: string; idLabel: string; idPlaceholder: string }> = {
  facebook_ads: {
    icon: "📘",
    name: "Meta (Facebook / Instagram) Ads",
    idLabel: "Ad Account ID",
    idPlaceholder: "act_1234567890",
  },
  tiktok_ads: {
    icon: "🎵",
    name: "TikTok Ads",
    idLabel: "Advertiser ID",
    idPlaceholder: "7123456789012345678",
  },
  google_ads: {
    icon: "▶️",
    name: "YouTube / Google Ads",
    idLabel: "Customer ID",
    idPlaceholder: "123-456-7890",
  },
};

export default function AdsApprovalsPanel() {
  const [drafts, setDrafts] = useState<AdDraft[]>([]);
  const [accounts, setAccounts] = useState<AdAccount[]>([]);
  const [billingLinks, setBillingLinks] = useState<BillingLink[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  const [editingPlatform, setEditingPlatform] = useState<AdPlatform | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [adAccountId, setAdAccountId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [developerToken, setDeveloperToken] = useState("");
  const [savingAcc, setSavingAcc] = useState(false);

  const loadAll = useCallback(async () => {
    setError(null);
    try {
      const res = await fetch("/api/agent-studio/ads");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "অ্যাড তথ্য লোড করা যায়নি।");
        return;
      }
      setDrafts(Array.isArray(data.drafts) ? data.drafts : []);
      setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
      setBillingLinks(Array.isArray(data.billingLinks) ? data.billingLinks : []);
    } catch {
      setError("নেটওয়ার্ক ত্রুটি হয়েছে।");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/agent-studio/ads")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(data.message || "অ্যাড তথ্য লোড করা যায়নি।");
          return;
        }
        setDrafts(Array.isArray(data.drafts) ? data.drafts : []);
        setAccounts(Array.isArray(data.accounts) ? data.accounts : []);
        setBillingLinks(Array.isArray(data.billingLinks) ? data.billingLinks : []);
      })
      .catch(() => {
        if (!cancelled) setError("নেটওয়ার্ক ত্রুটি হয়েছে।");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleSaveAccount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlatform) return;
    setSavingAcc(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/agent-studio/ads", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          mode: "account",
          platform: editingPlatform,
          displayName: displayName.trim() || AD_META[editingPlatform].name,
          adAccountId: adAccountId.trim(),
          accessToken: accessToken.trim(),
          developerToken: developerToken.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "অ্যাকাউন্ট সংযুক্ত করা যায়নি।");
        return;
      }
      setNotice(`${AD_META[editingPlatform].name} অ্যাকাউন্ট এনক্রিপ্টেড অবস্থায় সংযুক্ত হয়েছে।`);
      setEditingPlatform(null);
      setAccessToken("");
      setDeveloperToken("");
      await loadAll();
    } catch {
      setError("সংযোগ সেভ করতে ত্রুটি হয়েছে।");
    } finally {
      setSavingAcc(false);
    }
  };

  const handleDecision = async (actionId: string, decision: "approve_launch" | "reject") => {
    setBusyId(actionId);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/agent-studio/ads", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ actionId, decision }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "সিদ্ধান্ত সম্পন্ন করা যায়নি।");
      } else {
        setNotice(data.message || "সম্পন্ন হয়েছে।");
      }
      await loadAll();
    } catch {
      setError("নেটওয়ার্ক ত্রুটি হয়েছে।");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-4 overflow-y-auto h-full pr-1 pb-4">
      {/* Strict PCI Card Security Notice */}
      <div className="rounded-2xl border border-amber-300 dark:border-amber-800/70 bg-amber-50/80 dark:bg-amber-950/30 p-3.5 text-xs text-amber-950 dark:text-amber-200 space-y-1">
        <p className="font-bold">🔒 ব্যাংক কার্ড ও পেমেন্ট নিরাপত্তা নিয়ম</p>
        <p className="leading-relaxed opacity-90">
          কখনোই চ্যাটে বা কোনো ছবির মাধ্যমে ব্যাংক কার্ড নম্বর, CVV, মেয়াদ বা PIN দেবেন না। কার্ড সবসময় সরাসরি নিচের অফিসিয়াল Meta / Google / TikTok বিলিং পেজে নিজে যুক্ত করুন। কোনো অ্যাড ক্যাম্পেইনই আপনার <strong>অনুমোদন (Approve)</strong> ছাড়া চালু হবে না।
        </p>
      </div>

      {error && (
        <div className="px-3 py-2 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {/* Official Safe Billing Links */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-300">
          💳 অফিসিয়াল কার্ড ও বিলিং পেজ (সরাসরি যুক্ত করুন)
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {billingLinks.map((b) => (
            <a
              key={b.platform}
              href={b.url}
              target="_blank"
              rel="noreferrer"
              className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 hover:border-blue-400 transition block space-y-1"
            >
              <p className="text-xs font-bold text-slate-900 dark:text-white">
                {AD_META[b.platform].icon} {b.labelBn} ↗
              </p>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 leading-snug">{b.noteBn}</p>
            </a>
          ))}
        </div>
      </div>

      {/* Pending & Recent Ad Campaign Approvals */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-300">
          📢 অ্যাড ক্যাম্পেইন অনুমোদন কিউ ({drafts.filter((d) => d.status === "pending").length} পেন্ডিং)
        </h2>
        {loading ? (
          <p className="text-xs text-slate-400">লোড হচ্ছে…</p>
        ) : drafts.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-6 text-center text-xs text-slate-500">
            এখনো কোনো অ্যাড ড্রাফট নেই। চ্যাটে বলুন: <em>&quot;Facebook-এ দৈনিক ৫ ডলার বাজেটে ৭ দিনের মেসেজ অ্যাড ড্রাফট তৈরি করো&quot;</em>।
          </div>
        ) : (
          <div className="space-y-2.5">
            {drafts.map((d) => {
              const meta = AD_META[d.payload.platform] ?? AD_META.facebook_ads;
              const isPending = d.status === "pending";
              return (
                <div
                  key={d.id}
                  className={`rounded-2xl border p-4 space-y-2 bg-white dark:bg-neutral-900 ${
                    isPending
                      ? "border-amber-300 dark:border-amber-800/70"
                      : "border-slate-200 dark:border-neutral-800 opacity-85"
                  }`}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-bold text-slate-900 dark:text-white">
                      {meta.icon} {d.payload.campaignName}
                    </p>
                    <span
                      className={`text-[10px] font-bold px-2.5 py-0.5 rounded-full ${
                        d.status === "approved"
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                          : d.status === "rejected"
                          ? "bg-red-100 text-red-800 dark:bg-red-950 dark:text-red-300"
                          : "bg-amber-100 text-amber-800 dark:bg-amber-950 dark:text-amber-300"
                      }`}
                    >
                      {d.status === "pending" ? "অনুমোদনের অপেক্ষায়" : d.status === "approved" ? "অনুমোদিত (PAUSED)" : "বাতিল"}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-neutral-300">{d.actionSummary}</p>
                  <div className="text-[11px] text-slate-500 dark:text-neutral-400 space-y-0.5">
                    <p><strong>অডিয়েন্স:</strong> {d.payload.targetAudience}</p>
                    <p><strong>অ্যাড লেখা:</strong> {d.payload.adCopy}</p>
                  </div>
                  {isPending && (
                    <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-100 dark:border-neutral-800">
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleDecision(d.id, "approve_launch")}
                        className="px-3.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                      >
                        {busyId === d.id ? "প্রসেস হচ্ছে…" : "✅ অনুমোদন ও ড্রাফট পাঠান"}
                      </button>
                      <button
                        type="button"
                        disabled={busyId === d.id}
                        onClick={() => void handleDecision(d.id, "reject")}
                        className="px-3 py-1.5 rounded-xl border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 text-xs font-semibold cursor-pointer"
                      >
                        বাতিল
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Ads Account API Connections */}
      <div className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-slate-600 dark:text-neutral-300">
          🔌 Ads Manager API অ্যাকাউন্ট
        </h2>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-2.5">
          {(["facebook_ads", "tiktok_ads", "google_ads"] as AdPlatform[]).map((p) => {
            const meta = AD_META[p];
            const acc = accounts.find((a) => a.channelType === p && a.status === "connected");
            return (
              <div
                key={p}
                className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 space-y-2"
              >
                <p className="text-xs font-bold text-slate-900 dark:text-white">
                  {meta.icon} {meta.name}
                </p>
                <p className="text-[11px] text-slate-500 dark:text-neutral-400 truncate">
                  {acc ? `${acc.displayName} (${acc.externalAccountId})` : "সংযুক্ত নয়"}
                </p>
                <button
                  type="button"
                  onClick={() => {
                    setEditingPlatform(p);
                    setDisplayName(acc?.displayName || "");
                    setAdAccountId(acc?.externalAccountId || "");
                    setAccessToken("");
                    setDeveloperToken("");
                  }}
                  className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 cursor-pointer"
                >
                  {acc ? "টোকেন আপডেট" : "Ads API যুক্ত করুন"}
                </button>
              </div>
            );
          })}
        </div>
      </div>

      {editingPlatform && (
        <form
          onSubmit={handleSaveAccount}
          className="rounded-2xl border-2 border-blue-500/50 bg-blue-50/40 dark:bg-blue-950/20 p-4 space-y-2.5"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {AD_META[editingPlatform].icon} {AD_META[editingPlatform].name} API সেটআপ
            </h3>
            <button type="button" onClick={() => setEditingPlatform(null)} className="text-xs text-slate-500 cursor-pointer">
              বাতিল ✕
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
            <input
              required
              type="text"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="অ্যাকাউন্টের নাম"
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
            />
            <input
              required
              type="text"
              value={adAccountId}
              onChange={(e) => setAdAccountId(e.target.value)}
              placeholder={AD_META[editingPlatform].idPlaceholder}
              className="px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
            />
          </div>
          <input
            required
            type="password"
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            placeholder="Ads Access Token"
            className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
          />
          {editingPlatform === "google_ads" && (
            <input
              type="password"
              value={developerToken}
              onChange={(e) => setDeveloperToken(e.target.value)}
              placeholder="Google Ads Developer Token"
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
            />
          )}
          <button
            type="submit"
            disabled={savingAcc}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {savingAcc ? "সেভ হচ্ছে…" : "এনক্রিপ্ট করে সেভ করুন"}
          </button>
        </form>
      )}
    </div>
  );
}
