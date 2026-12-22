"use client";

import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import FileStudioPanel, { type StudioFileItem } from "./FileStudioPanel";
import SocialVideoPanel from "./SocialVideoPanel";
import ImageMarkerModal, { type MarkedRegionBox } from "./ImageMarkerModal";
import AdsApprovalsPanel from "./AdsApprovalsPanel";

interface ExecutedAction {
  tool: string;
  label: string;
  status: "success" | "failed";
  summary: string;
}

interface CreatedFileCard {
  path: string;
  name: string;
  size: number;
  isText: boolean;
  category: string;
}

interface PublishResultCard {
  platform: "facebook" | "youtube" | "whatsapp" | "tiktok";
  ok: boolean;
  status: string;
  accountName?: string;
  postId?: string;
  postUrl?: string;
  error?: string;
}

interface ScannedFileCard {
  name: string;
  fullPath: string;
  size: number;
  category: string;
}

interface ConnectLinkCard {
  label: string;
  href: string;
  external?: boolean;
  style?: "primary" | "secondary";
}

interface ImageAttachment {
  id: string;
  dataUrl: string;
  name: string;
}

interface FileAttachmentRef {
  id: string;
  name: string;
  studioPath?: string;
  category: string;
  mimeType: string;
  size: number;
  textContent?: string;
  markedRegions?: MarkedRegionBox[];
}

interface ChatMsg {
  id: string;
  role: "user" | "assistant";
  content: string;
  images?: ImageAttachment[];
  files?: FileAttachmentRef[];
  executedActions?: ExecutedAction[];
  createdFiles?: CreatedFileCard[];
  publishResults?: PublishResultCard[];
  scannedFiles?: ScannedFileCard[];
  connectLinks?: ConnectLinkCard[];
  providerUsed?: string;
  errorType?: string;
}

interface SpeechRecognitionInstance {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

const QUICK_COMMANDS = [
  "YouTube, Facebook ও TikTok কীভাবে কানেক্ট করবো? সরাসরি লিংক দাও",
  "আমার ব্যবসার আজকের পুরো সারসংক্ষেপ দেখাও",
  "একটি প্রফেশনাল বাংলা ই-কমার্স ব্যানার ছবি তৈরি করো",
  "আমার জন্য একটি আধুনিক বাংলা POS বিলিং ও ইনভয়েস ক্যালকুলেটর সফটওয়্যার বানিয়ে দাও",
  "স্টুডিওতে কী কী ফাইল ও সফটওয়্যার আছে দেখাও",
  "AI API Key কীভাবে সেট করবো? লিংক দাও",
];

const PLATFORM_LABELS: Record<string, { icon: string; name: string }> = {
  facebook: { icon: "📘", name: "Facebook" },
  youtube: { icon: "▶️", name: "YouTube" },
  whatsapp: { icon: "🟢", name: "WhatsApp" },
  tiktok: { icon: "🎵", name: "TikTok" },
};

const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
const MAX_IMAGES = 4;
const MAX_FILES = 6;
const TEXT_READ_REGEX = /\.(txt|md|json|csv|xml|html|htm|css|js|jsx|ts|tsx|py|sql|sh|ps1|yaml|yml|log|ini|env\.example)$/i;

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = () => reject(new Error("ছবি পড়া যায়নি।"));
    reader.readAsDataURL(file);
  });
}

function fmtSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export default function CommandAgentPage() {
  const [activeTab, setActiveTab] = useState<"chat" | "studio" | "video" | "ads">("chat");
  const [oauthBanner, setOauthBanner] = useState<{ status: string; message: string; platform?: string } | null>(null);
  const [studioRefresh, setStudioRefresh] = useState(0);
  const [studioOpenPath, setStudioOpenPath] = useState<string | null>(null);
  const [markerTarget, setMarkerTarget] = useState<{
    imageSrc: string;
    imageName: string;
    studioPath?: string;
  } | null>(null);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const tabParam = params.get("tab");
    const oauthParam = params.get("oauth");
    const msgParam = params.get("message");
    const platformParam = params.get("platform") || undefined;
    if (!tabParam && !oauthParam) return;

    Promise.resolve().then(() => {
      if (tabParam === "video" || tabParam === "studio" || tabParam === "chat" || tabParam === "ads") {
        setActiveTab(tabParam);
      }
      if (oauthParam && msgParam) {
        setOauthBanner({ status: oauthParam, message: msgParam, platform: platformParam });
      }
    });
  }, []);

  const [messages, setMessages] = useState<ChatMsg[]>([
    {
      id: "welcome",
      role: "assistant",
      content:
        "আমি আপনার উন্নত স্বয়ংক্রিয় AI কমান্ড এজেন্ট। আমি এখন যা করতে পারি:\n• ফোল্ডার বা আপলোড করা ভিডিও Facebook, YouTube, WhatsApp ও TikTok API-তে আপলোড/পোস্ট করা\n• যেকোনো ফাইল (ভিডিও, ছবি, PDF, কোড, ডকুমেন্ট) অ্যাটাচ করা, দেখা ও কাস্টমাইজ করা\n• আপনার নির্দেশনায় সম্পূর্ণ সফটওয়্যার/ওয়েব অ্যাপ/স্ক্রিপ্ট তৈরি ও লাইভ প্রিভিউ দেওয়া\n• ব্যবসার অর্ডার, প্রোডাক্ট, লিড, নলেজবেস ও যেকোনো কাস্টম নির্দেশনা বাস্তবায়ন করা",
    },
  ]);
  const [input, setInput] = useState("");
  const [pendingImages, setPendingImages] = useState<ImageAttachment[]>([]);
  const [pendingFiles, setPendingFiles] = useState<FileAttachmentRef[]>([]);
  const [uploadingFiles, setUploadingFiles] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [busy, setBusy] = useState(false);
  const [listening, setListening] = useState(false);

  const endRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const recRef = useRef<SpeechRecognitionInstance | null>(null);
  const counterRef = useRef(0);

  const nextId = (prefix: string) => {
    counterRef.current += 1;
    return `${prefix}_${counterRef.current}`;
  };

  useEffect(() => {
    if (activeTab === "chat") {
      endRef.current?.scrollIntoView({ behavior: "smooth" });
    }
  }, [messages, busy, activeTab]);

  const attachAnyFiles = async (files: FileList | File[]) => {
    setUploadError(null);
    const list = Array.from(files);
    if (list.length === 0) return;

    const imageList: File[] = [];
    const otherList: File[] = [];

    for (const f of list) {
      if (/^image\/(png|jpeg|jpg|webp|gif)$/i.test(f.type) && f.size <= MAX_IMAGE_BYTES) {
        imageList.push(f);
      } else {
        otherList.push(f);
      }
    }

    // 1. Process images inline for multimodal vision
    if (imageList.length > 0) {
      if (pendingImages.length + imageList.length > MAX_IMAGES) {
        setUploadError(`একবারে সর্বোচ্চ ${MAX_IMAGES}টি ছবি যুক্ত করা যাবে।`);
      } else {
        const nextImgs: ImageAttachment[] = [];
        for (const img of imageList) {
          try {
            const dataUrl = await readFileAsDataUrl(img);
            nextImgs.push({ id: nextId("img"), dataUrl, name: img.name || "image" });
          } catch {
            setUploadError("ছবি লোড করতে সমস্যা হয়েছে।");
          }
        }
        if (nextImgs.length > 0) {
          setPendingImages((prev) => [...prev, ...nextImgs].slice(0, MAX_IMAGES));
        }
      }
    }

    // 2. Upload videos, PDFs, code, docs & other files to Agent File Studio
    if (otherList.length > 0) {
      if (pendingFiles.length + otherList.length > MAX_FILES) {
        setUploadError(`একবারে সর্বোচ্চ ${MAX_FILES}টি ফাইল যুক্ত করা যাবে।`);
        return;
      }
      setUploadingFiles(true);
      try {
        const fd = new FormData();
        for (const f of otherList) {
          fd.append("files", f);
        }
        const res = await fetch("/api/agent-studio/files", { method: "POST", body: fd });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setUploadError(data.message || "ফাইল স্টুডিওতে আপলোড করা যায়নি।");
          return;
        }
        const savedList: StudioFileItem[] = Array.isArray(data.files) ? data.files : [];
        const refs: FileAttachmentRef[] = [];

        for (let i = 0; i < otherList.length; i++) {
          const orig = otherList[i];
          const saved = savedList[i];
          let textContent: string | undefined;
          if ((TEXT_READ_REGEX.test(orig.name) || orig.type.startsWith("text/")) && orig.size <= 150_000) {
            try {
              textContent = await orig.text();
            } catch {
              textContent = undefined;
            }
          }
          refs.push({
            id: nextId("f"),
            name: saved?.name || orig.name,
            studioPath: saved?.path,
            category: saved?.category || (orig.type.startsWith("video/") ? "video" : "other"),
            mimeType: saved?.mimeType || orig.type || "application/octet-stream",
            size: saved?.size || orig.size,
            textContent,
          });
        }

        setPendingFiles((prev) => [...prev, ...refs].slice(0, MAX_FILES));
        setStudioRefresh((n) => n + 1);
      } catch {
        setUploadError("ফাইল আপলোডে নেটওয়ার্ক ত্রুটি হয়েছে।");
      } finally {
        setUploadingFiles(false);
      }
    }
  };

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = Array.from(e.clipboardData?.items || []);
    const pastedFiles = items
      .filter((it) => it.kind === "file")
      .map((it) => it.getAsFile())
      .filter((f): f is File => f !== null);
    if (pastedFiles.length > 0) {
      e.preventDefault();
      void attachAnyFiles(pastedFiles);
    }
  };

  const sendCommand = async (
    rawText?: string,
    overrideAttachments?: { images?: ImageAttachment[]; files?: FileAttachmentRef[] }
  ) => {
    const text = (rawText ?? input).trim();
    const imagesToSend = overrideAttachments?.images ?? (rawText ? [] : pendingImages);
    const filesToSend = overrideAttachments?.files ?? (rawText ? [] : pendingFiles);
    if (!text && imagesToSend.length === 0 && filesToSend.length === 0) return;
    if (busy || uploadingFiles) return;

    const userMsg: ChatMsg = {
      id: nextId("u"),
      role: "user",
      content: text || "সংযুক্ত ফাইলগুলো বিশ্লেষণ করে প্রয়োজনীয় কাজ করুন।",
      images: imagesToSend.length > 0 ? imagesToSend : undefined,
      files: filesToSend.length > 0 ? filesToSend : undefined,
    };
    const nextHistory = [...messages, userMsg];
    setMessages(nextHistory);
    if (!rawText) {
      setInput("");
      setPendingImages([]);
      setPendingFiles([]);
    }
    setUploadError(null);
    setBusy(true);
    setActiveTab("chat");

    try {
      const apiMessages = nextHistory
        .filter((m) => m.id !== "welcome")
        .map((m) => ({
          role: m.role,
          content: m.content,
          images: m.images?.map((im) => ({ dataUrl: im.dataUrl, name: im.name })),
          files: m.files?.map((f) => ({
            name: f.name,
            studioPath: f.studioPath,
            category: f.category,
            mimeType: f.mimeType,
            size: f.size,
            textContent: f.textContent,
            markedRegions: f.markedRegions,
          })),
        }));

      const res = await fetch("/api/ai/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ messages: apiMessages }),
      });

      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMessages((prev) => [
          ...prev,
          {
            id: nextId("e"),
            role: "assistant",
            content: data.message || data.error || "কাজটি সম্পন্ন করতে সমস্যা হয়েছে।",
            errorType: data.error,
          },
        ]);
        return;
      }

      const createdFiles: CreatedFileCard[] = Array.isArray(data.createdFiles) ? data.createdFiles : [];
      if (createdFiles.length > 0) {
        setStudioRefresh((n) => n + 1);
      }

      setMessages((prev) => [
        ...prev,
        {
          id: nextId("a"),
          role: "assistant",
          content: data.reply,
          executedActions: Array.isArray(data.executedActions) ? data.executedActions : [],
          createdFiles,
          publishResults: Array.isArray(data.publishResults) ? data.publishResults : [],
          scannedFiles: Array.isArray(data.scannedFiles) ? data.scannedFiles : [],
          connectLinks: Array.isArray(data.connectLinks) ? data.connectLinks : [],
          providerUsed: data.providerUsed,
        },
      ]);
    } catch {
      setMessages((prev) => [
        ...prev,
        {
          id: nextId("e"),
          role: "assistant",
          content: "নেটওয়ার্ক ত্রুটির কারণে এজেন্টের সাথে সংযোগ করা যায়নি।",
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const toggleVoice = () => {
    if (listening && recRef.current) {
      recRef.current.stop();
      setListening(false);
      return;
    }

    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      alert("আপনার ব্রাউজারে ভয়েস ইনপুট সাপোর্ট নেই। দয়া করে Chrome বা Edge ব্যবহার করুন।");
      return;
    }

    try {
      const rec = new SR();
      rec.lang = "bn-BD";
      rec.interimResults = false;
      rec.maxAlternatives = 1;
      rec.onresult = (event) => {
        const transcript = event.results?.[0]?.[0]?.transcript?.trim();
        if (transcript) {
          setInput(transcript);
          void sendCommand(transcript);
        }
      };
      rec.onerror = () => setListening(false);
      rec.onend = () => setListening(false);
      recRef.current = rec;
      setListening(true);
      rec.start();
    } catch {
      setListening(false);
    }
  };

  const handleOpenInStudio = (filePath: string) => {
    setStudioOpenPath(filePath);
    setStudioRefresh((n) => n + 1);
    setActiveTab("studio");
  };

  const handleMarkedSubmit = async (payload: {
    annotatedDataUrl: string;
    regions: MarkedRegionBox[];
    instruction: string;
    studioPath?: string;
    imageName: string;
  }) => {
    let cleanStudioPath = payload.studioPath;
    // If image wasn't saved to studio yet (e.g. pasted screenshot), upload clean copy first
    if (!cleanStudioPath && payload.annotatedDataUrl.startsWith("data:image/")) {
      try {
        const blobRes = await fetch(payload.annotatedDataUrl);
        const blob = await blobRes.blob();
        const fd = new FormData();
        fd.append("files", new File([blob], payload.imageName || "marked.png", { type: blob.type || "image/png" }));
        const upRes = await fetch("/api/agent-studio/files", { method: "POST", body: fd });
        const upData = await upRes.json().catch(() => ({}));
        if (upRes.ok && upData.files?.[0]?.path) {
          cleanStudioPath = upData.files[0].path;
          setStudioRefresh((n) => n + 1);
        }
      } catch {
        // Proceed with annotated visual reference
      }
    }

    const regionSummary = payload.regions
      .map((r, i) => `#${i + 1} (x:${r.xPct.toFixed(1)}%, y:${r.yPct.toFixed(1)}%, w:${r.wPct.toFixed(1)}%, h:${r.hPct.toFixed(1)}%)`)
      .join(", ");

    const promptText =
      payload.regions.length > 0
        ? `এই ছবির লাল মার্ক করা অংশে (${regionSummary}) এই পরিবর্তন করো: ${payload.instruction}${
            cleanStudioPath ? ` (মূল ছবির studioPath: "${cleanStudioPath}")` : ""
          }`
        : `${payload.instruction}${cleanStudioPath ? ` (মূল ছবির studioPath: "${cleanStudioPath}")` : ""}`;

    void sendCommand(promptText, {
      images: [{ id: nextId("mimg"), dataUrl: payload.annotatedDataUrl, name: `marked-${payload.imageName}` }],
      files: cleanStudioPath
        ? [
            {
              id: nextId("mf"),
              name: payload.imageName,
              studioPath: cleanStudioPath,
              category: "image",
              mimeType: "image/png",
              size: 0,
              markedRegions: payload.regions,
            },
          ]
        : [],
    });
  };

  return (
    <div
      className="p-3 md:p-5 max-w-6xl mx-auto flex flex-col h-[calc(100vh-5rem)] md:h-screen gap-3"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragging(false);
        if (e.dataTransfer?.files?.length) {
          void attachAnyFiles(e.dataTransfer.files);
          setActiveTab("chat");
        }
      }}
    >
      {/* Header & Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2.5 border-b border-slate-200 dark:border-neutral-800 pb-3 shrink-0">
        <div className="flex items-center gap-3">
          <div className="w-9 h-9 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 flex items-center justify-center shrink-0">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" d="M8 9l3 3-3 3m5 0h3M5 20h14a2 2 0 002-2V6a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
            </svg>
          </div>
          <div>
            <h1 className="text-base sm:text-lg font-bold text-slate-900 dark:text-white tracking-tight">
              AI কমান্ড এজেন্ট স্টুডিও
            </h1>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400">
              ভিডিও অটো-পাবলিশ · ফাইল ও সফটওয়্যার বিল্ডার · কাস্টম অটোমেশন
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setActiveTab("chat")}
            className={`text-xs font-semibold px-3 py-1.5 rounded-xl cursor-pointer transition ${
              activeTab === "chat"
                ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                : "border border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800"
            }`}
          >
            💬 এজেন্ট চ্যাট
          </button>
          <button
            type="button"
            onClick={() => {
              setStudioRefresh((n) => n + 1);
              setActiveTab("studio");
            }}
            className={`text-xs font-semibold px-3 py-1.5 rounded-xl cursor-pointer transition ${
              activeTab === "studio"
                ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                : "border border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800"
            }`}
          >
            📁 ফাইল ও সফটওয়্যার
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("video")}
            className={`text-xs font-semibold px-3 py-1.5 rounded-xl cursor-pointer transition ${
              activeTab === "video"
                ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                : "border border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800"
            }`}
          >
            🎬 ভিডিও API
          </button>
          <button
            type="button"
            onClick={() => setActiveTab("ads")}
            className={`text-xs font-semibold px-3 py-1.5 rounded-xl cursor-pointer transition ${
              activeTab === "ads"
                ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                : "border border-slate-200 dark:border-neutral-700 text-slate-600 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800"
            }`}
          >
            📢 অ্যাড ও অনুমোদন
          </button>
          {activeTab === "chat" && (
            <button
              type="button"
              onClick={() => {
                setMessages((prev) => prev.slice(0, 1));
                setPendingImages([]);
                setPendingFiles([]);
                setUploadError(null);
              }}
              className="text-xs font-medium px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-neutral-700 hover:bg-slate-50 dark:hover:bg-neutral-800 text-slate-500 dark:text-neutral-400 cursor-pointer"
            >
              রিসেট
            </button>
          )}
        </div>
      </div>

      {/* Drag Overlay */}
      {isDragging && (
        <div className="fixed inset-0 z-50 bg-blue-600/15 backdrop-blur-[2px] border-2 border-dashed border-blue-500 flex items-center justify-center pointer-events-none">
          <div className="px-6 py-4 rounded-2xl bg-white dark:bg-neutral-900 shadow-xl text-sm font-bold text-slate-900 dark:text-white">
            যেকোনো ফাইল এখানে ছেড়ে দিন (ভিডিও, ছবি, PDF, কোড, ডকুমেন্ট)
          </div>
        </div>
      )}

      {/* TAB 1: FILE & SOFTWARE STUDIO */}
      {activeTab === "studio" && (
        <div className="flex-1 min-h-0">
          <FileStudioPanel
            initialSelectedPath={studioOpenPath}
            refreshSignal={studioRefresh}
            onAttachToChat={(file) => {
              setPendingFiles((prev) =>
                prev.some((x) => x.studioPath === file.path)
                  ? prev
                  : [
                      ...prev,
                      {
                        id: nextId("f"),
                        name: file.name,
                        studioPath: file.path,
                        category: file.category,
                        mimeType: file.mimeType,
                        size: file.size,
                      },
                    ].slice(0, MAX_FILES)
              );
              setActiveTab("chat");
            }}
            onAskAgentToEdit={(file) => {
              setInput(`"${file.path}" ফাইলটি পড়ে দেখো এবং আমাকে কাস্টমাইজ করতে সাহায্য করো: `);
              setActiveTab("chat");
            }}
            onSendMarkedImageToAgent={(payload) => {
              void handleMarkedSubmit(payload);
            }}
          />
        </div>
      )}

      {/* TAB 2: SOCIAL VIDEO PUBLISHING APIs */}
      {activeTab === "video" && (
        <div className="flex-1 min-h-0">
          <SocialVideoPanel
            oauthBanner={oauthBanner}
            onSendFolderCommand={(cmd) => {
              void sendCommand(cmd);
            }}
          />
        </div>
      )}

      {/* TAB 3: PAID ADS & APPROVALS */}
      {activeTab === "ads" && (
        <div className="flex-1 min-h-0">
          <AdsApprovalsPanel />
        </div>
      )}

      {/* TAB 3: AUTONOMOUS AGENT CHAT */}
      {activeTab === "chat" && (
        <>
          {/* Quick Command Chips */}
          <div className="flex flex-wrap gap-1.5 shrink-0">
            {QUICK_COMMANDS.map((cmd) => (
              <button
                key={cmd}
                type="button"
                disabled={busy}
                onClick={() => void sendCommand(cmd)}
                className="text-[11px] font-medium px-2.5 py-1 rounded-full bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 hover:border-blue-400 dark:hover:border-blue-600 text-slate-700 dark:text-neutral-300 transition cursor-pointer disabled:opacity-50"
              >
                {cmd}
              </button>
            ))}
          </div>

          {/* Chat Thread */}
          <div className="flex-1 overflow-y-auto space-y-3 pr-1 py-1">
            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}
              >
                <div
                  className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-[13px] leading-relaxed space-y-2.5 ${
                    m.role === "user"
                      ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900 rounded-br-sm"
                      : "bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 text-slate-800 dark:text-neutral-100 rounded-bl-sm shadow-2xs"
                  }`}
                >
                  {m.images && m.images.length > 0 && (
                    <div className="flex flex-wrap gap-2">
                      {m.images.map((im) => (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img
                          key={im.id}
                          src={im.dataUrl}
                          alt={im.name}
                          className="w-28 h-28 object-cover rounded-xl border border-white/20"
                        />
                      ))}
                    </div>
                  )}

                  {m.files && m.files.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {m.files.map((f) => (
                        <span
                          key={f.id}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-white/15 dark:bg-slate-900/15 border border-current/20 text-[11px] font-medium"
                        >
                          <span>{f.category === "video" ? "🎬" : "📎"}</span>
                          <span className="truncate max-w-[180px]">{f.name}</span>
                          <span className="opacity-70">({fmtSize(f.size)})</span>
                        </span>
                      ))}
                    </div>
                  )}

                  <p className="whitespace-pre-wrap">{m.content}</p>

                  {(m.errorType === "no_api_key" || m.errorType === "vision_key_needed") && (
                    <Link
                      href="/settings"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold"
                    >
                      Settings-এ API Key যোগ করুন →
                    </Link>
                  )}

                  {/* Direct 1-Click Connect Links */}
                  {m.connectLinks && m.connectLinks.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-neutral-800 space-y-1.5">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        সরাসরি কানেক্ট লিংক (ক্লিক করুন)
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {m.connectLinks.map((lnk) =>
                          lnk.external || lnk.href.startsWith("/api/") ? (
                            <a
                              key={lnk.href}
                              href={lnk.href}
                              target={lnk.external ? "_blank" : undefined}
                              rel={lnk.external ? "noreferrer" : undefined}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                                lnk.style === "primary"
                                  ? "bg-blue-600 hover:bg-blue-700 text-white shadow-xs"
                                  : "bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-slate-800 dark:text-neutral-200 border border-slate-200 dark:border-neutral-700"
                              }`}
                            >
                              {lnk.label}
                            </a>
                          ) : (
                            <Link
                              key={lnk.href}
                              href={lnk.href}
                              className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold transition ${
                                lnk.style === "primary"
                                  ? "bg-blue-600 hover:bg-blue-700 text-white shadow-xs"
                                  : "bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 text-slate-800 dark:text-neutral-200 border border-slate-200 dark:border-neutral-700"
                              }`}
                            >
                              {lnk.label}
                            </Link>
                          )
                        )}
                      </div>
                    </div>
                  )}

                  {/* Per-Platform Real Video Publish Results */}
                  {m.publishResults && m.publishResults.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-neutral-800 space-y-1.5">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        প্ল্যাটফর্ম আপলোড ফলাফল
                      </p>
                      {m.publishResults.map((pr, idx) => {
                        const pl = PLATFORM_LABELS[pr.platform] ?? { icon: "📡", name: pr.platform };
                        return (
                          <div
                            key={`${m.id}_p_${idx}`}
                            className={`text-xs px-3 py-2 rounded-xl border flex flex-wrap items-center justify-between gap-2 ${
                              pr.ok
                                ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                                : "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200"
                            }`}
                          >
                            <span className="font-semibold">
                              {pl.icon} {pl.name}: {pr.ok ? "পাবলিশ সফল" : pr.status}
                            </span>
                            {pr.postUrl ? (
                              <a href={pr.postUrl} target="_blank" rel="noreferrer" className="underline font-semibold">
                                পোস্ট দেখুন →
                              </a>
                            ) : pr.error ? (
                              <span className="text-[11px] opacity-90">{pr.error}</span>
                            ) : null}
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Created / Edited Software, Images & Videos */}
                  {m.createdFiles && m.createdFiles.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-neutral-800 space-y-2">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        তৈরি / এডিট করা ফাইল ও মিডিয়া ({m.createdFiles.length})
                      </p>
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {m.createdFiles.map((cf, idx) => {
                          const previewUrl = `/api/agent-studio/files/download?path=${encodeURIComponent(cf.path)}&preview=1`;
                          const downloadUrl = `/api/agent-studio/files/download?path=${encodeURIComponent(cf.path)}`;
                          return (
                            <div
                              key={`${m.id}_cf_${idx}`}
                              className="rounded-xl border border-blue-200 dark:border-blue-800/70 bg-blue-50/70 dark:bg-blue-950/30 overflow-hidden"
                            >
                              {cf.category === "image" && (
                                // eslint-disable-next-line @next/next/no-img-element
                                <img
                                  src={previewUrl}
                                  alt={cf.name}
                                  className="w-full max-h-56 object-contain bg-white dark:bg-neutral-950"
                                />
                              )}
                              {cf.category === "video" && (
                                <video
                                  controls
                                  src={previewUrl}
                                  className="w-full max-h-56 bg-black"
                                />
                              )}
                              {cf.category === "audio" && (
                                <div className="p-2 bg-white dark:bg-neutral-950">
                                  <audio controls src={previewUrl} className="w-full" />
                                </div>
                              )}
                              <div className="px-3 py-2 flex flex-wrap items-center justify-between gap-1.5">
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-blue-900 dark:text-blue-200 truncate">
                                    {cf.name}
                                  </p>
                                  <p className="text-[10px] text-blue-700/70 dark:text-blue-300/70 truncate">
                                    {cf.path}
                                  </p>
                                </div>
                                <div className="flex flex-wrap items-center gap-1 shrink-0">
                                  {cf.category === "image" && (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setMarkerTarget({
                                          imageSrc: previewUrl,
                                          imageName: cf.name,
                                          studioPath: cf.path,
                                        })
                                      }
                                      className="text-[10px] font-bold px-2 py-1 rounded-lg bg-rose-600 text-white hover:bg-rose-700 cursor-pointer"
                                    >
                                      মার্ক ও এডিট
                                    </button>
                                  )}
                                  {cf.category === "video" && (
                                    <button
                                      type="button"
                                      disabled={busy}
                                      onClick={() =>
                                        void sendCommand(
                                          `"${cf.path}" ভিডিওটি Facebook, YouTube, WhatsApp ও TikTok (যেগুলো সংযুক্ত আছে) এ আপলোড করো।`
                                        )
                                      }
                                      className="text-[10px] font-bold px-2 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer"
                                    >
                                      পোস্ট করুন
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => handleOpenInStudio(cf.path)}
                                    className="text-[10px] font-bold px-2 py-1 rounded-lg bg-blue-600 text-white hover:bg-blue-700 cursor-pointer"
                                  >
                                    {cf.name.toLowerCase().endsWith(".html") ? "প্রিভিউ" : "খুলুন"}
                                  </button>
                                  <a
                                    href={downloadUrl}
                                    className="text-[10px] font-semibold px-2 py-1 rounded-lg border border-blue-300 dark:border-blue-700 text-blue-800 dark:text-blue-200"
                                  >
                                    ↓
                                  </a>
                                </div>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* Scanned Local Videos */}
                  {m.scannedFiles && m.scannedFiles.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-neutral-800 space-y-1.5">
                      <p className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">
                        ফোল্ডারে পাওয়া ফাইল ({m.scannedFiles.length})
                      </p>
                      <div className="space-y-1 max-h-40 overflow-y-auto">
                        {m.scannedFiles.slice(0, 8).map((sf) => (
                          <div
                            key={sf.fullPath}
                            className="px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-neutral-800/60 border border-slate-200 dark:border-neutral-700 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="truncate font-medium">
                              🎬 {sf.name} <span className="text-[10px] opacity-60">({fmtSize(sf.size)})</span>
                            </span>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                void sendCommand(
                                  `"${sf.fullPath}" ভিডিওটি Facebook, YouTube, WhatsApp ও TikTok (যেগুলো সংযুক্ত আছে) এ আপলোড করো।`
                                )
                              }
                              className="text-[10px] font-semibold px-2 py-1 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700 cursor-pointer shrink-0"
                            >
                              আপলোড করো
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {m.executedActions && m.executedActions.length > 0 && (
                    <div className="pt-2 border-t border-slate-100 dark:border-neutral-800 space-y-1">
                      <p className="text-[10px] font-semibold text-slate-400 uppercase tracking-wider">
                        সম্পন্ন টুল অ্যাকশন ({m.executedActions.length})
                      </p>
                      {m.executedActions.map((act, idx) => (
                        <div
                          key={`${m.id}_a_${idx}`}
                          className={`text-[11px] px-2.5 py-1 rounded-lg border flex items-center justify-between gap-3 ${
                            act.status === "success"
                              ? "bg-emerald-50 dark:bg-emerald-950/30 border-emerald-200 dark:border-emerald-800/60 text-emerald-800 dark:text-emerald-200"
                              : "bg-red-50 dark:bg-red-950/30 border-red-200 dark:border-red-800/60 text-red-800 dark:text-red-200"
                          }`}
                        >
                          <span className="font-semibold truncate">{act.label}</span>
                          <span className="opacity-80 shrink-0 truncate max-w-[180px]">{act.summary}</span>
                        </div>
                      ))}
                    </div>
                  )}

                  {m.providerUsed && (
                    <p className="text-[10px] text-slate-400 font-mono">{m.providerUsed}</p>
                  )}
                </div>
              </div>
            ))}

            {busy && (
              <div className="flex justify-start">
                <div className="px-4 py-2.5 rounded-2xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 text-xs text-slate-500 dark:text-neutral-400">
                  এজেন্ট কাজটি সম্পন্ন করছে (ফাইল তৈরি/স্ক্যান/আপলোড)…
                </div>
              </div>
            )}
            <div ref={endRef} />
          </div>

          {/* Pending Attachments */}
          {(pendingImages.length > 0 || pendingFiles.length > 0 || uploadError || uploadingFiles) && (
            <div className="shrink-0 space-y-2 px-1">
              {uploadingFiles && (
                <p className="text-xs text-blue-600 dark:text-blue-400 font-medium">
                  ফাইল স্টুডিওতে আপলোড হচ্ছে…
                </p>
              )}
              {uploadError && (
                <p className="text-xs text-red-600 dark:text-red-400 font-medium">{uploadError}</p>
              )}
              <div className="flex flex-wrap items-center gap-2">
                {pendingImages.map((im) => (
                  <div key={im.id} className="relative">
                    {/* eslint-disable-next-line @next/next/no-img-element */}
                    <img
                      src={im.dataUrl}
                      alt={im.name}
                      className="w-16 h-16 object-cover rounded-xl border border-slate-300 dark:border-neutral-700"
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setMarkerTarget({ imageSrc: im.dataUrl, imageName: im.name })
                      }
                      title="ছবির নির্দিষ্ট অংশ মার্ক করে এডিট করুন"
                      className="absolute bottom-0.5 left-0.5 right-0.5 text-[9px] font-bold bg-rose-600/90 text-white rounded-md py-0.5 cursor-pointer text-center"
                    >
                      মার্ক করুন
                    </button>
                    <button
                      type="button"
                      onClick={() => setPendingImages((prev) => prev.filter((x) => x.id !== im.id))}
                      className="absolute -top-1.5 -right-1.5 w-5 h-5 rounded-full bg-slate-900 text-white text-[10px] flex items-center justify-center cursor-pointer shadow-sm"
                    >
                      ✕
                    </button>
                  </div>
                ))}
                {pendingFiles.map((f) => (
                  <div
                    key={f.id}
                    className="flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-neutral-800 border border-slate-300 dark:border-neutral-700 text-xs"
                  >
                    <span>{f.category === "video" ? "🎬" : "📄"}</span>
                    <span className="max-w-[160px] truncate font-medium">{f.name}</span>
                    <span className="text-[10px] text-slate-400">({fmtSize(f.size)})</span>
                    <button
                      type="button"
                      onClick={() => setPendingFiles((prev) => prev.filter((x) => x.id !== f.id))}
                      className="text-slate-500 hover:text-red-600 cursor-pointer ml-1"
                    >
                      ✕
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void sendCommand();
            }}
            className="shrink-0 flex items-center gap-1.5 p-2 rounded-2xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 shadow-xs"
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files?.length) {
                  void attachAnyFiles(e.target.files);
                  e.target.value = "";
                }
              }}
            />

            <button
              type="button"
              disabled={uploadingFiles}
              onClick={() => fileInputRef.current?.click()}
              title="যেকোনো ফাইল যুক্ত করুন (ভিডিও, ছবি, PDF, কোড, ডকুমেন্ট)"
              className="w-9 h-9 rounded-xl flex items-center justify-center shrink-0 bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 hover:bg-slate-200 dark:hover:bg-neutral-700 transition cursor-pointer disabled:opacity-50"
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M15.172 7l-6.586 6.586a2 2 0 102.828 2.828l6.414-6.586a4 4 0 00-5.656-5.656l-6.415 6.585a6 6 0 108.486 8.486L20.5 13" />
              </svg>
            </button>

            <button
              type="button"
              onClick={toggleVoice}
              title="মুখে নির্দেশ দিন"
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 transition cursor-pointer ${
                listening
                  ? "bg-red-600 text-white animate-pulse"
                  : "bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300 hover:bg-slate-200 dark:hover:bg-neutral-700"
              }`}
            >
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" />
              </svg>
            </button>

            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onPaste={handlePaste}
              disabled={busy}
              placeholder={
                listening
                  ? "শুনছি... কথা বলুন"
                  : "নির্দেশ লিখুন (ভিডিও আপলোড, সফটওয়্যার তৈরি, ফাইল এডিট) বা ফাইল পেস্ট/অ্যাটাচ করুন..."
              }
              className="flex-1 bg-transparent px-2 py-2 text-sm text-slate-900 dark:text-neutral-100 focus:outline-none min-w-0"
            />

            <button
              type="submit"
              disabled={busy || uploadingFiles || (!input.trim() && pendingImages.length === 0 && pendingFiles.length === 0)}
              className="px-4 h-9 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold hover:opacity-90 disabled:opacity-40 cursor-pointer shrink-0 transition"
            >
              পাঠান
            </button>
          </form>
        </>
      )}

      {markerTarget && (
        <ImageMarkerModal
          imageSrc={markerTarget.imageSrc}
          imageName={markerTarget.imageName}
          studioPath={markerTarget.studioPath}
          onClose={() => setMarkerTarget(null)}
          onSubmitToAgent={(payload) => {
            void handleMarkedSubmit(payload);
          }}
          onQuickEditDone={(newFile) => {
            setStudioRefresh((n) => n + 1);
            setMessages((prev) => [
              ...prev,
              {
                id: nextId("q"),
                role: "assistant",
                content: `মার্ক করা অংশটি FFmpeg দিয়ে তাৎক্ষণিকভাবে এডিট করা হয়েছে: ${newFile.name}`,
                createdFiles: [
                  {
                    path: newFile.path,
                    name: newFile.name,
                    size: newFile.size,
                    isText: false,
                    category: newFile.category,
                  },
                ],
              },
            ]);
          }}
        />
      )}
    </div>
  );
}
