"use client";

import { useCallback, useEffect, useState } from "react";
import LocalExporterPanel from "./LocalExporterPanel";

interface VideoSeoPackage {
  title?: string;
  description?: string;
  tags?: string[];
  hashtags?: string[];
  hookBn?: string;
  scriptOutline?: string[];
  thumbnailIdea?: string;
  note?: string;
}

interface VideoJobRow {
  id: string;
  title: string;
  jobType: string;
  platform: string;
  aspectRatio: string;
  subtitleLang: string;
  sourceUrl: string | null;
  outputUrl: string | null;
  durationSec: number;
  status: string;
  creditCostBdt: string | number;
  scriptAndSeo: VideoSeoPackage | null;
  createdAt: string;
}

const JOB_TYPES = [
  { id: "auto_clip", label: "AI অটো-ক্লিপ (Shorts/Reels)" },
  { id: "subtitle", label: "অটো সাবটাইটেল (BN/EN)" },
  { id: "seo_package", label: "AI SEO, টাইটেল ও স্ক্রিপ্ট" },
  { id: "trim_merge", label: "ট্রিম ও মার্জ ড্রাফট" },
] as const;

const STATUS_BADGE: Record<string, string> = {
  ready_draft: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  queued: "bg-amber-100 text-amber-700 dark:bg-amber-950/50 dark:text-amber-300",
  processing: "bg-blue-100 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300",
  completed: "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300",
  failed: "bg-rose-100 text-rose-700 dark:bg-rose-950/50 dark:text-rose-300",
};

export default function VideoStudioPage() {
  const [jobs, setJobs] = useState<VideoJobRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [selectedJob, setSelectedJob] = useState<VideoJobRow | null>(null);
  const [toast, setToast] = useState("");
  const [error, setError] = useState("");

  // Local-first device video state (NEVER uploaded to server/cloud)
  const [localPreviewUrl, setLocalPreviewUrl] = useState<string | null>(null);
  const [localFileMeta, setLocalFileMeta] = useState<{
    name: string;
    sizeMb: string;
    durationSec: number;
    resolution: string;
  } | null>(null);

  // Form state
  const [title, setTitle] = useState("");
  const [topic, setTopic] = useState("");
  const [jobType, setJobType] = useState<"auto_clip" | "subtitle" | "seo_package" | "trim_merge">("auto_clip");
  const [platform, setPlatform] = useState<"youtube" | "tiktok" | "facebook" | "instagram">("youtube");
  const [aspectRatio, setAspectRatio] = useState<"9:16" | "16:9" | "1:1">("9:16");
  const [subtitleLang, setSubtitleLang] = useState<"bn" | "en" | "both" | "none">("bn");
  const [sourceUrl, setSourceUrl] = useState("");
  const [durationSec, setDurationSec] = useState("60");
  const [generateAiSeo, setGenerateAiSeo] = useState(true);

  useEffect(() => {
    return () => {
      if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);
    };
  }, [localPreviewUrl]);

  const loadJobs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch("/api/studio/video-jobs");
      if (res.ok) {
        const data = await res.json();
        const rows = (data.jobs || []) as VideoJobRow[];
        setJobs(rows);
        setSelectedJob((prev) => (prev ? rows.find((r) => r.id === prev.id) || rows[0] || null : rows[0] || null));
      } else {
        setError("ভিডিও জব লোড করা যায়নি।");
      }
    } catch {
      setError("নেটওয়ার্ক সমস্যা হয়েছে।");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void loadJobs(), 0);
    return () => window.clearTimeout(id);
  }, [loadJobs]);

  const handlePickLocalVideo = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError("");
    if (localPreviewUrl) URL.revokeObjectURL(localPreviewUrl);

    const objectUrl = URL.createObjectURL(file);
    setLocalPreviewUrl(objectUrl);
    const sizeMb = (file.size / (1024 * 1024)).toFixed(2);
    if (!title.trim()) {
      setTitle(file.name.replace(/\.[^.]+$/, "").replace(/[_-]+/g, " ").trim());
    }

    // Read duration & resolution completely locally in the browser (zero upload)
    const probe = document.createElement("video");
    probe.preload = "metadata";
    probe.src = objectUrl;
    probe.onloadedmetadata = () => {
      const dur = Math.round(probe.duration || 0);
      const resText = probe.videoWidth && probe.videoHeight ? `${probe.videoWidth}x${probe.videoHeight}` : "unknown";
      setDurationSec(String(dur));
      setLocalFileMeta({ name: file.name, sizeMb, durationSec: dur, resolution: resText });
      setToast(`📁 "${file.name}" লোকাল ডিভাইস থেকেই লোড হয়েছে (${sizeMb} MB, ${dur}s) — সার্ভারে কিছু আপলোড হয়নি!`);
    };
    probe.onerror = () => {
      setLocalFileMeta({ name: file.name, sizeMb, durationSec: 0, resolution: "unknown" });
      setToast(`📁 "${file.name}" লোকাল ফাইল নির্বাচিত হয়েছে (${sizeMb} MB) — সার্ভারে কিছু আপলোড হয়নি!`);
    };
  };

  const downloadLocalDraft = (job: VideoJobRow) => {
    const payload = {
      id: job.id,
      title: job.title,
      jobType: job.jobType,
      platform: job.platform,
      aspectRatio: job.aspectRatio,
      subtitleLang: job.subtitleLang,
      durationSec: job.durationSec,
      localSourceFile: localFileMeta?.name || null,
      scriptAndSeo: job.scriptAndSeo || {},
      storageMode: "local-first-zero-cloud",
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${job.title.replace(/[^a-z0-9\u0980-\u09FF]+/gi, "-").slice(0, 40) || "video-job"}-seo.json`;
    a.click();
    URL.revokeObjectURL(url);
    setToast("💾 SEO/স্ক্রিপ্ট ফাইল সরাসরি আপনার লোকাল ডিভাইসে সেভ হয়েছে!");
  };

  const createJob = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreating(true);
    setError("");
    setToast("");
    try {
      const res = await fetch("/api/studio/video-jobs", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          topic: topic || title,
          jobType,
          platform,
          aspectRatio,
          subtitleLang,
          sourceUrl: sourceUrl.trim(),
          durationSec: Number(durationSec) || 0,
          generateAiSeo,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "জব তৈরি করা যায়নি।");
      } else {
        setTitle("");
        setTopic("");
        setSourceUrl("");
        setToast("✅ ভিডিও স্টুডিও জব ও AI SEO/স্ক্রিপ্ট তৈরি হয়েছে!");
        await loadJobs();
        if (data.job) setSelectedJob(data.job as VideoJobRow);
      }
    } catch {
      setError("নেটওয়ার্ক সমস্যা হয়েছে।");
    } finally {
      setCreating(false);
    }
  };

  const deleteJob = async (id: string) => {
    const res = await fetch(`/api/studio/video-jobs?id=${encodeURIComponent(id)}`, { method: "DELETE" });
    if (res.ok) {
      setToast("🗑️ ভিডিও জব মুছে ফেলা হয়েছে।");
      await loadJobs();
    } else {
      const data = await res.json().catch(() => ({}));
      setError(data.error || "মুছে ফেলা যায়নি (শুধু owner/admin মুছতে পারবেন)।");
    }
  };

  const copyText = async (txt: string, label: string) => {
    try {
      await navigator.clipboard.writeText(txt);
      setToast(`📋 ${label} কপি হয়েছে!`);
    } catch {
      setError("ক্লিপবোর্ডে কপি করা যায়নি।");
    }
  };

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
            🎬 AI ভিডিও ও YouTube স্টুডিও
          </h1>
          <p className="text-xs text-neutral-500 mt-1">
            Shorts/Reels ৯:১৬ অটো-ক্লিপ জব, বাংলা/ইংরেজি সাবটাইটেল প্ল্যান, AI SEO টাইটেল-ট্যাগ-স্ক্রিপ্ট এবং ব্রাউজার ভিডিও প্রিভিউ।
          </p>
        </div>
        <div className="text-[11px] px-3 py-1.5 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/30 text-emerald-800 dark:text-emerald-200 max-w-md">
          💻/📱 <strong>লোকাল-ফার্স্ট (Zero-Cloud):</strong> কোনো সার্ভারে বা ক্লাউডে ভিডিও রাখা হবে না। ভিডিও আপনার <strong>কম্পিউটার বা মোবাইলের ফাইলেই</strong> থাকবে — এখান থেকে এজেন্ট শুধু ফাইলের তথ্য ও টপিক পড়ে SEO, স্ক্রিপ্ট ও এডিট প্ল্যান তৈরি করে সরাসরি আপনার লোকাল ডিভাইসেই সেভ করবে।
        </div>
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

      {/* Real Local-First MP4 Trim & Subtitle Exporter (Browser/Mobile + Local PC FFmpeg) */}
      <LocalExporterPanel
        localPreviewUrl={localPreviewUrl}
        localFileName={localFileMeta?.name || null}
        localDurationSec={localFileMeta?.durationSec || Number(durationSec) || 0}
        aiScriptLines={
          Array.isArray(selectedJob?.scriptAndSeo?.scriptOutline)
            ? selectedJob.scriptAndSeo.scriptOutline
            : []
        }
        onPickLocalFile={handlePickLocalVideo}
        onNotify={(msg) => setToast(msg)}
        onError={(msg) => setError(msg)}
      />

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        {/* Create Job Form */}
        <form
          onSubmit={createJob}
          className="lg:col-span-5 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 text-xs h-fit"
        >
          <h2 className="font-bold text-sm text-neutral-900 dark:text-neutral-100">নতুন ভিডিও / SEO জব তৈরি করুন</h2>

          <div>
            <label className="block font-semibold mb-1">ভিডিও শিরোনাম *</label>
            <input
              required
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="যেমন: ঈদের পাঞ্জাবি কালেকশন ২০২৬ রিভিউ"
              className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
            />
          </div>

          <div>
            <label className="block font-semibold mb-1">টপিক / পণ্যের বিবরণ (AI স্ক্রিপ্টের জন্য)</label>
            <textarea
              rows={2}
              value={topic}
              onChange={(e) => setTopic(e.target.value)}
              placeholder="ভিডিওতে কী দেখানো হবে বা কোন অফার হাইলাইট করতে চান..."
              className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
            />
          </div>

          <div className="grid grid-cols-2 gap-2">
            <div>
              <label className="block font-semibold mb-1">জব টাইপ</label>
              <select
                value={jobType}
                onChange={(e) => setJobType(e.target.value as typeof jobType)}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
              >
                {JOB_TYPES.map((jt) => (
                  <option key={jt.id} value={jt.id}>{jt.label}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">প্ল্যাটফর্ম</label>
              <select
                value={platform}
                onChange={(e) => setPlatform(e.target.value as typeof platform)}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
              >
                <option value="youtube">YouTube / Shorts</option>
                <option value="tiktok">TikTok</option>
                <option value="facebook">Facebook Reels</option>
                <option value="instagram">Instagram Reels</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2">
            <div>
              <label className="block font-semibold mb-1">রেশিও</label>
              <select
                value={aspectRatio}
                onChange={(e) => setAspectRatio(e.target.value as typeof aspectRatio)}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
              >
                <option value="9:16">9:16 (Short)</option>
                <option value="16:9">16:9 (Wide)</option>
                <option value="1:1">1:1 (Square)</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">সাবটাইটেল</label>
              <select
                value={subtitleLang}
                onChange={(e) => setSubtitleLang(e.target.value as typeof subtitleLang)}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
              >
                <option value="bn">বাংলা</option>
                <option value="en">English</option>
                <option value="both">বাংলা + EN</option>
                <option value="none">দরকার নেই</option>
              </select>
            </div>
            <div>
              <label className="block font-semibold mb-1">দৈর্ঘ্য (সে.)</label>
              <input
                type="number"
                min={0}
                max={14400}
                value={durationSec}
                onChange={(e) => setDurationSec(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
              />
            </div>
          </div>

          <div className="space-y-2 rounded-xl border border-dashed border-emerald-300 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 p-3">
            <label className="block font-semibold text-emerald-800 dark:text-emerald-200">
              📁 লোকাল ভিডিও ফাইল বাছুন (সার্ভারে আপলোড হবে না)
            </label>
            <label className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white cursor-pointer font-semibold">
              <input type="file" accept="video/*" onChange={handlePickLocalVideo} className="hidden" />
              কম্পিউটার / মোবাইল থেকে ভিডিও বাছুন
            </label>
            {localFileMeta && (
              <p className="text-[11px] text-emerald-700 dark:text-emerald-300">
                ✅ <strong>{localFileMeta.name}</strong> • {localFileMeta.sizeMb} MB • {localFileMeta.durationSec}s • {localFileMeta.resolution} (১০০% লোকাল)
              </p>
            )}
            <details className="text-[11px] text-neutral-500">
              <summary className="cursor-pointer font-medium">ঐচ্ছিক: আগে থেকেই কোনো ভিডিও লিংক থাকলে দিন</summary>
              <input
                type="url"
                value={sourceUrl}
                onChange={(e) => setSourceUrl(e.target.value)}
                placeholder="https://..."
                className="mt-1.5 w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 p-2"
              />
            </details>
          </div>

          <label className="flex items-center gap-2 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={generateAiSeo}
              onChange={(e) => setGenerateAiSeo(e.target.checked)}
              className="rounded"
            />
            <span>AI দিয়ে স্বয়ংক্রিয়ভাবে টাইটেল, হুক, স্ক্রিপ্ট, ট্যাগ ও হ্যাশট্যাগ তৈরি করুন</span>
          </label>

          <button
            type="submit"
            disabled={creating}
            className="w-full py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer"
          >
            {creating ? "জব ও AI স্ক্রিপ্ট তৈরি হচ্ছে…" : "✨ ভিডিও স্টুডিও জব তৈরি করুন"}
          </button>
        </form>

        {/* Preview + Job List */}
        <div className="lg:col-span-7 space-y-4">
          {selectedJob && (
            <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-neutral-100 dark:border-neutral-800 pb-2">
                <div>
                  <h3 className="font-bold text-sm">{selectedJob.title}</h3>
                  <p className="text-neutral-500">
                    {selectedJob.platform.toUpperCase()} • {selectedJob.aspectRatio} • সাবটাইটেল: {selectedJob.subtitleLang}
                  </p>
                </div>
                <span className={`px-2.5 py-1 rounded-full font-bold text-[10px] ${STATUS_BADGE[selectedJob.status] || "bg-neutral-100 text-neutral-600"}`}>
                  {selectedJob.status}
                </span>
              </div>

              {(localPreviewUrl || selectedJob.outputUrl || selectedJob.sourceUrl) ? (
                <div className="space-y-1">
                  <div className="rounded-xl overflow-hidden bg-black flex justify-center">
                    <video
                      controls
                      src={localPreviewUrl || selectedJob.outputUrl || selectedJob.sourceUrl || ""}
                      className={selectedJob.aspectRatio === "9:16" ? "max-h-72 w-auto" : "w-full max-h-64"}
                    />
                  </div>
                  {localPreviewUrl && (
                    <p className="text-[11px] text-emerald-600">
                      🔒 লোকাল ডিভাইস থেকেই সরাসরি প্লে হচ্ছে — কোনো সার্ভারে বা ক্লাউডে ফাইল যায়নি।
                    </p>
                  )}
                </div>
              ) : (
                <div className="rounded-xl border border-dashed border-neutral-300 dark:border-neutral-700 p-6 text-center text-neutral-500">
                  কোনো লোকাল ভিডিও বাছাই করা হয়নি — এটি AI স্ক্রিপ্ট ও SEO ড্রাফট হিসেবে সংরক্ষিত। বাম পাশ থেকে লোকাল ভিডিও বাছলে সরাসরি প্রিভিউ দেখাবে।
                </div>
              )}

              {selectedJob.scriptAndSeo && (
                <div className="space-y-2 bg-neutral-50 dark:bg-neutral-800/60 rounded-xl p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-bold">AI SEO ও স্ক্রিপ্ট প্যাকেজ</span>
                    <div className="flex items-center gap-3">
                      <button
                        type="button"
                        onClick={() => downloadLocalDraft(selectedJob)}
                        className="text-emerald-600 font-semibold cursor-pointer"
                      >
                        💾 লোকালে সেভ করুন (.json)
                      </button>
                      <button
                        type="button"
                        onClick={() => copyText(JSON.stringify(selectedJob.scriptAndSeo, null, 2), "SEO JSON")}
                        className="text-blue-600 font-semibold cursor-pointer"
                      >
                        কপি করুন
                      </button>
                    </div>
                  </div>
                  {selectedJob.scriptAndSeo.note ? (
                    <p className="text-amber-700 dark:text-amber-300">{selectedJob.scriptAndSeo.note}</p>
                  ) : (
                    <>
                      {selectedJob.scriptAndSeo.title && (
                        <p><strong>টাইটেল:</strong> {selectedJob.scriptAndSeo.title}</p>
                      )}
                      {selectedJob.scriptAndSeo.hookBn && (
                        <p><strong>হুক (প্রথম ৩ সে.):</strong> {selectedJob.scriptAndSeo.hookBn}</p>
                      )}
                      {selectedJob.scriptAndSeo.description && (
                        <p className="whitespace-pre-wrap"><strong>ডিসক্রিপশন:</strong> {selectedJob.scriptAndSeo.description}</p>
                      )}
                      {Array.isArray(selectedJob.scriptAndSeo.scriptOutline) && selectedJob.scriptAndSeo.scriptOutline.length > 0 && (
                        <div>
                          <strong>স্ক্রিপ্ট আউটলাইন:</strong>
                          <ul className="list-disc pl-5 mt-1 space-y-0.5">
                            {selectedJob.scriptAndSeo.scriptOutline.map((line, idx) => (
                              <li key={idx}>{line}</li>
                            ))}
                          </ul>
                        </div>
                      )}
                      {Array.isArray(selectedJob.scriptAndSeo.hashtags) && selectedJob.scriptAndSeo.hashtags.length > 0 && (
                        <p className="text-blue-600 dark:text-blue-400">
                          {selectedJob.scriptAndSeo.hashtags.join(" ")}
                        </p>
                      )}
                      {selectedJob.scriptAndSeo.title === undefined && selectedJob.scriptAndSeo.description === undefined && (
                        <pre className="whitespace-pre-wrap text-[11px] overflow-x-auto">
                          {JSON.stringify(selectedJob.scriptAndSeo, null, 2)}
                        </pre>
                      )}
                    </>
                  )}
                </div>
              )}
            </div>
          )}

          <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2 text-xs">
            <h2 className="font-bold text-sm">ভিডিও জব তালিকা ({jobs.length})</h2>
            {loading ? (
              <p className="text-neutral-500 py-4">লোড হচ্ছে…</p>
            ) : jobs.length === 0 ? (
              <p className="text-neutral-500 py-4">এখনো কোনো ভিডিও জব নেই। বাম পাশ থেকে প্রথম জব তৈরি করুন।</p>
            ) : (
              <div className="space-y-2">
                {jobs.map((job) => (
                  <div
                    key={job.id}
                    onClick={() => setSelectedJob(job)}
                    className={`rounded-xl border p-3 flex items-center justify-between gap-2 cursor-pointer transition ${
                      selectedJob?.id === job.id
                        ? "border-blue-600 bg-blue-50/50 dark:bg-blue-950/30"
                        : "border-neutral-200 dark:border-neutral-800 hover:border-neutral-300"
                    }`}
                  >
                    <div className="min-w-0">
                      <p className="font-bold truncate">{job.title}</p>
                      <p className="text-[11px] text-neutral-500">
                        {job.jobType} • {job.platform} • {job.aspectRatio} • {job.durationSec}s
                      </p>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${STATUS_BADGE[job.status] || "bg-neutral-100"}`}>
                        {job.status}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          void deleteJob(job.id);
                        }}
                        className="px-2 py-1 rounded-lg bg-rose-50 dark:bg-rose-950/40 text-rose-600 font-semibold cursor-pointer"
                      >
                        মুছুন
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
