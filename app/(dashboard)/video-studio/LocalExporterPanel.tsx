"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { buildSubtitleCues, cuesToSrt, formatShortTime, type SubtitleCue } from "@/lib/video/subtitle-utils";

interface LocalExporterPanelProps {
  localPreviewUrl: string | null;
  localFileName: string | null;
  localDurationSec: number;
  aiScriptLines: string[];
  onPickLocalFile: (e: React.ChangeEvent<HTMLInputElement>) => void;
  onNotify: (msg: string) => void;
  onError: (msg: string) => void;
}

interface ScannedFile {
  name: string;
  fullPath: string;
  size: number;
}

interface FfmpegResult {
  filePath: string;
  fileName: string;
  subtitlePath?: string;
  subtitleName?: string;
  summary: string;
}

type AspectChoice = "original" | "shorts_9_16" | "youtube_16_9" | "square_1_1";

const MIME_CANDIDATES = [
  { mime: "video/mp4;codecs=avc1.42E01E,mp4a.40.2", ext: "mp4" },
  { mime: "video/mp4", ext: "mp4" },
  { mime: "video/webm;codecs=vp9,opus", ext: "webm" },
  { mime: "video/webm;codecs=vp8,opus", ext: "webm" },
  { mime: "video/webm", ext: "webm" },
];

function pickRecorderMime(): { mime: string; ext: string } {
  if (typeof MediaRecorder === "undefined") return { mime: "video/webm", ext: "webm" };
  for (const c of MIME_CANDIDATES) {
    if (MediaRecorder.isTypeSupported(c.mime)) return c;
  }
  return { mime: "", ext: "webm" };
}

function wrapLines(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string[] {
  const words = text.split(/\s+/).filter(Boolean);
  const out: string[] = [];
  let line = "";
  for (const w of words) {
    const test = line ? `${line} ${w}` : w;
    if (ctx.measureText(test).width > maxWidth && line) {
      out.push(line);
      line = w;
    } else {
      line = test;
    }
  }
  if (line) out.push(line);
  return out;
}

function drawFrameWithSubtitle(
  ctx: CanvasRenderingContext2D,
  video: HTMLVideoElement,
  canvasW: number,
  canvasH: number,
  activeCue: SubtitleCue | null
) {
  ctx.fillStyle = "#000000";
  ctx.fillRect(0, 0, canvasW, canvasH);

  const vw = video.videoWidth || canvasW;
  const vh = video.videoHeight || canvasH;
  const scale = Math.min(canvasW / vw, canvasH / vh);
  const dw = vw * scale;
  const dh = vh * scale;
  const dx = (canvasW - dw) / 2;
  const dy = (canvasH - dh) / 2;
  ctx.drawImage(video, dx, dy, dw, dh);

  if (activeCue && activeCue.text.trim()) {
    const fontSize = Math.max(18, Math.round(canvasH * 0.042));
    ctx.font = `700 ${fontSize}px "Noto Sans Bengali", "Nirmala UI", system-ui, sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";

    const maxTextW = canvasW * 0.84;
    const rawLines = activeCue.text.split("\n");
    const wrapped: string[] = [];
    for (const rl of rawLines) {
      wrapped.push(...wrapLines(ctx, rl, maxTextW));
    }
    const lineH = fontSize * 1.38;
    const boxH = wrapped.length * lineH + fontSize * 0.8;
    const widest = wrapped.reduce((mx, l) => Math.max(mx, ctx.measureText(l).width), 120);
    const boxW = Math.min(canvasW * 0.92, widest + fontSize * 1.4);
    const boxX = (canvasW - boxW) / 2;
    const boxY = canvasH - boxH - Math.round(canvasH * 0.06);

    ctx.fillStyle = "rgba(0, 0, 0, 0.72)";
    ctx.beginPath();
    ctx.roundRect(boxX, boxY, boxW, boxH, 12);
    ctx.fill();

    ctx.fillStyle = "#FFFFFF";
    wrapped.forEach((line, idx) => {
      const ly = boxY + fontSize * 0.4 + lineH * idx + lineH / 2;
      ctx.fillText(line, canvasW / 2, ly);
    });
  }
}

export default function LocalExporterPanel({
  localPreviewUrl,
  localFileName,
  localDurationSec,
  aiScriptLines,
  onPickLocalFile,
  onNotify,
  onError,
}: LocalExporterPanelProps) {
  const [engine, setEngine] = useState<"browser" | "ffmpeg">("browser");

  // Shared Trim & Subtitle fields
  const [startSec, setStartSec] = useState("0");
  const [endSec, setEndSec] = useState("15");
  const [aspect, setAspect] = useState<AspectChoice>("shorts_9_16");
  const [subtitleText, setSubtitleText] = useState("");

  // Browser/Mobile MediaRecorder state
  const [exporting, setExporting] = useState(false);
  const [progressPct, setProgressPct] = useState(0);
  const [exportedUrl, setExportedUrl] = useState<string | null>(null);
  const [exportedExt, setExportedExt] = useState("mp4");
  const exportVideoRef = useRef<HTMLVideoElement | null>(null);
  const exportCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const stopFlagRef = useRef(false);

  // Local PC FFmpeg state
  const [ffmpegAvailable, setFfmpegAvailable] = useState<boolean | null>(null);
  const [scanFolder, setScanFolder] = useState("");
  const [scannedFiles, setScannedFiles] = useState<ScannedFile[]>([]);
  const [localAbsPath, setLocalAbsPath] = useState("");
  const [scanning, setScanning] = useState(false);
  const [runningFfmpeg, setRunningFfmpeg] = useState(false);
  const [ffmpegResult, setFfmpegResult] = useState<FfmpegResult | null>(null);

  const checkFfmpeg = useCallback(async () => {
    try {
      const res = await fetch("/api/agent-studio/media-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "status" }),
      });
      if (res.ok) {
        const d = await res.json();
        setFfmpegAvailable(Boolean(d.ffmpegAvailable));
      } else {
        setFfmpegAvailable(false);
      }
    } catch {
      setFfmpegAvailable(false);
    }
  }, []);

  useEffect(() => {
    const id = window.setTimeout(() => void checkFfmpeg(), 0);
    return () => window.clearTimeout(id);
  }, [checkFfmpeg]);

  useEffect(() => {
    return () => {
      if (exportedUrl) URL.revokeObjectURL(exportedUrl);
    };
  }, [exportedUrl]);

  const effectiveEnd = (() => {
    const s = Math.max(0, Number(startSec) || 0);
    const e = Number(endSec);
    if (Number.isFinite(e) && e > s) return localDurationSec > 0 ? Math.min(e, localDurationSec) : e;
    return localDurationSec > s ? Math.min(s + 30, localDurationSec) : s + 15;
  })();

  const trimDuration = Math.max(1, effectiveEnd - Math.max(0, Number(startSec) || 0));

  const fillFromAiScript = () => {
    if (aiScriptLines.length === 0) {
      onError("নির্বাচিত ভিডিও জবে কোনো AI স্ক্রিপ্ট লাইন পাওয়া যায়নি।");
      return;
    }
    setSubtitleText(aiScriptLines.join("\n"));
    onNotify("✨ AI স্ক্রিপ্টের লাইনগুলো সাবটাইটেলে বসানো হয়েছে!");
  };

  const downloadSrtNow = () => {
    const cues = buildSubtitleCues(subtitleText, trimDuration);
    if (cues.length === 0) {
      onError("ডাউনলোড করার জন্য আগে সাবটাইটেল লাইন লিখুন।");
      return;
    }
    const blob = new Blob([cuesToSrt(cues)], { type: "application/x-subrip;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    const base = (localFileName || "omnichat-video").replace(/\.[^.]+$/, "");
    a.download = `${base}.srt`;
    a.click();
    URL.revokeObjectURL(url);
    onNotify("💾 .srt সাবটাইটেল ফাইল আপনার ডিভাইসে ডাউনলোড হয়েছে!");
  };

  const runBrowserExport = async () => {
    if (!localPreviewUrl) {
      onError("প্রথমে কম্পিউটার বা মোবাইল থেকে একটি লোকাল ভিডিও বাছুন।");
      return;
    }
    const video = exportVideoRef.current;
    const canvas = exportCanvasRef.current;
    if (!video || !canvas) return;

    const start = Math.max(0, Number(startSec) || 0);
    const end = effectiveEnd;
    const duration = Math.max(1, end - start);

    setExporting(true);
    setProgressPct(0);
    stopFlagRef.current = false;
    onError("");
    if (exportedUrl) {
      URL.revokeObjectURL(exportedUrl);
      setExportedUrl(null);
    }

    try {
      video.src = localPreviewUrl;
      video.muted = false;
      await new Promise<void>((resolve, reject) => {
        video.onloadedmetadata = () => resolve();
        video.onerror = () => reject(new Error("ভিডিও ফাইল পড়া যায়নি।"));
      });

      const vw = video.videoWidth || 720;
      const vh = video.videoHeight || 1280;
      let cw = vw;
      let ch = vh;
      if (aspect === "shorts_9_16") {
        cw = 720;
        ch = 1280;
      } else if (aspect === "youtube_16_9") {
        cw = 1280;
        ch = 720;
      } else if (aspect === "square_1_1") {
        cw = 720;
        ch = 720;
      }
      canvas.width = cw;
      canvas.height = ch;

      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas context তৈরি করা যায়নি।");

      const cues = buildSubtitleCues(subtitleText, duration);
      const { mime, ext } = pickRecorderMime();
      setExportedExt(ext);

      const canvasStream = canvas.captureStream(30);
      // Merge original video audio track when browser supports captureStream on video element
      const videoWithCapture = video as HTMLVideoElement & {
        captureStream?: () => MediaStream;
        mozCaptureStream?: () => MediaStream;
      };
      const vStream = videoWithCapture.captureStream?.() || videoWithCapture.mozCaptureStream?.();
      if (vStream) {
        for (const track of vStream.getAudioTracks()) {
          canvasStream.addTrack(track);
        }
      }

      const recorder = mime
        ? new MediaRecorder(canvasStream, { mimeType: mime, videoBitsPerSecond: 2_500_000 })
        : new MediaRecorder(canvasStream);

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      const donePromise = new Promise<Blob>((resolve) => {
        recorder.onstop = () => {
          resolve(new Blob(chunks, { type: mime || "video/webm" }));
        };
      });

      video.currentTime = Math.min(start, Math.max(0, (video.duration || end) - 0.1));
      await new Promise<void>((resolve) => {
        video.onseeked = () => resolve();
      });

      recorder.start(250);
      await video.play();

      const drawLoop = () => {
        const elapsed = Math.max(0, video.currentTime - start);
        const activeCue = cues.find((c) => elapsed >= c.startSec && elapsed <= c.endSec) || null;
        drawFrameWithSubtitle(ctx, video, cw, ch, activeCue);
        const pct = Math.min(100, Math.round((elapsed / duration) * 100));
        setProgressPct(pct);

        if (stopFlagRef.current || video.ended || video.currentTime >= end) {
          video.pause();
          if (recorder.state !== "inactive") recorder.stop();
          return;
        }
        requestAnimationFrame(drawLoop);
      };
      requestAnimationFrame(drawLoop);

      const blob = await donePromise;
      const outUrl = URL.createObjectURL(blob);
      setExportedUrl(outUrl);
      setProgressPct(100);
      onNotify(`✅ ভিডিও তৈরি সম্পন্ন (.${ext}, ${(blob.size / (1024 * 1024)).toFixed(2)} MB) — সার্ভারে কিছু আপলোড হয়নি!`);
    } catch (err) {
      onError(err instanceof Error ? err.message : "ব্রাউজার এক্সপোর্ট ব্যর্থ হয়েছে।");
    } finally {
      setExporting(false);
    }
  };

  const scanLocalDirectory = async () => {
    if (!scanFolder.trim()) {
      onError("লোকাল ফোল্ডার পথ দিন (যেমন C:\\Users\\Arfan\\Videos)।");
      return;
    }
    setScanning(true);
    onError("");
    try {
      const res = await fetch("/api/agent-studio/local-scan", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ folderPath: scanFolder.trim(), filter: "video", limit: 40 }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.message || data.error || "ফোল্ডার স্ক্যান করা যায়নি।");
      } else {
        setScannedFiles((data.files || []) as ScannedFile[]);
        onNotify(`📂 ${(data.files || []).length}টি লোকাল ভিডিও ফাইল পাওয়া গেছে!`);
      }
    } catch {
      onError("লোকাল স্ক্যানে নেটওয়ার্ক সমস্যা হয়েছে।");
    } finally {
      setScanning(false);
    }
  };

  const runLocalFfmpegExport = async () => {
    if (!localAbsPath.trim()) {
      onError("একটি লোকাল ভিডিও ফাইলের পথ নির্বাচন করুন বা লিখুন।");
      return;
    }
    setRunningFfmpeg(true);
    setFfmpegResult(null);
    onError("");
    try {
      const res = await fetch("/api/agent-studio/media-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "video_edit",
          sourceType: "local",
          filePath: localAbsPath.trim(),
          operation: "trim_subtitle",
          startTime: startSec.trim() || "0",
          endTime: endSec.trim() || undefined,
          preset: aspect === "original" ? undefined : aspect,
          subtitleText: subtitleText.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onError(data.message || data.error || "লোকাল FFmpeg এক্সপোর্ট ব্যর্থ হয়েছে।");
      } else {
        setFfmpegResult({
          filePath: data.file.path,
          fileName: data.file.name,
          subtitlePath: data.subtitleFile?.path,
          subtitleName: data.subtitleFile?.name,
          summary: data.summary,
        });
        onNotify(`✅ ${data.summary}`);
      }
    } catch {
      onError("FFmpeg এক্সপোর্টে সমস্যা হয়েছে।");
    } finally {
      setRunningFfmpeg(false);
    }
  };

  const triggerDownload = (url: string, filename: string) => {
    const a = document.createElement("a");
    a.href = url;
    a.download = filename;
    a.click();
  };

  return (
    <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900 bg-white dark:bg-neutral-900 p-4 space-y-4 text-xs">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h2 className="font-bold text-sm text-neutral-900 dark:text-neutral-100">
            ✂️ সরাসরি লোকাল ট্রিম ও সাবটাইটেল এক্সপোর্টার (Zero-Cloud)
          </h2>
          <p className="text-[11px] text-neutral-500">
            মোবাইল বা কম্পিউটার—ভিডিও কেটে বাংলা/ইংরেজি সাবটাইটেলসহ সরাসরি ডিভাইসেই সেভ করুন।
          </p>
        </div>
        <div className="flex items-center gap-1.5 bg-neutral-100 dark:bg-neutral-800 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => setEngine("browser")}
            className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
              engine === "browser" ? "bg-emerald-600 text-white" : "text-neutral-600 dark:text-neutral-300"
            }`}
          >
            📱/💻 ব্রাউজার/মোবাইল
          </button>
          <button
            type="button"
            onClick={() => setEngine("ffmpeg")}
            className={`px-3 py-1.5 rounded-lg font-bold cursor-pointer ${
              engine === "ffmpeg" ? "bg-blue-600 text-white" : "text-neutral-600 dark:text-neutral-300"
            }`}
          >
            🖥️ লোকাল FFmpeg (MP4)
          </button>
        </div>
      </div>

      {/* Shared Trim & Subtitle Controls */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
        <div>
          <label className="block font-semibold mb-1">শুরু (সেকেন্ড)</label>
          <input
            type="number"
            min={0}
            step="0.5"
            value={startSec}
            onChange={(e) => setStartSec(e.target.value)}
            className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
          />
        </div>
        <div>
          <label className="block font-semibold mb-1">
            শেষ (সে.) {localDurationSec > 0 ? `/ ${localDurationSec}s` : ""}
          </label>
          <input
            type="number"
            min={1}
            step="0.5"
            value={endSec}
            onChange={(e) => setEndSec(e.target.value)}
            className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
          />
        </div>
        <div>
          <label className="block font-semibold mb-1">আউটপুট সাইজ</label>
          <select
            value={aspect}
            onChange={(e) => setAspect(e.target.value as AspectChoice)}
            className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
          >
            <option value="shorts_9_16">9:16 (Reels/Shorts)</option>
            <option value="youtube_16_9">16:9 (YouTube)</option>
            <option value="square_1_1">1:1 (Square)</option>
            <option value="original">অরিজিনাল সাইজ</option>
          </select>
        </div>
        <div className="flex flex-col justify-end">
          <div className="rounded-xl bg-neutral-100 dark:bg-neutral-800 p-2 text-center font-bold">
            দৈর্ঘ্য: {formatShortTime(trimDuration)} ({trimDuration.toFixed(1)}s)
          </div>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <label className="font-semibold">বাংলা / English সাবটাইটেল (প্রতি লাইন অটো-টাইম হবে, অথবা .SRT পেস্ট করুন)</label>
          <div className="flex items-center gap-2">
            {aiScriptLines.length > 0 && (
              <button
                type="button"
                onClick={fillFromAiScript}
                className="text-blue-600 font-semibold cursor-pointer"
              >
                ✨ AI স্ক্রিপ্ট থেকে আনুন
              </button>
            )}
            <button
              type="button"
              onClick={downloadSrtNow}
              className="text-emerald-600 font-semibold cursor-pointer"
            >
              💾 .SRT ডাউনলোড
            </button>
          </div>
        </div>
        <textarea
          rows={3}
          value={subtitleText}
          onChange={(e) => setSubtitleText(e.target.value)}
          placeholder={"আসসালামু আলাইকুম, আমাদের নতুন ঈদ কালেকশন দেখে নিন!\nঅর্ডার করতে ইনবক্স করুন বা লিংকে ক্লিক করুন।"}
          className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
        />
      </div>

      {engine === "browser" ? (
        <div className="space-y-3 border-t border-neutral-100 dark:border-neutral-800 pt-3">
          {!localPreviewUrl && (
            <label className="inline-flex items-center gap-2 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer">
              <input type="file" accept="video/*" onChange={onPickLocalFile} className="hidden" />
              📁 কম্পিউটার / মোবাইল থেকে ভিডিও বাছুন
            </label>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={exporting || !localPreviewUrl}
              onClick={() => void runBrowserExport()}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold disabled:opacity-50 cursor-pointer"
            >
              {exporting ? `এক্সপোর্ট হচ্ছে… ${progressPct}%` : "🎬 ট্রিম ও সাবটাইটেলসহ এক্সপোর্ট করুন"}
            </button>
            {exporting && (
              <button
                type="button"
                onClick={() => {
                  stopFlagRef.current = true;
                }}
                className="px-3 py-2 rounded-xl bg-rose-600 text-white font-bold cursor-pointer"
              >
                থামান
              </button>
            )}
            <span className="text-[11px] text-neutral-500">
              সার্ভারে ১ বাইটও আপলোড হয় না — ব্রাউজার সাপোর্ট করলে <code>.mp4</code>, নাহলে <code>.webm</code> + <code>.srt</code> সেভ হবে।
            </span>
          </div>

          {exporting && (
            <div className="w-full bg-neutral-200 dark:bg-neutral-800 rounded-full h-2.5 overflow-hidden">
              <div
                className="bg-emerald-600 h-2.5 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          )}

          {/* Hidden render elements */}
          <video ref={exportVideoRef} className="hidden" playsInline crossOrigin="anonymous" />
          <canvas ref={exportCanvasRef} className={exporting ? "max-h-60 mx-auto rounded-xl border border-neutral-300" : "hidden"} />

          {exportedUrl && (
            <div className="rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50/50 dark:bg-emerald-950/20 p-3 space-y-2">
              <video controls src={exportedUrl} className="w-full max-h-64 rounded-lg bg-black" />
              <button
                type="button"
                onClick={() =>
                  triggerDownload(
                    exportedUrl,
                    `${(localFileName || "edited").replace(/\.[^.]+$/, "")}-trimmed.${exportedExt}`
                  )
                }
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white font-bold cursor-pointer"
              >
                ⬇️ ডিভাইসে সেভ করুন (.{exportedExt})
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-3 border-t border-neutral-100 dark:border-neutral-800 pt-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className={`px-2.5 py-1 rounded-full text-[11px] font-bold ${
              ffmpegAvailable
                ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300"
                : "bg-amber-100 text-amber-800 dark:bg-amber-950/50 dark:text-amber-200"
            }`}>
              {ffmpegAvailable === null
                ? "FFmpeg চেক হচ্ছে…"
                : ffmpegAvailable
                ? "✅ লোকাল PC FFmpeg রেডি (আসল H.264 .mp4 + সাবটাইটেল বার্ন)"
                : "ℹ️ এই হোস্টে FFmpeg নেই — ব্রাউজার/মোবাইল ট্যাব ব্যবহার করুন অথবা localhost-এ চালান"}
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              value={scanFolder}
              onChange={(e) => setScanFolder(e.target.value)}
              placeholder="ফোল্ডার স্ক্যান করুন (যেমন: C:\Users\Arfan\Videos)"
              className="flex-1 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
            />
            <button
              type="button"
              disabled={scanning || !ffmpegAvailable}
              onClick={() => void scanLocalDirectory()}
              className="px-3 py-2 rounded-xl bg-neutral-800 text-white font-bold disabled:opacity-50 cursor-pointer"
            >
              {scanning ? "স্ক্যান হচ্ছে…" : "📂 ফোল্ডার স্ক্যান"}
            </button>
          </div>

          {scannedFiles.length > 0 && (
            <div className="flex flex-wrap gap-1.5 max-h-28 overflow-y-auto">
              {scannedFiles.map((f) => (
                <button
                  key={f.fullPath}
                  type="button"
                  onClick={() => setLocalAbsPath(f.fullPath)}
                  className={`px-2.5 py-1 rounded-lg border text-[11px] cursor-pointer ${
                    localAbsPath === f.fullPath
                      ? "bg-blue-600 text-white border-blue-600"
                      : "bg-neutral-50 dark:bg-neutral-800 border-neutral-200 dark:border-neutral-700"
                  }`}
                >
                  🎞️ {f.name}
                </button>
              ))}
            </div>
          )}

          <input
            value={localAbsPath}
            onChange={(e) => setLocalAbsPath(e.target.value)}
            placeholder="সম্পূর্ণ লোকাল ভিডিও পথ (যেমন: C:\Users\Arfan\Videos\sample.mp4)"
            className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2"
          />

          <button
            type="button"
            disabled={runningFfmpeg || !ffmpegAvailable}
            onClick={() => void runLocalFfmpegExport()}
            className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white font-bold disabled:opacity-50 cursor-pointer"
          >
            {runningFfmpeg ? "FFmpeg রেন্ডার হচ্ছে…" : "⚡ লোকাল FFmpeg দিয়ে আসল MP4 + সাবটাইটেল বানান"}
          </button>

          {ffmpegResult && (
            <div className="rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50/40 dark:bg-blue-950/20 p-3 space-y-2">
              <p className="font-bold text-blue-800 dark:text-blue-200">✅ {ffmpegResult.summary}</p>
              <video
                controls
                src={`/api/agent-studio/files/download?path=${encodeURIComponent(ffmpegResult.filePath)}&preview=1`}
                className="w-full max-h-64 rounded-lg bg-black"
              />
              <div className="flex flex-wrap gap-2">
                <a
                  href={`/api/agent-studio/files/download?path=${encodeURIComponent(ffmpegResult.filePath)}`}
                  download={ffmpegResult.fileName}
                  className="px-3 py-1.5 rounded-xl bg-blue-600 text-white font-bold"
                >
                  ⬇️ MP4 ডাউনলোড ({ffmpegResult.fileName})
                </a>
                {ffmpegResult.subtitlePath && (
                  <a
                    href={`/api/agent-studio/files/download?path=${encodeURIComponent(ffmpegResult.subtitlePath)}`}
                    download={ffmpegResult.subtitleName || "subtitle.srt"}
                    className="px-3 py-1.5 rounded-xl bg-emerald-600 text-white font-bold"
                  >
                    ⬇️ SRT ডাউনলোড
                  </a>
                )}
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
