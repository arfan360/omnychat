"use client";

import { useState, useEffect, useCallback } from "react";
import { CONNECT_GUIDES } from "@/lib/social/connect-guides";

type SocialPlatform = "facebook" | "youtube" | "whatsapp" | "tiktok";

interface PublishChannelSummary {
  id: string;
  platform: SocialPlatform;
  displayName: string;
  externalAccountId: string | null;
  status: string;
  hasDefaultRecipient: boolean;
  defaultRecipient?: string;
  hasRefreshToken?: boolean;
  defaultPrivacy?: string;
  lastError: string | null;
  lastSyncedAt: string | null;
}

interface ScannedFile {
  name: string;
  fullPath: string;
  size: number;
  ext: string;
  mimeType: string;
  category: string;
  modifiedAt: string;
}

interface PublishOutcome {
  platform: SocialPlatform;
  ok: boolean;
  status: string;
  accountName?: string;
  postId?: string;
  postUrl?: string;
  error?: string;
}

const PLATFORM_UI: Record<
  SocialPlatform,
  {
    name: string;
    icon: string;
    idLabel: string;
    idPlaceholder: string;
    tokenLabel: string;
    help: string;
    oauthHref?: string;
    oauthLabel?: string;
    portalUrl: string;
    portalLabel: string;
  }
> = {
  facebook: {
    name: "Facebook পেজ",
    icon: "📘",
    idLabel: "Page ID",
    idPlaceholder: "102938475612345",
    tokenLabel: "Page Access Token (publish_video, pages_manage_posts)",
    help: "সরাসরি Meta Graph Explorer থেকে টোকেন নিন বা App ID থাকলে ১-ক্লিকে Facebook লগইন করুন।",
    oauthHref: "/api/auth/oauth/facebook/start?video=1",
    oauthLabel: "১-ক্লিকে OAuth",
    portalUrl: "https://developers.facebook.com/tools/explorer/",
    portalLabel: "সরাসরি টোকেন নিন ↗",
  },
  youtube: {
    name: "YouTube চ্যানেল",
    icon: "▶️",
    idLabel: "Channel ID বা নাম",
    idPlaceholder: "UCxxxxxxxxxxxxx",
    tokenLabel: "OAuth Access Token (youtube.upload স্কোপ)",
    help: "YouTube Data API v3: ১-ক্লিকে Google লগইন করে Allow চাপলেই চ্যানেল কানেক্ট হবে (অথবা Access/Refresh Token পেস্ট করুন)।",
    oauthHref: "/api/auth/oauth/youtube/start",
    oauthLabel: "১-ক্লিকে YouTube কানেক্ট",
    portalUrl: "https://console.cloud.google.com/apis/credentials",
    portalLabel: "Google API Credentials ↗",
  },
  whatsapp: {
    name: "WhatsApp Business",
    icon: "🟢",
    idLabel: "Phone Number ID",
    idPlaceholder: "109283746501928",
    tokenLabel: "Cloud API Access Token",
    help: "Meta Developers → WhatsApp → API Setup থেকে Phone Number ID ও Access Token এনে বসান।",
    portalUrl: "https://developers.facebook.com/apps/",
    portalLabel: "WhatsApp API Setup →",
  },
  tiktok: {
    name: "TikTok অ্যাকাউন্ট",
    icon: "🎵",
    idLabel: "Open ID / Handle",
    idPlaceholder: "@yourchannel",
    tokenLabel: "TikTok OAuth Access Token (video.publish / video.upload)",
    help: "TikTok Content Posting API v2: ১-ক্লিকে Authorize করে Continue চাপুন (নতুন অ্যাপে ডিফল্ট SELF_ONLY নিরাপদ)।",
    oauthHref: "/api/auth/oauth/tiktok/start",
    oauthLabel: "১-ক্লিকে TikTok কানেক্ট",
    portalUrl: "https://developers.tiktok.com/apps/",
    portalLabel: "TikTok Developers →",
  },
};

function fmtSize(bytes: number): string {
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

interface Props {
  oauthBanner?: { status: string; message: string; platform?: string } | null;
  onSendFolderCommand?: (cmd: string) => void;
}

export default function SocialVideoPanel({ oauthBanner, onSendFolderCommand }: Props) {
  const [channels, setChannels] = useState<PublishChannelSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Connect form
  const [editingPlatform, setEditingPlatform] = useState<SocialPlatform | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [accountId, setAccountId] = useState("");
  const [accessToken, setAccessToken] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [defaultRecipient, setDefaultRecipient] = useState("");
  const [defaultPrivacy, setDefaultPrivacy] = useState<"SELF_ONLY" | "PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS">("SELF_ONLY");
  const [saving, setSaving] = useState(false);

  // Local folder scanner & direct publish
  const [folderPath, setFolderPath] = useState("");
  const [scanning, setScanning] = useState(false);
  const [scanned, setScanned] = useState<ScannedFile[]>([]);
  const [selectedVideo, setSelectedVideo] = useState<ScannedFile | null>(null);
  const [videoTitle, setVideoTitle] = useState("");
  const [videoDesc, setVideoDesc] = useState("");
  const [videoPrivacy, setVideoPrivacy] = useState<"private" | "unlisted" | "public">("private");
  const [waRecipient, setWaRecipient] = useState("");
  const [targetPlatforms, setTargetPlatforms] = useState<SocialPlatform[]>(["facebook", "youtube"]);
  const [publishing, setPublishing] = useState(false);
  const [publishOutcomes, setPublishOutcomes] = useState<PublishOutcome[]>([]);

  // Desktop Helper token & config generator
  const [desktopConfig, setDesktopConfig] = useState<string | null>(null);
  const [loadingDesktopToken, setLoadingDesktopToken] = useState(false);
  const [copiedConfig, setCopiedConfig] = useState(false);

  const loadChannels = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch("/api/agent-studio/social-channels");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "চ্যানেল লোড করা যায়নি।");
        return;
      }
      setChannels(Array.isArray(data.channels) ? data.channels : []);
    } catch {
      setError("নেটওয়ার্ক ত্রুটির কারণে চ্যানেল স্ট্যাটাস লোড হয়নি।");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/agent-studio/social-channels")
      .then(async (res) => {
        const data = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(data.message || "চ্যানেল লোড করা যায়নি।");
          return;
        }
        setChannels(Array.isArray(data.channels) ? data.channels : []);
        setError(null);
      })
      .catch(() => {
        if (!cancelled) setError("নেটওয়ার্ক ত্রুটির কারণে চ্যানেল স্ট্যাটাস লোড হয়নি।");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const openConnect = (p: SocialPlatform) => {
    setEditingPlatform(p);
    setDisplayName("");
    setAccountId("");
    setAccessToken("");
    setRefreshToken("");
    setClientId("");
    setClientSecret("");
    setDefaultRecipient("");
    setDefaultPrivacy("SELF_ONLY");
    setError(null);
    setNotice(null);
  };

  const handleSaveChannel = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingPlatform) return;
    setSaving(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/agent-studio/social-channels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          platform: editingPlatform,
          displayName: displayName.trim() || PLATFORM_UI[editingPlatform].name,
          accountId: accountId.trim(),
          accessToken: accessToken.trim(),
          ...(editingPlatform === "youtube" && refreshToken.trim()
            ? { refreshToken: refreshToken.trim(), clientId: clientId.trim(), clientSecret: clientSecret.trim() }
            : {}),
          ...(editingPlatform === "whatsapp" && defaultRecipient.trim()
            ? { defaultRecipient: defaultRecipient.trim() }
            : {}),
          ...(editingPlatform === "tiktok" ? { defaultPrivacy } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "সংযুক্ত করা যায়নি।");
        return;
      }
      setNotice(`${PLATFORM_UI[editingPlatform].name} এনক্রিপ্টেড অবস্থায় সংযুক্ত হয়েছে।`);
      setEditingPlatform(null);
      await loadChannels();
    } catch {
      setError("সংযোগ সেভ করতে ত্রুটি হয়েছে।");
    } finally {
      setSaving(false);
    }
  };

  const handleDisconnect = async (id: string, label: string) => {
    if (!confirm(`"${label}" বিচ্ছিন্ন করতে চান?`)) return;
    const res = await fetch(`/api/agent-studio/social-channels?id=${encodeURIComponent(id)}`, {
      method: "DELETE",
    });
    if (res.ok) {
      setNotice(`${label} বিচ্ছিন্ন হয়েছে।`);
      await loadChannels();
    }
  };

  const handleScanFolder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!folderPath.trim()) return;
    setScanning(true);
    setError(null);
    setScanned([]);
    setSelectedVideo(null);
    try {
      const res = await fetch("/api/agent-studio/local-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderPath: folderPath.trim(), filter: "video", limit: 40 }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "ফোল্ডার স্ক্যান করা যায়নি।");
        return;
      }
      const list = Array.isArray(data.files) ? data.files : [];
      setScanned(list);
      if (list.length > 0) {
        setSelectedVideo(list[0]);
        setVideoTitle(list[0].name.replace(/\.[^.]+$/, ""));
      }
      setNotice(`${list.length}টি ভিডিও পাওয়া গেছে: ${data.folderPath}`);
    } catch {
      setError("ফোল্ডার স্ক্যানে নেটওয়ার্ক ত্রুটি হয়েছে।");
    } finally {
      setScanning(false);
    }
  };

  const toggleTarget = (p: SocialPlatform) => {
    setTargetPlatforms((prev) =>
      prev.includes(p) ? prev.filter((x) => x !== p) : [...prev, p]
    );
  };

  const handleDirectPublish = async () => {
    if (!selectedVideo || targetPlatforms.length === 0 || !videoTitle.trim()) return;
    setPublishing(true);
    setError(null);
    setPublishOutcomes([]);
    try {
      const res = await fetch("/api/agent-studio/publish-video", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          sourceType: "local",
          filePath: selectedVideo.fullPath,
          platforms: targetPlatforms,
          title: videoTitle.trim(),
          description: videoDesc.trim() || undefined,
          privacy: videoPrivacy,
          whatsappRecipient: waRecipient.trim() || undefined,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "আপলোড ব্যর্থ হয়েছে।");
        return;
      }
      setPublishOutcomes(Array.isArray(data.results) ? data.results : []);
    } catch {
      setError("আপলোডের সময় নেটওয়ার্ক ত্রুটি হয়েছে।");
    } finally {
      setPublishing(false);
    }
  };

  const handleLoadDesktopConfig = async () => {
    setLoadingDesktopToken(true);
    setError(null);
    setCopiedConfig(false);
    try {
      const res = await fetch("/api/agent-studio/desktop-token");
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(data.message || "ডেস্কটপ টোকেন লোড করা যায়নি।");
        return;
      }
      setDesktopConfig(JSON.stringify(data.sampleConfig, null, 2));
    } catch {
      setError("নেটওয়ার্ক ত্রুটির কারণে ডেস্কটপ টোকেন তৈরি হয়নি।");
    } finally {
      setLoadingDesktopToken(false);
    }
  };

  return (
    <div className="space-y-4 overflow-y-auto h-full pr-1 pb-4">
      {oauthBanner && (
        <div
          className={`px-3.5 py-2.5 rounded-xl border text-xs font-medium ${
            oauthBanner.status === "success"
              ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
              : oauthBanner.status === "config_needed"
              ? "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200"
              : "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-700 dark:text-red-300"
          }`}
        >
          {oauthBanner.message}
        </div>
      )}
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

      {/* Platform API Connections Grid */}
      <div>
        <h2 className="text-xs font-bold text-slate-700 dark:text-neutral-200 uppercase tracking-wider mb-2">
          ভিডিও পাবলিশিং API সংযোগ (AES-256 এনক্রিপ্টেড)
        </h2>
        {loading ? (
          <p className="text-xs text-slate-400">স্ট্যাটাস লোড হচ্ছে…</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            {(["facebook", "youtube", "whatsapp", "tiktok"] as SocialPlatform[]).map((p) => {
              const meta = PLATFORM_UI[p];
              const existing = channels.find((c) => c.platform === p && c.status === "connected");
              return (
                <div
                  key={p}
                  className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5 space-y-2"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-lg">{meta.icon}</span>
                      <div className="min-w-0">
                        <p className="text-sm font-bold text-slate-900 dark:text-white truncate">{meta.name}</p>
                        <p className="text-[11px] text-slate-500 dark:text-neutral-400 truncate">
                          {existing ? `${existing.displayName} (${existing.externalAccountId ?? ""})` : "সংযুক্ত নয়"}
                        </p>
                      </div>
                    </div>
                    <span
                      className={`text-[10px] font-bold px-2 py-0.5 rounded-full shrink-0 ${
                        existing
                          ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-950 dark:text-emerald-300"
                          : "bg-slate-100 text-slate-500 dark:bg-neutral-800 dark:text-neutral-400"
                      }`}
                    >
                      {existing ? "সংযুক্ত" : "অসংযুক্ত"}
                    </span>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-neutral-400 leading-relaxed">
                    {CONNECT_GUIDES[p]?.summaryBn || meta.help}
                  </p>
                  {CONNECT_GUIDES[p]?.stepsBn?.length ? (
                    <details className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 px-3 py-2 text-[11px]">
                      <summary className="cursor-pointer font-semibold text-slate-700 dark:text-neutral-200 select-none">
                        সহজ ধাপে ধাপে নির্দেশনা দেখুন
                      </summary>
                      <ol className="mt-1.5 space-y-1 text-slate-600 dark:text-neutral-400 leading-relaxed">
                        {CONNECT_GUIDES[p].stepsBn.map((step, i) => (
                          <li key={i}>{step}</li>
                        ))}
                      </ol>
                    </details>
                  ) : null}
                  {existing?.lastError && (
                    <p className="text-[11px] text-red-600 dark:text-red-400 truncate" title={existing.lastError}>
                      শেষ ত্রুটি: {existing.lastError}
                    </p>
                  )}
                  <div className="flex flex-wrap items-center gap-2 pt-1">
                    {meta.oauthHref && (
                      <a
                        href={meta.oauthHref}
                        className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition"
                      >
                        {meta.oauthLabel}
                      </a>
                    )}
                    <button
                      type="button"
                      onClick={() => openConnect(p)}
                      className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 cursor-pointer"
                    >
                      {existing ? "টোকেন আপডেট" : "টোকেন দিন"}
                    </button>
                    <a
                      href={meta.portalUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-50 dark:bg-blue-950/40 text-blue-700 dark:text-blue-300 border border-blue-200 dark:border-blue-800 hover:bg-blue-100 transition"
                    >
                      {meta.portalLabel}
                    </a>
                    {existing && (
                      <button
                        type="button"
                        onClick={() => void handleDisconnect(existing.id, existing.displayName)}
                        className="text-xs px-2.5 py-1.5 rounded-lg border border-red-200 dark:border-red-900 text-red-600 dark:text-red-400 cursor-pointer"
                      >
                        বিচ্ছিন্ন
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {/* Instagram & Other Social Media Direct Official Portals */}
        <div className="pt-2">
          <p className="text-[11px] font-bold text-slate-600 dark:text-neutral-300 mb-2">
            🌐 Instagram ও অন্যান্য সোশ্যাল মিডিয়ার সরাসরি অফিসিয়াল পোর্টাল
          </p>
          <div className="flex flex-wrap gap-2">
            {[
              { name: "Instagram (Meta) ↗", url: "https://developers.facebook.com/apps/" },
              { name: "Telegram (@BotFather) ↗", url: "https://t.me/BotFather" },
              { name: "LinkedIn API ↗", url: "https://www.linkedin.com/developers/apps" },
              { name: "X (Twitter) API ↗", url: "https://developer.x.com/en/portal/dashboard" },
              { name: "Pinterest API ↗", url: "https://developers.pinterest.com/apps/" },
              { name: "Threads (Meta) ↗", url: "https://developers.facebook.com/apps/" },
            ].map((item) => (
              <a
                key={item.name}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] font-semibold px-3 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 hover:border-blue-400 transition"
              >
                {item.name}
              </a>
            ))}
            <a
              href="/channels"
              className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-200"
            >
              সব চ্যানেল ইনবক্স কানেক্ট →
            </a>
          </div>
        </div>
      </div>

      {/* Connect Form Modal-like Inline Card */}
      {editingPlatform && (
        <form
          onSubmit={handleSaveChannel}
          className="rounded-2xl border-2 border-blue-500/50 bg-blue-50/40 dark:bg-blue-950/20 p-4 space-y-3"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {PLATFORM_UI[editingPlatform].icon} {PLATFORM_UI[editingPlatform].name} API সেটআপ
            </h3>
            <button
              type="button"
              onClick={() => setEditingPlatform(null)}
              className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-white cursor-pointer"
            >
              বাতিল ✕
            </button>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-neutral-300 block mb-1">
                অ্যাকাউন্টের নাম
              </label>
              <input
                required
                type="text"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                placeholder="যেমন: আমার মেইন পেজ"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              />
            </div>
            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-neutral-300 block mb-1">
                {PLATFORM_UI[editingPlatform].idLabel}
              </label>
              <input
                required
                type="text"
                value={accountId}
                onChange={(e) => setAccountId(e.target.value)}
                placeholder={PLATFORM_UI[editingPlatform].idPlaceholder}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              />
            </div>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-slate-600 dark:text-neutral-300 block mb-1">
              {PLATFORM_UI[editingPlatform].tokenLabel}
            </label>
            <input
              type="password"
              value={accessToken}
              onChange={(e) => setAccessToken(e.target.value)}
              placeholder="Access Token পেস্ট করুন..."
              className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
            />
          </div>

          {editingPlatform === "youtube" && (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-2">
              <input
                type="password"
                value={refreshToken}
                onChange={(e) => setRefreshToken(e.target.value)}
                placeholder="Refresh Token (ঐচ্ছিক)"
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
              />
              <input
                type="text"
                value={clientId}
                onChange={(e) => setClientId(e.target.value)}
                placeholder="OAuth Client ID (ঐচ্ছিক)"
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
              />
              <input
                type="password"
                value={clientSecret}
                onChange={(e) => setClientSecret(e.target.value)}
                placeholder="OAuth Client Secret (ঐচ্ছিক)"
                className="px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs font-mono"
              />
            </div>
          )}

          {editingPlatform === "whatsapp" && (
            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-neutral-300 block mb-1">
                ডিফল্ট প্রাপক ফোন নম্বর (ঐচ্ছিক)
              </label>
              <input
                type="text"
                value={defaultRecipient}
                onChange={(e) => setDefaultRecipient(e.target.value)}
                placeholder="+8801712345678"
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              />
            </div>
          )}

          {editingPlatform === "tiktok" && (
            <div>
              <label className="text-[11px] font-semibold text-slate-600 dark:text-neutral-300 block mb-1">
                ডিফল্ট প্রাইভেসি
              </label>
              <select
                value={defaultPrivacy}
                onChange={(e) => setDefaultPrivacy(e.target.value as typeof defaultPrivacy)}
                className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-xs"
              >
                <option value="SELF_ONLY">SELF_ONLY (প্রাইভেট / স্যান্ডবক্স নিরাপদ)</option>
                <option value="MUTUAL_FOLLOW_FRIENDS">MUTUAL_FOLLOW_FRIENDS</option>
                <option value="PUBLIC_TO_EVERYONE">PUBLIC_TO_EVERYONE (অডিটেড অ্যাপের জন্য)</option>
              </select>
            </div>
          )}

          <button
            type="submit"
            disabled={saving}
            className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 disabled:opacity-50 cursor-pointer"
          >
            {saving ? "সেভ হচ্ছে…" : "এনক্রিপ্ট করে সংরক্ষণ করুন"}
          </button>
        </form>
      )}

      {/* Local Folder Video Scanner & Quick Uploader */}
      <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3">
        <div>
          <h2 className="text-sm font-bold text-slate-900 dark:text-white">
            📁 লোকাল ফোল্ডার ভিডিও স্ক্যানার ও অটো-পাবলিশ
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-neutral-400">
            কম্পিউটারের যেকোনো ফোল্ডারের পথ দিন (যেমন <code>C:\Users\Arfan\Videos</code>) — সরাসরি স্ক্যান করে আপলোড করুন বা এজেন্টকে নির্দেশ দিন।
          </p>
        </div>

        <form onSubmit={handleScanFolder} className="flex flex-col sm:flex-row gap-2">
          <input
            type="text"
            value={folderPath}
            onChange={(e) => setFolderPath(e.target.value)}
            placeholder="যেমন: C:\Users\Arfan\Videos"
            className="flex-1 px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 text-xs font-mono"
          />
          <button
            type="submit"
            disabled={scanning || !folderPath.trim()}
            className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
          >
            {scanning ? "স্ক্যান হচ্ছে…" : "ফোল্ডার স্ক্যান করুন"}
          </button>
          {onSendFolderCommand && folderPath.trim() && (
            <button
              type="button"
              onClick={() =>
                onSendFolderCommand(
                  `আমার "${folderPath.trim()}" ফোল্ডারটি স্ক্যান করে সব ভিডিওর তালিকা দেখাও এবং আপলোডের জন্য প্রস্তুত করো।`
                )
              }
              className="px-3 py-2 rounded-xl bg-blue-600 text-white text-xs font-semibold hover:bg-blue-700 cursor-pointer shrink-0"
            >
              এজেন্টকে দিন
            </button>
          )}
        </form>

        {scanned.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-neutral-800">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-48 overflow-y-auto">
              {scanned.map((v) => {
                const active = selectedVideo?.fullPath === v.fullPath;
                return (
                  <button
                    key={v.fullPath}
                    type="button"
                    onClick={() => {
                      setSelectedVideo(v);
                      setVideoTitle(v.name.replace(/\.[^.]+$/, ""));
                    }}
                    className={`text-left px-3 py-2 rounded-xl border text-xs transition cursor-pointer ${
                      active
                        ? "border-blue-500 bg-blue-50 dark:bg-blue-950/40"
                        : "border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-800"
                    }`}
                  >
                    <p className="font-semibold truncate">🎬 {v.name}</p>
                    <p className="text-[10px] text-slate-500">{fmtSize(v.size)}</p>
                  </button>
                );
              })}
            </div>

            {selectedVideo && (
              <div className="space-y-2.5 pt-2 border-t border-slate-100 dark:border-neutral-800">
                <p className="text-[11px] font-semibold text-slate-700 dark:text-neutral-200 truncate">
                  নির্বাচিত ভিডিও: <span className="font-mono">{selectedVideo.fullPath}</span>
                </p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    value={videoTitle}
                    onChange={(e) => setVideoTitle(e.target.value)}
                    placeholder="ভিডিওর শিরোনাম / টাইটেল"
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                  />
                  <select
                    value={videoPrivacy}
                    onChange={(e) => setVideoPrivacy(e.target.value as typeof videoPrivacy)}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                  >
                    <option value="private">Private / Draft (নিরাপদ)</option>
                    <option value="unlisted">Unlisted</option>
                    <option value="public">Public</option>
                  </select>
                </div>
                <textarea
                  value={videoDesc}
                  onChange={(e) => setVideoDesc(e.target.value)}
                  rows={2}
                  placeholder="ক্যাপশন / বিবরণ / হ্যাশট্যাগ..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs resize-none"
                />
                <div className="flex flex-wrap items-center gap-2">
                  {(["facebook", "youtube", "whatsapp", "tiktok"] as SocialPlatform[]).map((p) => {
                    const checked = targetPlatforms.includes(p);
                    return (
                      <button
                        key={p}
                        type="button"
                        onClick={() => toggleTarget(p)}
                        className={`text-xs font-semibold px-3 py-1.5 rounded-full border cursor-pointer transition ${
                          checked
                            ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent"
                            : "bg-white dark:bg-neutral-950 border-slate-300 dark:border-neutral-700 text-slate-600 dark:text-neutral-300"
                        }`}
                      >
                        {PLATFORM_UI[p].icon} {PLATFORM_UI[p].name}
                      </button>
                    );
                  })}
                </div>
                {targetPlatforms.includes("whatsapp") && (
                  <input
                    type="text"
                    value={waRecipient}
                    onChange={(e) => setWaRecipient(e.target.value)}
                    placeholder="WhatsApp প্রাপকের নম্বর (যেমন +8801712345678, ডিফল্ট না থাকলে বাধ্যতামূলক)"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                  />
                )}
                <button
                  type="button"
                  disabled={publishing || targetPlatforms.length === 0 || !videoTitle.trim()}
                  onClick={() => void handleDirectPublish()}
                  className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  {publishing ? "API-তে আপলোড হচ্ছে…" : "🚀 নির্বাচিত প্ল্যাটফর্মে আপলোড করুন"}
                </button>
              </div>
            )}
          </div>
        )}

        {publishOutcomes.length > 0 && (
          <div className="space-y-1.5 pt-2 border-t border-slate-100 dark:border-neutral-800">
            {publishOutcomes.map((r, i) => (
              <div
                key={`${r.platform}_${i}`}
                className={`px-3 py-2 rounded-xl border text-xs flex flex-wrap items-center justify-between gap-2 ${
                  r.ok
                    ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                    : "bg-red-50 dark:bg-red-950/40 border-red-200 dark:border-red-800 text-red-800 dark:text-red-200"
                }`}
              >
                <span className="font-semibold">
                  {PLATFORM_UI[r.platform].icon} {PLATFORM_UI[r.platform].name}: {r.ok ? "আপলোড সফল" : r.status}
                </span>
                {r.postUrl ? (
                  <a href={r.postUrl} target="_blank" rel="noreferrer" className="underline font-medium">
                    লিংক খুলুন →
                  </a>
                ) : r.error ? (
                  <span className="text-[11px] opacity-90">{r.error}</span>
                ) : null}
              </div>
            ))}
          </div>
        )}

        {/* Instagram & Other Social Media Direct Official Portals */}
        <div className="pt-2">
          <p className="text-[11px] font-bold text-slate-600 dark:text-neutral-300 mb-2">
            🌐 Instagram ও অন্যান্য সোশ্যাল মিডিয়ার সরাসরি অফিসিয়াল পোর্টাল
          </p>
          <div className="flex flex-wrap gap-2">
            {[
              { name: "Instagram (Meta) ↗", url: "https://developers.facebook.com/apps/" },
              { name: "Telegram (@BotFather) ↗", url: "https://t.me/BotFather" },
              { name: "LinkedIn API ↗", url: "https://www.linkedin.com/developers/apps" },
              { name: "X (Twitter) API ↗", url: "https://developer.x.com/en/portal/dashboard" },
              { name: "Pinterest API ↗", url: "https://developers.pinterest.com/apps/" },
              { name: "Threads (Meta) ↗", url: "https://developers.facebook.com/apps/" },
            ].map((item) => (
              <a
                key={item.name}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] font-semibold px-3 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 hover:border-blue-400 transition"
              >
                {item.name}
              </a>
            ))}
            <a
              href="/channels"
              className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-200"
            >
              সব চ্যানেল ইনবক্স কানেক্ট →
            </a>
          </div>
        </div>
      </div>

      {/* Desktop Helper Auto-Watcher Card */}
      <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              🖥️ ডেস্কটপ হেল্পার (ব্যাকগ্রাউন্ড অটো-ফোল্ডার ওয়াচার)
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400">
              ব্রাউজার বন্ধ থাকলেও কম্পিউটারের ফোল্ডারে নতুন ভিডিও রাখলে অটোমেটিক্যালি Omnichat → অফিসিয়াল API-তে আপলোড করবে।
            </p>
          </div>
          <button
            type="button"
            disabled={loadingDesktopToken}
            onClick={() => void handleLoadDesktopConfig()}
            className="text-xs font-semibold px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50 cursor-pointer shrink-0"
          >
            {loadingDesktopToken ? "তৈরি হচ্ছে…" : "config.json তৈরি করুন"}
          </button>
        </div>

        <p className="text-[11px] text-slate-500 dark:text-neutral-400">
          চালানোর ধাপ: <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-neutral-800">desktop-helper/config.json</code>-এ নিচের কনফিগ সেভ করে{" "}
          <code className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-neutral-800">start-windows.bat</code> ডাবল-ক্লিক করুন। (অতিরিক্ত npm install লাগে না)
        </p>

        {desktopConfig && (
          <div className="space-y-2 pt-1">
            <pre className="p-3 rounded-xl bg-slate-950 text-emerald-300 text-[11px] font-mono overflow-x-auto max-h-52">
              {desktopConfig}
            </pre>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  void navigator.clipboard.writeText(desktopConfig);
                  setCopiedConfig(true);
                }}
                className="text-xs font-semibold px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white cursor-pointer"
              >
                {copiedConfig ? "কপি হয়েছে ✓" : "config.json কপি করুন"}
              </button>
            </div>
          </div>
        )}

        {/* Instagram & Other Social Media Direct Official Portals */}
        <div className="pt-2">
          <p className="text-[11px] font-bold text-slate-600 dark:text-neutral-300 mb-2">
            🌐 Instagram ও অন্যান্য সোশ্যাল মিডিয়ার সরাসরি অফিসিয়াল পোর্টাল
          </p>
          <div className="flex flex-wrap gap-2">
            {[
              { name: "Instagram (Meta) ↗", url: "https://developers.facebook.com/apps/" },
              { name: "Telegram (@BotFather) ↗", url: "https://t.me/BotFather" },
              { name: "LinkedIn API ↗", url: "https://www.linkedin.com/developers/apps" },
              { name: "X (Twitter) API ↗", url: "https://developer.x.com/en/portal/dashboard" },
              { name: "Pinterest API ↗", url: "https://developers.pinterest.com/apps/" },
              { name: "Threads (Meta) ↗", url: "https://developers.facebook.com/apps/" },
            ].map((item) => (
              <a
                key={item.name}
                href={item.url}
                target="_blank"
                rel="noreferrer"
                className="text-[11px] font-semibold px-3 py-1.5 rounded-lg border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-slate-700 dark:text-neutral-200 hover:border-blue-400 transition"
              >
                {item.name}
              </a>
            ))}
            <a
              href="/channels"
              className="text-[11px] font-semibold px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-200"
            >
              সব চ্যানেল ইনবক্স কানেক্ট →
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
