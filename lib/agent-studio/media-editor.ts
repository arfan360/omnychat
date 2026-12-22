import { execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import path from "node:path";
import {
  classifyFile,
  resolveAllowedLocalFile,
  resolveSafeStudioPath,
  type StudioFileInfo,
} from "@/lib/agent-studio/workspace-files";
import { getWorkspaceProviderKeys, type AiProviderName } from "@/lib/ai/provider";
import { buildSubtitleCues, cuesToSrt, parseTimeToSeconds } from "@/lib/video/subtitle-utils";

const execFileAsync = promisify(execFile);

export interface MarkedRegion {
  xPct: number; // 0..100
  yPct: number; // 0..100
  wPct: number; // 0..100
  hPct: number; // 0..100
  note?: string;
}

export interface MediaProbeInfo {
  fileName: string;
  sizeBytes: number;
  durationSec: number | null;
  width: number | null;
  height: number | null;
  hasAudio: boolean;
  videoCodec: string | null;
  audioCodec: string | null;
  formatName: string | null;
}

async function resolveInputFile(
  workspaceId: string,
  sourceType: "studio" | "local",
  filePath: string
): Promise<{ absPath: string; fileName: string; mimeType: string }> {
  if (sourceType === "local") {
    const info = resolveAllowedLocalFile(filePath);
    return { absPath: info.fullPath, fileName: info.name, mimeType: info.mimeType };
  }
  const { absPath } = resolveSafeStudioPath(workspaceId, filePath);
  const stat = await fs.stat(absPath);
  if (!stat.isFile()) {
    throw new Error(`স্টুডিওতে ফাইলটি পাওয়া যায়নি: ${filePath}`);
  }
  const fileName = path.basename(absPath);
  return { absPath, fileName, mimeType: classifyFile(fileName).mimeType };
}

async function makeOutputPath(
  workspaceId: string,
  baseName: string,
  ext: string
): Promise<{ absPath: string; relPosix: string }> {
  const safeBase = baseName
    .replace(/\.[^.]+$/, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-|-$/g, "")
    .slice(0, 48) || "edited";
  const cleanExt = ext.startsWith(".") ? ext : `.${ext}`;
  const relPosix = `edited/${Date.now()}-${safeBase}${cleanExt}`;
  const { absPath } = resolveSafeStudioPath(workspaceId, relPosix);
  await fs.mkdir(path.dirname(absPath), { recursive: true });
  return { absPath, relPosix };
}

async function statStudioOutput(workspaceId: string, relPosix: string, absPath: string): Promise<StudioFileInfo> {
  const stat = await fs.stat(absPath);
  const name = path.basename(absPath);
  const meta = classifyFile(name);
  return {
    path: relPosix,
    name,
    size: stat.size,
    ext: meta.ext,
    mimeType: meta.mimeType,
    category: meta.category,
    isText: meta.isText,
    updatedAt: stat.mtime.toISOString(),
  };
}

export async function isFfmpegAvailable(): Promise<boolean> {
  try {
    await execFileAsync("ffmpeg", ["-version"], { timeout: 5000 });
    return true;
  } catch {
    return false;
  }
}

export async function probeMediaInfo(
  workspaceId: string,
  sourceType: "studio" | "local",
  filePath: string
): Promise<MediaProbeInfo> {
  const input = await resolveInputFile(workspaceId, sourceType, filePath);
  const stat = await fs.stat(input.absPath);
  try {
    const { stdout } = await execFileAsync(
      "ffprobe",
      ["-v", "quiet", "-print_format", "json", "-show_format", "-show_streams", input.absPath],
      { timeout: 15_000, maxBuffer: 4 * 1024 * 1024 }
    );
    const parsed = JSON.parse(stdout) as {
      format?: { duration?: string; format_name?: string };
      streams?: Array<{
        codec_type?: string;
        codec_name?: string;
        width?: number;
        height?: number;
      }>;
    };
    const vStream = parsed.streams?.find((s) => s.codec_type === "video");
    const aStream = parsed.streams?.find((s) => s.codec_type === "audio");
    return {
      fileName: input.fileName,
      sizeBytes: stat.size,
      durationSec: parsed.format?.duration ? Number(parsed.format.duration) : null,
      width: vStream?.width ?? null,
      height: vStream?.height ?? null,
      hasAudio: Boolean(aStream),
      videoCodec: vStream?.codec_name ?? null,
      audioCodec: aStream?.codec_name ?? null,
      formatName: parsed.format?.format_name ?? null,
    };
  } catch {
    return {
      fileName: input.fileName,
      sizeBytes: stat.size,
      durationSec: null,
      width: null,
      height: null,
      hasAudio: false,
      videoCodec: null,
      audioCodec: null,
      formatName: null,
    };
  }
}

function escapeDrawtext(text: string): string {
  return text
    .replace(/\\/g, "\\\\")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'")
    .replace(/%/g, "\\%")
    .replace(/\r?\n/g, " ");
}

function findSafeFontPath(): string | null {
  const candidates =
    process.platform === "win32"
      ? [
          "C\\:/Windows/Fonts/Nirmala.ttf",
          "C\\:/Windows/Fonts/arial.ttf",
          "C\\:/Windows/Fonts/segoeui.ttf",
        ]
      : [
          "/usr/share/fonts/truetype/noto/NotoSansBengali-Regular.ttf",
          "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        ];
  return candidates[0] ?? null;
}

// ══════════════════════════════════════════════════════════════════════
// REAL FFMPEG VIDEO EDITING
// ══════════════════════════════════════════════════════════════════════

export interface VideoEditParams {
  sourceType: "studio" | "local";
  filePath: string;
  operation:
    | "trim"
    | "trim_subtitle"
    | "resize"
    | "speed"
    | "mute"
    | "extract_audio"
    | "thumbnail"
    | "text_overlay"
    | "adjust"
    | "rotate"
    | "compress";
  startTime?: string; // e.g. "00:00:05" or "5"
  endTime?: string; // e.g. "00:00:30" or "30"
  duration?: number; // seconds
  subtitleText?: string; // plain Bangla/English lines OR SRT blocks
  preset?: "youtube_16_9" | "shorts_9_16" | "reels_9_16" | "square_1_1" | "hd_720p";
  width?: number;
  height?: number;
  speedFactor?: number; // 0.5 .. 2.0
  text?: string;
  textPosition?: "top" | "center" | "bottom";
  fontSize?: number;
  fontColor?: string;
  brightness?: number; // -0.5 .. 0.5
  contrast?: number; // 0.5 .. 2.0
  saturation?: number; // 0.0 .. 2.5
  rotateDegrees?: 90 | 180 | 270;
  crf?: number; // 18..35 (default 26)
}

function escapeSubtitleFilterPath(absPath: string): string {
  return absPath
    .replace(/\\/g, "/")
    .replace(/:/g, "\\:")
    .replace(/'/g, "\\'");
}

export async function editVideoWithFfmpeg(
  workspaceId: string,
  params: VideoEditParams
): Promise<{ file: StudioFileInfo; subtitleFile?: StudioFileInfo; summary: string }> {
  if (!(await isFfmpegAvailable())) {
    throw new Error(
      "এই সার্ভারে FFmpeg ইনস্টল করা নেই। ভিডিও এডিট করার জন্য FFmpeg প্রয়োজন (https://ffmpeg.org)।"
    );
  }

  const input = await resolveInputFile(workspaceId, params.sourceType, params.filePath);
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error"];
  let outExt = ".mp4";
  let summary = "";
  let subtitleFile: StudioFileInfo | undefined;

  if (params.operation === "extract_audio") {
    outExt = ".mp3";
    if (params.startTime) args.push("-ss", params.startTime);
    args.push("-i", input.absPath);
    if (params.endTime) args.push("-to", params.endTime);
    else if (params.duration) args.push("-t", String(params.duration));
    args.push("-vn", "-acodec", "libmp3lame", "-q:a", "2");
    summary = "ভিডিও থেকে MP3 অডিও বের করা হয়েছে";
  } else if (params.operation === "thumbnail") {
    outExt = ".jpg";
    args.push("-ss", params.startTime || "00:00:01", "-i", input.absPath, "-frames:v", "1", "-q:v", "2");
    summary = `থাম্বনেইল ছবি তৈরি (${params.startTime || "00:00:01"})`;
  } else if (params.operation === "trim") {
    if (params.startTime) args.push("-ss", params.startTime);
    args.push("-i", input.absPath);
    if (params.endTime) args.push("-to", params.endTime);
    else if (params.duration) args.push("-t", String(params.duration));
    args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart");
    summary = `ভিডিও কাটা হয়েছে (${params.startTime || "0"} থেকে ${params.endTime || (params.duration ? `${params.duration}s` : "শেষ")})`;
  } else if (params.operation === "trim_subtitle") {
    const startSec = parseTimeToSeconds(params.startTime, 0);
    const probe = await probeMediaInfo(workspaceId, params.sourceType, params.filePath);
    const rawEnd = params.endTime
      ? parseTimeToSeconds(params.endTime, startSec + (params.duration || 30))
      : params.duration
      ? startSec + params.duration
      : probe.durationSec || startSec + 30;
    const clipDuration = Math.max(1, rawEnd - startSec);

    if (params.startTime) args.push("-ss", String(startSec));
    args.push("-i", input.absPath);
    args.push("-t", String(Number(clipDuration.toFixed(2))));

    const filters: string[] = [];
    if (params.preset) {
      const presetDims: Record<string, [number, number]> = {
        youtube_16_9: [1920, 1080],
        shorts_9_16: [1080, 1920],
        reels_9_16: [1080, 1920],
        square_1_1: [1080, 1080],
        hd_720p: [1280, 720],
      };
      const [w, h] = presetDims[params.preset] ?? [1080, 1920];
      filters.push(`scale=${w}:${h}:force_original_aspect_ratio=decrease,pad=${w}:${h}:(ow-iw)/2:(oh-ih)/2:black`);
    }

    const subText = (params.subtitleText || "").trim();
    if (subText) {
      const cues = buildSubtitleCues(subText, clipDuration);
      if (cues.length > 0) {
        const srtContent = cuesToSrt(cues);
        const srtOut = await makeOutputPath(workspaceId, `sub-${input.fileName}`, ".srt");
        await fs.writeFile(srtOut.absPath, srtContent, "utf8");
        subtitleFile = await statStudioOutput(workspaceId, srtOut.relPosix, srtOut.absPath);

        const fontName = process.platform === "win32" ? "Nirmala UI" : "Noto Sans Bengali";
        const escapedSrt = escapeSubtitleFilterPath(srtOut.absPath);
        filters.push(
          `subtitles='${escapedSrt}':charenc=UTF-8:force_style='FontName=${fontName},FontSize=18,PrimaryColour=&H00FFFFFF,OutlineColour=&H00000000,BackColour=&H80000000,BorderStyle=3,Outline=1,MarginV=28'`
        );
      }
    }

    if (filters.length > 0) args.push("-vf", filters.join(","));
    args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart");
    summary = `MP4 ট্রিম${subtitleFile ? " + সাবটাইটেল বার্ন" : ""}${params.preset ? ` (${params.preset})` : ""} সম্পন্ন (${startSec}s → ${Number((startSec + clipDuration).toFixed(1))}s)`;
  } else if (params.operation === "mute") {
    args.push("-i", input.absPath, "-c:v", "copy", "-an", "-movflags", "+faststart");
    summary = "ভিডিওর সাউন্ড মিউট/বাদ দেওয়া হয়েছে";
  } else if (params.operation === "resize") {
    const presetDims: Record<string, [number, number]> = {
      youtube_16_9: [1920, 1080],
      shorts_9_16: [1080, 1920],
      reels_9_16: [1080, 1920],
      square_1_1: [1080, 1080],
      hd_720p: [1280, 720],
    };
    const [w, h] = params.preset
      ? presetDims[params.preset] ?? [1280, 720]
      : [Math.min(Math.max(params.width ?? 1280, 160), 3840), Math.min(Math.max(params.height ?? 720, 160), 3840)];
    const evenW = w % 2 === 0 ? w : w - 1;
    const evenH = h % 2 === 0 ? h : h - 1;
    const vf = `scale=${evenW}:${evenH}:force_original_aspect_ratio=decrease,pad=${evenW}:${evenH}:(ow-iw)/2:(oh-ih)/2:black`;
    args.push("-i", input.absPath, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "aac", "-movflags", "+faststart");
    summary = `ভিডিও সাইজ পরিবর্তন: ${evenW}×${evenH}`;
  } else if (params.operation === "speed") {
    const speed = Math.min(Math.max(params.speedFactor ?? 1.25, 0.5), 2.0);
    const pts = (1 / speed).toFixed(4);
    const probe = await probeMediaInfo(workspaceId, params.sourceType, params.filePath);
    args.push("-i", input.absPath);
    if (probe.hasAudio) {
      args.push("-filter_complex", `[0:v]setpts=${pts}*PTS[v];[0:a]atempo=${speed.toFixed(2)}[a]`, "-map", "[v]", "-map", "[a]");
    } else {
      args.push("-vf", `setpts=${pts}*PTS`);
    }
    args.push("-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-movflags", "+faststart");
    summary = `ভিডিও স্পিড: ${speed}x`;
  } else if (params.operation === "rotate") {
    const deg = params.rotateDegrees ?? 90;
    const vf =
      deg === 90 ? "transpose=1" : deg === 270 ? "transpose=2" : "transpose=2,transpose=2";
    args.push("-i", input.absPath, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "copy", "-movflags", "+faststart");
    summary = `ভিডিও ঘোরানো হয়েছে: ${deg}°`;
  } else if (params.operation === "adjust") {
    const b = Math.min(Math.max(params.brightness ?? 0, -0.5), 0.5);
    const c = Math.min(Math.max(params.contrast ?? 1, 0.5), 2.0);
    const s = Math.min(Math.max(params.saturation ?? 1, 0), 2.5);
    const vf = `eq=brightness=${b.toFixed(2)}:contrast=${c.toFixed(2)}:saturation=${s.toFixed(2)}`;
    args.push("-i", input.absPath, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "copy", "-movflags", "+faststart");
    summary = `কালার অ্যাডজাস্ট (brightness ${b}, contrast ${c}, sat ${s})`;
  } else if (params.operation === "text_overlay") {
    const text = escapeDrawtext((params.text || "").trim());
    if (!text) throw new Error("ভিডিওতে বসানোর জন্য টেক্সট দিন।");
    const size = Math.min(Math.max(params.fontSize ?? 42, 14), 120);
    const color = /^[a-zA-Z0-9#]+$/.test(params.fontColor || "") ? params.fontColor! : "white";
    const yExpr =
      params.textPosition === "top"
        ? "40"
        : params.textPosition === "center"
        ? "(h-text_h)/2"
        : "h-text_h-48";
    const fontPath = findSafeFontPath();
    const fontPart = fontPath ? `fontfile='${fontPath}':` : "";
    const vf = `drawtext=${fontPart}text='${text}':fontcolor=${color}:fontsize=${size}:x=(w-text_w)/2:y=${yExpr}:box=1:boxcolor=black@0.45:boxborderw=10`;
    args.push("-i", input.absPath, "-vf", vf, "-c:v", "libx264", "-preset", "veryfast", "-crf", "23", "-c:a", "copy", "-movflags", "+faststart");
    summary = `ভিডিওতে টেক্সট যুক্ত: "${params.text}"`;
  } else if (params.operation === "compress") {
    const crf = Math.min(Math.max(Math.round(params.crf ?? 28), 18), 35);
    args.push("-i", input.absPath, "-c:v", "libx264", "-preset", "veryfast", "-crf", String(crf), "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart");
    summary = `ভিডিও কমপ্রেস করা হয়েছে (CRF ${crf})`;
  }

  const out = await makeOutputPath(workspaceId, `${params.operation}-${input.fileName}`, outExt);
  args.push(out.absPath);

  await execFileAsync("ffmpeg", args, { timeout: 180_000, maxBuffer: 8 * 1024 * 1024 });
  const file = await statStudioOutput(workspaceId, out.relPosix, out.absPath);
  return { file, subtitleFile, summary };
}

// ══════════════════════════════════════════════════════════════════════
// REAL FFMPEG DETERMINISTIC IMAGE EDITING (incl. Marked Region Blur/Crop)
// ══════════════════════════════════════════════════════════════════════

export interface ImageEditParams {
  sourceType: "studio" | "local";
  filePath: string;
  operation: "crop" | "resize" | "rotate" | "adjust" | "blur_region" | "text_overlay" | "convert";
  region?: MarkedRegion; // normalized percentage 0..100
  width?: number;
  height?: number;
  rotateDegrees?: 90 | 180 | 270;
  brightness?: number;
  contrast?: number;
  saturation?: number;
  blurStrength?: number;
  text?: string;
  textPosition?: "top" | "center" | "bottom";
  fontSize?: number;
  fontColor?: string;
  outputFormat?: "png" | "jpg" | "webp";
}

export async function editImageWithFfmpeg(
  workspaceId: string,
  params: ImageEditParams
): Promise<{ file: StudioFileInfo; summary: string }> {
  if (!(await isFfmpegAvailable())) {
    throw new Error("এই সার্ভারে FFmpeg ইনস্টল করা নেই।");
  }
  const input = await resolveInputFile(workspaceId, params.sourceType, params.filePath);
  const probe = await probeMediaInfo(workspaceId, params.sourceType, params.filePath);
  const imgW = probe.width || 1000;
  const imgH = probe.height || 1000;

  const outFormat = params.outputFormat || (input.fileName.toLowerCase().endsWith(".png") ? "png" : "jpg");
  const args: string[] = ["-y", "-hide_banner", "-loglevel", "error", "-i", input.absPath];
  let summary = "";

  const regionToPx = (r: MarkedRegion) => {
    const x = Math.max(0, Math.min(imgW - 2, Math.round((r.xPct / 100) * imgW)));
    const y = Math.max(0, Math.min(imgH - 2, Math.round((r.yPct / 100) * imgH)));
    const w = Math.max(4, Math.min(imgW - x, Math.round((r.wPct / 100) * imgW)));
    const h = Math.max(4, Math.min(imgH - y, Math.round((r.hPct / 100) * imgH)));
    return { x, y, w, h };
  };

  if (params.operation === "crop" && params.region) {
    const { x, y, w, h } = regionToPx(params.region);
    args.push("-vf", `crop=${w}:${h}:${x}:${y}`);
    summary = `নির্বাচিত অংশ ক্রপ করা হয়েছে (${w}×${h})`;
  } else if (params.operation === "blur_region" && params.region) {
    const { x, y, w, h } = regionToPx(params.region);
    const radius = Math.min(Math.max(Math.round(params.blurStrength ?? 20), 4), 45);
    const fc = `[0:v]split[main][copy];[copy]crop=${w}:${h}:${x}:${y},boxblur=${radius}:${Math.max(2, Math.floor(radius / 4))}[blurred];[main][blurred]overlay=${x}:${y}`;
    args.push("-filter_complex", fc);
    summary = `মার্ক করা অংশ ব্লার করা হয়েছে (${w}×${h})`;
  } else if (params.operation === "resize") {
    const w = Math.min(Math.max(params.width ?? 1080, 64), 4096);
    const h = params.height ? Math.min(Math.max(params.height, 64), 4096) : -1;
    args.push("-vf", `scale=${w}:${h}`);
    summary = `ছবির সাইজ পরিবর্তন: ${w}×${h === -1 ? "auto" : h}`;
  } else if (params.operation === "rotate") {
    const deg = params.rotateDegrees ?? 90;
    const vf =
      deg === 90 ? "transpose=1" : deg === 270 ? "transpose=2" : "transpose=2,transpose=2";
    args.push("-vf", vf);
    summary = `ছবি ঘোরানো হয়েছে: ${deg}°`;
  } else if (params.operation === "adjust") {
    const b = Math.min(Math.max(params.brightness ?? 0, -0.5), 0.5);
    const c = Math.min(Math.max(params.contrast ?? 1, 0.5), 2.0);
    const s = Math.min(Math.max(params.saturation ?? 1, 0), 2.5);
    args.push("-vf", `eq=brightness=${b.toFixed(2)}:contrast=${c.toFixed(2)}:saturation=${s.toFixed(2)}`);
    summary = `কালার/ব্রাইটনেস অ্যাডজাস্ট করা হয়েছে`;
  } else if (params.operation === "text_overlay") {
    const text = escapeDrawtext((params.text || "").trim());
    if (!text) throw new Error("ছবিতে বসানোর জন্য টেক্সট দিন।");
    const size = Math.min(Math.max(params.fontSize ?? 42, 14), 140);
    const color = /^[a-zA-Z0-9#]+$/.test(params.fontColor || "") ? params.fontColor! : "white";
    const yExpr =
      params.textPosition === "top"
        ? "36"
        : params.textPosition === "center"
        ? "(h-text_h)/2"
        : "h-text_h-36";
    const fontPath = findSafeFontPath();
    const fontPart = fontPath ? `fontfile='${fontPath}':` : "";
    args.push(
      "-vf",
      `drawtext=${fontPart}text='${text}':fontcolor=${color}:fontsize=${size}:x=(w-text_w)/2:y=${yExpr}:box=1:boxcolor=black@0.45:boxborderw=10`
    );
    summary = `ছবিতে টেক্সট যুক্ত: "${params.text}"`;
  } else {
    summary = `ছবি ${outFormat.toUpperCase()} ফরম্যাটে রূপান্তর করা হয়েছে`;
  }

  const out = await makeOutputPath(workspaceId, `img-${input.fileName}`, `.${outFormat}`);
  args.push("-frames:v", "1", out.absPath);
  await execFileAsync("ffmpeg", args, { timeout: 60_000, maxBuffer: 4 * 1024 * 1024 });
  const file = await statStudioOutput(workspaceId, out.relPosix, out.absPath);
  return { file, summary };
}

// ══════════════════════════════════════════════════════════════════════
// REAL GENERATIVE AI IMAGE EDITING / GENERATION (Single BYO Key!)
// ══════════════════════════════════════════════════════════════════════

function buildRegionPrompt(instruction: string, regions?: MarkedRegion[]): string {
  if (!regions || regions.length === 0) return instruction;
  const desc = regions
    .map(
      (r, idx) =>
        `Region #${idx + 1}: x=${r.xPct.toFixed(1)}%, y=${r.yPct.toFixed(1)}%, width=${r.wPct.toFixed(1)}%, height=${r.hPct.toFixed(1)}%${
          r.note ? ` (note: ${r.note})` : ""
        }`
    )
    .join("; ");
  return `${instruction}\n\nIMPORTANT: Apply the requested modification specifically to the marked/highlighted region(s): ${desc}. Preserve the rest of the image naturally without changing unmarked areas. Remove any red selection box markings from the final output.`;
}

export async function editOrGenerateImageWithAi(
  workspaceId: string,
  params: {
    prompt: string;
    sourceStudioPath?: string;
    annotatedDataUrl?: string;
    regions?: MarkedRegion[];
  }
): Promise<{ file: StudioFileInfo; providerUsed: string; note?: string }> {
  const keys: Array<{ provider: AiProviderName; apiKey: string }> = [
    ...(await getWorkspaceProviderKeys(workspaceId)),
  ];
  const gKey = process.env.GEMINI_API_KEY || process.env.GOOGLE_API_KEY;
  const oKey = process.env.OPENAI_API_KEY;
  if (gKey && !keys.some((k) => k.provider === "google" && k.apiKey === gKey)) {
    keys.push({ provider: "google", apiKey: gKey });
  }
  if (oKey && !keys.some((k) => k.provider === "openai" && k.apiKey === oKey)) {
    keys.push({ provider: "openai", apiKey: oKey });
  }

  const googleKey = keys.find((k) => k.provider === "google")?.apiKey;
  const openaiKey = keys.find((k) => k.provider === "openai")?.apiKey;

  if (!googleKey && !openaiKey) {
    throw new Error(
      "AI দিয়ে ছবি তৈরি বা রিজেনারেট করতে Settings → AI Provider-এ একটি Google Gemini অথবা OpenAI API Key যোগ করুন। (সাধারণ ক্রপ/ব্লার/রিসাইজ/টেক্সট এডিট edit_image_basic দিয়ে যেকোনো কী ছাড়াই করা যায়।)"
    );
  }

  const fullPrompt = buildRegionPrompt(params.prompt, params.regions);

  let origBytes: Buffer | null = null;
  let origMime = "image/png";
  if (params.sourceStudioPath) {
    const { absPath } = resolveSafeStudioPath(workspaceId, params.sourceStudioPath);
    origBytes = await fs.readFile(absPath);
    const meta = classifyFile(absPath);
    if (meta.mimeType.startsWith("image/")) origMime = meta.mimeType;
  }

  let markedBytes: Buffer | null = null;
  let markedMime = "image/png";
  if (params.annotatedDataUrl) {
    const m = params.annotatedDataUrl.match(/^data:(image\/[a-zA-Z+]+);base64,(.+)$/);
    if (m) {
      markedMime = m[1];
      markedBytes = Buffer.from(m[2], "base64");
    }
  }

  // 1. Try Google Gemini Image Generation / Editing REST API
  if (googleKey) {
    const models = ["gemini-2.5-flash-image-preview", "gemini-2.0-flash-exp-image-generation"];
    const parts: Array<Record<string, unknown>> = [{ text: fullPrompt }];
    if (origBytes) {
      parts.push({
        inlineData: { mimeType: origMime, data: origBytes.toString("base64") },
      });
    }
    if (markedBytes) {
      parts.push({
        text: "Above is the clean original image. Below is the user's marked reference showing the exact region to edit (do not keep the red markings in the final image):",
      });
      parts.push({
        inlineData: { mimeType: markedMime, data: markedBytes.toString("base64") },
      });
    }

    let lastGeminiErr = "";
    for (const modelId of models) {
      try {
        const res = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:generateContent?key=${encodeURIComponent(googleKey)}`,
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contents: [{ role: "user", parts }],
              generationConfig: { responseModalities: ["TEXT", "IMAGE"] },
            }),
            signal: AbortSignal.timeout(60_000),
          }
        );
        const json = (await res.json().catch(() => ({}))) as {
          candidates?: Array<{
            content?: {
              parts?: Array<{
                text?: string;
                inlineData?: { mimeType?: string; data?: string };
              }>;
            };
          }>;
          error?: { message?: string };
        };
        if (!res.ok) {
          lastGeminiErr = json.error?.message || `Gemini HTTP ${res.status}`;
          continue;
        }
        const candParts = json.candidates?.[0]?.content?.parts ?? [];
        const imgPart = candParts.find((p) => p.inlineData?.data);
        if (imgPart?.inlineData?.data) {
          const outMime = imgPart.inlineData.mimeType || "image/png";
          const ext = outMime.includes("jpeg") || outMime.includes("jpg") ? ".jpg" : outMime.includes("webp") ? ".webp" : ".png";
          const out = await makeOutputPath(workspaceId, "ai-image", ext);
          await fs.writeFile(out.absPath, Buffer.from(imgPart.inlineData.data, "base64"));
          const file = await statStudioOutput(workspaceId, out.relPosix, out.absPath);
          const note = candParts.find((p) => p.text)?.text;
          return { file, providerUsed: `google:${modelId}`, note };
        }
        lastGeminiErr = "Gemini কোনো নতুন ছবি রিটার্ন করেনি।";
      } catch (err) {
        lastGeminiErr = err instanceof Error ? err.message : String(err);
      }
    }
    if (!openaiKey) {
      throw new Error(`Gemini Image Edit ব্যর্থ হয়েছে: ${lastGeminiErr}`);
    }
  }

  // 2. Fallback / Primary OpenAI Images API (generations / edits)
  if (openaiKey) {
    if (origBytes) {
      const fd = new FormData();
      fd.append("model", "gpt-image-1");
      fd.append("prompt", fullPrompt);
      fd.append("image", new Blob([new Uint8Array(origBytes)], { type: origMime }), "source.png");
      const res = await fetch("https://api.openai.com/v1/images/edits", {
        method: "POST",
        headers: { Authorization: `Bearer ${openaiKey}` },
        body: fd,
        signal: AbortSignal.timeout(90_000),
      });
      const json = (await res.json().catch(() => ({}))) as {
        data?: Array<{ b64_json?: string; url?: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(`OpenAI Image Edit ত্রুটি (${res.status}): ${json.error?.message || "ব্যর্থ"}`);
      }
      const b64 = json.data?.[0]?.b64_json;
      const imgUrl = json.data?.[0]?.url;
      let bytes: Buffer;
      if (b64) {
        bytes = Buffer.from(b64, "base64");
      } else if (imgUrl) {
        const dl = await fetch(imgUrl);
        bytes = Buffer.from(await dl.arrayBuffer());
      } else {
        throw new Error("OpenAI থেকে ছবি পাওয়া যায়নি।");
      }
      const out = await makeOutputPath(workspaceId, "ai-edited", ".png");
      await fs.writeFile(out.absPath, bytes);
      const file = await statStudioOutput(workspaceId, out.relPosix, out.absPath);
      return { file, providerUsed: "openai:gpt-image-1" };
    } else {
      const res = await fetch("https://api.openai.com/v1/images/generations", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${openaiKey}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          model: "gpt-image-1",
          prompt: fullPrompt,
          size: "1024x1024",
        }),
        signal: AbortSignal.timeout(90_000),
      });
      const json = (await res.json().catch(() => ({}))) as {
        data?: Array<{ b64_json?: string; url?: string }>;
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(`OpenAI Image Generation ত্রুটি (${res.status}): ${json.error?.message || "ব্যর্থ"}`);
      }
      const b64 = json.data?.[0]?.b64_json;
      const imgUrl = json.data?.[0]?.url;
      let bytes: Buffer;
      if (b64) {
        bytes = Buffer.from(b64, "base64");
      } else if (imgUrl) {
        const dl = await fetch(imgUrl);
        bytes = Buffer.from(await dl.arrayBuffer());
      } else {
        throw new Error("OpenAI থেকে ছবি পাওয়া যায়নি।");
      }
      const out = await makeOutputPath(workspaceId, "ai-generated", ".png");
      await fs.writeFile(out.absPath, bytes);
      const file = await statStudioOutput(workspaceId, out.relPosix, out.absPath);
      return { file, providerUsed: "openai:gpt-image-1" };
    }
  }

  throw new Error("AI ইমেজ এডিট সম্পন্ন করা যায়নি।");
}

// ══════════════════════════════════════════════════════════════════════
// GOOGLE VEO AI VIDEO GENERATION (Uses the single Gemini API Key!)
// Note: Google Flow itself is a web app without a separate public API key;
// programmatically, Google exposes Flow's underlying Veo model via the
// standard Gemini API key already saved in Settings → AI Provider.
// ══════════════════════════════════════════════════════════════════════

export async function generateVideoWithVeo(
  workspaceId: string,
  params: {
    prompt: string;
    aspectRatio?: "16:9" | "9:16";
  }
): Promise<{ file: StudioFileInfo; providerUsed: string }> {
  const keys = await getWorkspaceProviderKeys(workspaceId);
  const googleKey =
    keys.find((k) => k.provider === "google")?.apiKey ||
    process.env.GEMINI_API_KEY ||
    process.env.GOOGLE_API_KEY;

  if (!googleKey) {
    throw new Error(
      "AI ভিডিও তৈরি (Veo / Google Flow ইঞ্জিন) করতে Settings → AI Provider-এ একটি Google Gemini API Key যোগ করুন। (বিদ্যমান ভিডিও এডিট যেমন কাট/রিসাইজ/টেক্সট/স্পিড FFmpeg দিয়ে কোনো AI কী ছাড়াই করা যায়।)"
    );
  }

  const modelCandidates = ["veo-2.0-generate-001", "veo-3.0-generate-preview"];
  let lastErr = "";

  for (const modelId of modelCandidates) {
    try {
      const startRes = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${modelId}:predictLongRunning?key=${encodeURIComponent(googleKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            instances: [{ prompt: params.prompt }],
            parameters: { aspectRatio: params.aspectRatio ?? "16:9" },
          }),
          signal: AbortSignal.timeout(30_000),
        }
      );

      const startJson = (await startRes.json().catch(() => ({}))) as {
        name?: string;
        error?: { message?: string };
      };
      if (!startRes.ok || !startJson.name) {
        lastErr = startJson.error?.message || `Veo HTTP ${startRes.status}`;
        continue;
      }

      const opName = startJson.name;
      // Poll up to ~75 seconds inside the request window
      for (let i = 0; i < 15; i++) {
        await new Promise((r) => setTimeout(r, 5000));
        const pollRes = await fetch(
          `https://generativelanguage.googleapis.com/v1beta/${opName}?key=${encodeURIComponent(googleKey)}`,
          { signal: AbortSignal.timeout(20_000) }
        );
        const pollJson = (await pollRes.json().catch(() => ({}))) as {
          done?: boolean;
          error?: { message?: string };
          response?: {
            generateVideoResponse?: {
              generatedSamples?: Array<{ video?: { uri?: string; bytesBase64Encoded?: string } }>;
            };
          };
        };
        if (pollJson.error?.message) {
          lastErr = pollJson.error.message;
          break;
        }
        if (pollJson.done) {
          const sample = pollJson.response?.generateVideoResponse?.generatedSamples?.[0]?.video;
          let bytes: Buffer | null = null;
          if (sample?.bytesBase64Encoded) {
            bytes = Buffer.from(sample.bytesBase64Encoded, "base64");
          } else if (sample?.uri) {
            const sep = sample.uri.includes("?") ? "&" : "?";
            const dlRes = await fetch(`${sample.uri}${sep}key=${encodeURIComponent(googleKey)}`, {
              signal: AbortSignal.timeout(60_000),
            });
            if (dlRes.ok) {
              bytes = Buffer.from(await dlRes.arrayBuffer());
            }
          }
          if (bytes && bytes.byteLength > 0) {
            const out = await makeOutputPath(workspaceId, "ai-video-veo", ".mp4");
            await fs.writeFile(out.absPath, bytes);
            const file = await statStudioOutput(workspaceId, out.relPosix, out.absPath);
            return { file, providerUsed: `google:${modelId}` };
          }
          lastErr = "Veo সম্পন্ন হয়েছে কিন্তু ভিডিও ফাইল পাওয়া যায়নি।";
          break;
        }
      }
      if (!lastErr) lastErr = "ভিডিও তৈরি হতে বেশি সময় নিচ্ছে — একটু পরে আবার চেষ্টা করুন বা FFmpeg এডিটর ব্যবহার করুন।";
    } catch (err) {
      lastErr = err instanceof Error ? err.message : String(err);
    }
  }

  throw new Error(`Google Veo AI ভিডিও তৈরি ব্যর্থ হয়েছে: ${lastErr}`);
}
