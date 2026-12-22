"use client";

import { useCallback, useEffect, useState } from "react";

interface PlatformStatus {
  platform: string;
  label: string;
  supportsDM: boolean;
  supportsComments: boolean;
  supportsPostPublish: boolean;
  supportsVideoUpload: boolean;
  supportsCarousel: boolean;
  integrationStatus: "live_code" | "oauth_partial" | "planned_adapter";
  requiredEnvKeys: string[];
}

interface SocialAccountRow {
  id: string;
  platform: string;
  accountName: string | null;
  status: string;
  scopes: string[] | null;
  lastSyncedAt: string | null;
}

interface ScheduledPostRow {
  id: string;
  title: string | null;
  caption: string;
  mediaUrls: string[] | null;
  platforms: string[];
  scheduledAt: string;
  publishStatus: string;
}

const STATUS_META: Record<string, { label: string; cls: string }> = {
  live_code: {
    label: "Live Code",
    cls: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  },
  oauth_partial: {
    label: "OAuth Partial",
    cls: "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  },
  planned_adapter: {
    label: "Planned Adapter",
    cls: "bg-neutral-200 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300",
  },
};

export default function SocialHubPage() {
  const [platforms, setPlatforms] = useState<PlatformStatus[]>([]);
  const [accounts, setAccounts] = useState<SocialAccountRow[]>([]);
  const [posts, setPosts] = useState<ScheduledPostRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

  // Post scheduler form
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [mediaUrl, setMediaUrl] = useState("");
  const [selectedPlatforms, setSelectedPlatforms] = useState<string[]>(["facebook", "instagram"]);
  const [scheduledAt, setScheduledAt] = useState(() => {
    const dt = new Date(Date.now() + 2 * 60 * 60 * 1000);
    return new Date(dt.getTime() - dt.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
  });

  const loadHub = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/studio/social-hub");
      if (res.ok) {
        const data = await res.json();
        setPlatforms((data.platforms || []) as PlatformStatus[]);
        setAccounts((data.accounts || []) as SocialAccountRow[]);
        setPosts((data.posts || []) as ScheduledPostRow[]);
      } else {
        setError("সোশ্যাল হাব ডেটা লোড করা যায়নি।");
      }
    } catch {
      setError("নেটওয়ার্ক সমস্যা হয়েছে।");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void loadHub(), 0);
    return () => window.clearTimeout(id);
  }, [loadHub]);

  const togglePlatform = (p: string) => {
    setSelectedPlatforms((prev) => (prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]));
  };

  const createPost = async (e: React.FormEvent) => {
    e.preventDefault();
    if (selectedPlatforms.length === 0) {
      setError("অন্তত ১টি প্ল্যাটফর্ম নির্বাচন করুন।");
      return;
    }
    setCreating(true);
    setError("");
    setToast("");
    try {
      const res = await fetch("/api/studio/social-hub", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim() || undefined,
          caption,
          mediaUrls: mediaUrl.trim() ? [mediaUrl.trim()] : [],
          platforms: selectedPlatforms,
          scheduledAt: new Date(scheduledAt).toISOString(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "পোস্ট শিডিউল করা যায়নি।");
      } else {
        setTitle("");
        setCaption("");
        setMediaUrl("");
        setToast("✅ কনটেন্ট ক্যালেন্ডারে পোস্ট শিডিউল হয়েছে!");
        await loadHub();
      }
    } catch {
      setError("নেটওয়ার্ক সমস্যা হয়েছে।");
    } finally {
      setCreating(false);
    }
  };

  const deletePost = async (id: string) => {
    const res = await fetch(`/api/studio/social-hub?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      setToast("🗑️ শিডিউলড পোস্ট মুছে ফেলা হয়েছে।");
      await loadHub();
    } else {
      setError("মুছে ফেলা যায়নি।");
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
            🌐 ইউনিভার্সাল সোশ্যাল হাব ও কনটেন্ট ক্যালেন্ডার
          </h1>
          <p className="text-xs text-neutral-500 mt-1">
            Facebook, Instagram, WhatsApp, YouTube, TikTok, Telegram, LinkedIn, X, Pinterest, Threads ও Website Chat-এর বাস্তব স্ট্যাটাস এবং একক পোস্ট শিডিউলার।
          </p>
        </div>
        <a
          href="/channels"
          className="px-3 py-1.5 rounded-xl bg-neutral-900 text-white dark:bg-white dark:text-neutral-900 text-xs font-bold"
        >
          চ্যানেল সংযোগে যান →
        </a>
      </div>

      {toast && (
        <div className="text-xs font-semibold px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300">
          {toast}
        </div>
      )}
      {error && (
        <div className="text-xs font-semibold px-3 py-2 rounded-xl bg-rose-50 dark:bg-rose-950/40 text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {/* Honest 10+1 Platform Registry */}
      <div className="space-y-2">
        <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
          প্ল্যাটফর্ম অ্যাডাপ্টার স্ট্যাটাস ({platforms.length})
        </h2>
        {loading ? (
          <p className="text-xs text-neutral-500">লোড হচ্ছে…</p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3 text-xs">
            {platforms.map((p) => {
              const meta = STATUS_META[p.integrationStatus] || STATUS_META.planned_adapter;
              const matchedAccounts = accounts.filter((a) => a.platform === p.platform);
              return (
                <div
                  key={p.platform}
                  className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5 space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-sm truncate">{p.label}</span>
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${meta.cls}`}>
                      {meta.label}
                    </span>
                  </div>
                  <div className="flex flex-wrap gap-1 text-[10px]">
                    {p.supportsDM && <span className="px-1.5 py-0.5 rounded bg-blue-50 text-blue-700 dark:bg-blue-950/40 dark:text-blue-300">DM</span>}
                    {p.supportsComments && <span className="px-1.5 py-0.5 rounded bg-violet-50 text-violet-700 dark:bg-violet-950/40 dark:text-violet-300">Comments</span>}
                    {p.supportsPostPublish && <span className="px-1.5 py-0.5 rounded bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300">Post</span>}
                    {p.supportsVideoUpload && <span className="px-1.5 py-0.5 rounded bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300">Video</span>}
                    {p.supportsCarousel && <span className="px-1.5 py-0.5 rounded bg-pink-50 text-pink-700 dark:bg-pink-950/40 dark:text-pink-300">Carousel</span>}
                  </div>
                  {matchedAccounts.length > 0 ? (
                    <p className="text-[11px] text-emerald-600 font-semibold">
                      ✅ সংযুক্ত: {matchedAccounts.length}টি অ্যাকাউন্ট
                    </p>
                  ) : p.requiredEnvKeys.length > 0 ? (
                    <p className="text-[10px] text-neutral-500 break-all">
                      প্রয়োজন: {p.requiredEnvKeys.join(", ")}
                    </p>
                  ) : (
                    <p className="text-[10px] text-emerald-600">অতিরিক্ত Env কী লাগবে না</p>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Content Calendar & Scheduler */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 text-xs">
        <form
          onSubmit={createPost}
          className="lg:col-span-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 h-fit"
        >
          <h2 className="font-bold text-sm">📅 নতুন পোস্ট শিডিউল করুন</h2>
          <div>
            <label className="block font-semibold mb-1">শিরোনাম (ঐচ্ছিক)</label>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="উদাহরণ: শুক্রবার স্পেশাল অফার"
              className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">ক্যাপশন *</label>
            <textarea
              required
              rows={4}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="পোস্টের লেখা ও হ্যাশট্যাগ লিখুন..."
              className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">ছবি/ভিডিও URL (ঐচ্ছিক)</label>
            <input
              type="url"
              value={mediaUrl}
              onChange={(e) => setMediaUrl(e.target.value)}
              placeholder="https://res.cloudinary.com/..."
              className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
            />
          </div>
          <div>
            <label className="block font-semibold mb-1">টার্গেট প্ল্যাটফর্ম ({selectedPlatforms.length})</label>
            <div className="flex flex-wrap gap-1.5">
              {["facebook", "instagram", "youtube", "tiktok", "telegram", "linkedin", "x", "pinterest", "threads"].map((pl) => (
                <button
                  key={pl}
                  type="button"
                  onClick={() => togglePlatform(pl)}
                  className={`px-2.5 py-1 rounded-lg border font-semibold cursor-pointer capitalize ${
                    selectedPlatforms.includes(pl)
                      ? "bg-blue-600 text-white border-blue-600"
                      : "bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700"
                  }`}
                >
                  {pl}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block font-semibold mb-1">পাবলিশের সময় *</label>
            <input
              required
              type="datetime-local"
              value={scheduledAt}
              onChange={(e) => setScheduledAt(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
            />
          </div>
          <button
            type="submit"
            disabled={creating}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer"
          >
            {creating ? "সেভ হচ্ছে…" : "🗓️ কনটেন্ট ক্যালেন্ডারে শিডিউল করুন"}
          </button>
          <p className="text-[11px] text-neutral-500">
            নোট: <code>planned_adapter</code> প্ল্যাটফর্মগুলোতে পোস্ট এখন ক্যালেন্ডার ড্রাফট হিসেবে সংরক্ষিত হবে; লাইভ অটো-পাবলিশের জন্য সংশ্লিষ্ট OAuth/App Review প্রয়োজন।
          </p>
        </form>

        <div className="lg:col-span-7 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
          <h2 className="font-bold text-sm">কনটেন্ট ক্যালেন্ডার ({posts.length})</h2>
          {posts.length === 0 ? (
            <p className="text-neutral-500 py-6 text-center">কোনো শিডিউলড পোস্ট নেই। বাম পাশ থেকে প্রথম পোস্ট যোগ করুন।</p>
          ) : (
            <div className="space-y-2.5">
              {posts.map((post) => (
                <div
                  key={post.id}
                  className="rounded-xl border border-neutral-200 dark:border-neutral-800 p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-bold text-sm truncate">{post.title || "শিরোনামহীন পোস্ট"}</p>
                      <p className="text-[11px] text-neutral-500">
                        🕒 {new Date(post.scheduledAt).toLocaleString("bn-BD")}
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300">
                        {post.publishStatus}
                      </span>
                      <button
                        type="button"
                        onClick={() => void deletePost(post.id)}
                        className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 font-semibold cursor-pointer"
                      >
                        মুছুন
                      </button>
                    </div>
                  </div>
                  <p className="text-neutral-700 dark:text-neutral-300 whitespace-pre-wrap line-clamp-3">
                    {post.caption}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {(post.platforms || []).map((pl) => (
                      <span key={pl} className="px-2 py-0.5 rounded-md bg-neutral-100 dark:bg-neutral-800 text-[10px] font-bold uppercase">
                        {pl}
                      </span>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
