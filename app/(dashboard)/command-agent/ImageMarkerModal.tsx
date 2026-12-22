"use client";

import { useState, useRef, useEffect, useCallback } from "react";

export interface MarkedRegionBox {
  xPct: number;
  yPct: number;
  wPct: number;
  hPct: number;
  note?: string;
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

interface Props {
  imageSrc: string;
  imageName: string;
  studioPath?: string;
  onClose: () => void;
  onSubmitToAgent: (payload: {
    annotatedDataUrl: string;
    regions: MarkedRegionBox[];
    instruction: string;
    studioPath?: string;
    imageName: string;
  }) => void;
  onQuickEditDone?: (newFile: { path: string; name: string; size: number; category: string }) => void;
}

export default function ImageMarkerModal({
  imageSrc,
  imageName,
  studioPath,
  onClose,
  onSubmitToAgent,
  onQuickEditDone,
}: Props) {
  const imgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [boxes, setBoxes] = useState<MarkedRegionBox[]>([]);
  const [draft, setDraft] = useState<MarkedRegionBox | null>(null);
  const [dragging, setDragging] = useState<{ x: number; y: number } | null>(null);
  const [instruction, setInstruction] = useState("");
  const [listening, setListening] = useState(false);
  const [busyQuick, setBusyQuick] = useState(false);
  const [quickErr, setQuickErr] = useState<string | null>(null);

  const redraw = useCallback(() => {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const rect = img.getBoundingClientRect();
    canvas.width = Math.max(1, Math.round(rect.width));
    canvas.height = Math.max(1, Math.round(rect.height));
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);

    const drawBox = (b: MarkedRegionBox, idx?: number, isDraft = false) => {
      const x = (b.xPct / 100) * canvas.width;
      const y = (b.yPct / 100) * canvas.height;
      const w = (b.wPct / 100) * canvas.width;
      const h = (b.hPct / 100) * canvas.height;

      ctx.fillStyle = isDraft ? "rgba(239, 68, 68, 0.16)" : "rgba(239, 68, 68, 0.20)";
      ctx.fillRect(x, y, w, h);
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = isDraft ? 2 : 3;
      if (isDraft) ctx.setLineDash([6, 4]);
      else ctx.setLineDash([]);
      ctx.strokeRect(x, y, w, h);
      ctx.setLineDash([]);

      if (typeof idx === "number") {
        ctx.fillStyle = "#ef4444";
        ctx.beginPath();
        ctx.arc(x + 12, y + 12, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 12px sans-serif";
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        ctx.fillText(String(idx + 1), x + 12, y + 12);
      }
    };

    boxes.forEach((b, i) => drawBox(b, i));
    if (draft) drawBox(draft, undefined, true);
  }, [boxes, draft]);

  useEffect(() => {
    redraw();
    window.addEventListener("resize", redraw);
    return () => window.removeEventListener("resize", redraw);
  }, [redraw]);

  const getPctPoint = (clientX: number, clientY: number) => {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    const x = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const y = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    return { x, y };
  };

  const startDrag = (clientX: number, clientY: number) => {
    const p = getPctPoint(clientX, clientY);
    setDragging(p);
    setDraft({ xPct: p.x, yPct: p.y, wPct: 0, hPct: 0 });
  };

  const moveDrag = (clientX: number, clientY: number) => {
    if (!dragging) return;
    const p = getPctPoint(clientX, clientY);
    setDraft({
      xPct: Math.min(dragging.x, p.x),
      yPct: Math.min(dragging.y, p.y),
      wPct: Math.abs(p.x - dragging.x),
      hPct: Math.abs(p.y - dragging.y),
    });
  };

  const endDrag = () => {
    if (draft && draft.wPct >= 1.5 && draft.hPct >= 1.5) {
      setBoxes((prev) => [...prev, draft]);
    }
    setDragging(null);
    setDraft(null);
  };

  const exportAnnotatedDataUrl = (): string => {
    const img = imgRef.current;
    if (!img) return imageSrc;
    const out = document.createElement("canvas");
    const natW = img.naturalWidth || 1000;
    const natH = img.naturalHeight || 1000;
    out.width = Math.min(natW, 1400);
    out.height = Math.round((natH / natW) * out.width);
    const ctx = out.getContext("2d");
    if (!ctx) return imageSrc;

    ctx.drawImage(img, 0, 0, out.width, out.height);
    boxes.forEach((b, i) => {
      const x = (b.xPct / 100) * out.width;
      const y = (b.yPct / 100) * out.height;
      const w = (b.wPct / 100) * out.width;
      const h = (b.hPct / 100) * out.height;
      ctx.strokeStyle = "#ef4444";
      ctx.lineWidth = Math.max(4, Math.round(out.width * 0.004));
      ctx.strokeRect(x, y, w, h);
      ctx.fillStyle = "rgba(239, 68, 68, 0.14)";
      ctx.fillRect(x, y, w, h);
      ctx.fillStyle = "#ef4444";
      ctx.fillRect(x, Math.max(0, y - 24), 28, 24);
      ctx.fillStyle = "#fff";
      ctx.font = "bold 15px sans-serif";
      ctx.fillText(String(i + 1), x + 9, Math.max(17, y - 7));
    });

    try {
      return out.toDataURL("image/png");
    } catch {
      return imageSrc;
    }
  };

  const toggleVoice = () => {
    const win = window as unknown as {
      SpeechRecognition?: new () => SpeechRecognitionInstance;
      webkitSpeechRecognition?: new () => SpeechRecognitionInstance;
    };
    const SR = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!SR) {
      alert("আপনার ব্রাউজারে ভয়েস ইনপুট সাপোর্ট নেই। Chrome বা Edge ব্যবহার করুন।");
      return;
    }
    const rec = new SR();
    rec.lang = "bn-BD";
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    rec.onresult = (event) => {
      const t = event.results?.[0]?.[0]?.transcript?.trim();
      if (t) setInstruction((prev) => (prev ? `${prev} ${t}` : t));
    };
    rec.onerror = () => setListening(false);
    rec.onend = () => setListening(false);
    setListening(true);
    rec.start();
  };

  const handleQuickFfmpeg = async (op: "blur_region" | "crop") => {
    if (!studioPath || boxes.length === 0) return;
    setBusyQuick(true);
    setQuickErr(null);
    try {
      const res = await fetch("/api/agent-studio/media-edit", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "image_edit",
          sourceType: "studio",
          filePath: studioPath,
          operation: op,
          region: boxes[boxes.length - 1],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setQuickErr(data.message || "এডিট ব্যর্থ হয়েছে।");
        return;
      }
      if (data.file && onQuickEditDone) {
        onQuickEditDone(data.file);
      }
      onClose();
    } catch {
      setQuickErr("নেটওয়ার্ক ত্রুটি হয়েছে।");
    } finally {
      setBusyQuick(false);
    }
  };

  const handleSend = () => {
    const text = instruction.trim() || "লাল মার্ক করা অংশটি সুন্দরভাবে পরিবর্তন ও পরিষ্কার করে দাও।";
    onSubmitToAgent({
      annotatedDataUrl: exportAnnotatedDataUrl(),
      regions: boxes,
      instruction: text,
      studioPath,
      imageName,
    });
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/75 backdrop-blur-xs flex items-center justify-center p-3">
      <div className="bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 rounded-2xl w-full max-w-3xl max-h-[92vh] flex flex-col overflow-hidden shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-slate-200 dark:border-neutral-800 shrink-0">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              ✏️ ছবির যেকোনো অংশ মার্ক করে কাস্টমাইজ করুন
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400">
              ছবির ওপর মাউস/আঙুল দিয়ে টেনে লাল বক্স আঁকুন, তারপর লিখে বা মুখে বলে পরিবর্তন নির্দেশ দিন।
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-8 h-8 rounded-lg hover:bg-slate-100 dark:hover:bg-neutral-800 text-slate-500 cursor-pointer"
          >
            ✕
          </button>
        </div>

        {/* Interactive Image + Canvas Overlay */}
        <div className="flex-1 overflow-auto p-3 flex items-center justify-center bg-slate-100 dark:bg-neutral-950 min-h-[240px]">
          <div className="relative inline-block max-w-full select-none">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              ref={imgRef}
              src={imageSrc}
              alt={imageName}
              onLoad={redraw}
              draggable={false}
              className="max-h-[50vh] max-w-full rounded-xl block"
            />
            <canvas
              ref={canvasRef}
              className="absolute inset-0 cursor-crosshair touch-none rounded-xl"
              onMouseDown={(e) => startDrag(e.clientX, e.clientY)}
              onMouseMove={(e) => moveDrag(e.clientX, e.clientY)}
              onMouseUp={endDrag}
              onMouseLeave={endDrag}
              onTouchStart={(e) => {
                const t = e.touches[0];
                if (t) startDrag(t.clientX, t.clientY);
              }}
              onTouchMove={(e) => {
                const t = e.touches[0];
                if (t) moveDrag(t.clientX, t.clientY);
              }}
              onTouchEnd={endDrag}
            />
          </div>
        </div>

        {/* Controls */}
        <div className="p-3.5 border-t border-slate-200 dark:border-neutral-800 space-y-2.5 shrink-0">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
            <span className="font-semibold text-slate-600 dark:text-neutral-300">
              মার্ক করা অংশ: {boxes.length}টি
            </span>
            <div className="flex flex-wrap items-center gap-1.5">
              {boxes.length > 0 && studioPath && (
                <>
                  <button
                    type="button"
                    disabled={busyQuick}
                    onClick={() => void handleQuickFfmpeg("blur_region")}
                    className="px-2.5 py-1 rounded-lg bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-200 font-semibold cursor-pointer"
                  >
                    তাৎক্ষণিক ব্লার
                  </button>
                  <button
                    type="button"
                    disabled={busyQuick}
                    onClick={() => void handleQuickFfmpeg("crop")}
                    className="px-2.5 py-1 rounded-lg bg-sky-100 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200 font-semibold cursor-pointer"
                  >
                    তাৎক্ষণিক ক্রপ
                  </button>
                </>
              )}
              <button
                type="button"
                disabled={boxes.length === 0}
                onClick={() => setBoxes((prev) => prev.slice(0, -1))}
                className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-neutral-700 disabled:opacity-40 cursor-pointer"
              >
                আনডু
              </button>
              <button
                type="button"
                disabled={boxes.length === 0}
                onClick={() => setBoxes([])}
                className="px-2.5 py-1 rounded-lg border border-slate-300 dark:border-neutral-700 disabled:opacity-40 cursor-pointer"
              >
                সব মুছুন
              </button>
            </div>
          </div>

          {quickErr && (
            <p className="text-xs text-red-600 dark:text-red-400">{quickErr}</p>
          )}

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={toggleVoice}
              title="মুখে নির্দেশ বলুন"
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer ${
                listening
                  ? "bg-red-600 text-white animate-pulse"
                  : "bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300"
              }`}
            >
              🎤
            </button>
            <input
              type="text"
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              placeholder={
                listening
                  ? "শুনছি... কথা বলুন"
                  : "যেমন: এই লাল ১ নম্বর কর্নারটা পরিবর্তন করে পরিষ্কার সাদা ব্যাকগ্রাউন্ড দাও..."
              }
              className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs focus:outline-none focus:border-blue-500"
            />
            <button
              type="button"
              onClick={handleSend}
              className="px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-bold cursor-pointer shrink-0"
            >
              এজেন্টে পাঠান →
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
