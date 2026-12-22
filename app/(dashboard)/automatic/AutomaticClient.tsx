"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import SystemMapGuide from "../SystemMapGuide";

interface OverviewData {
  workspace: { id: string; name: string; role: string };
  agent: {
    id: string;
    name: string;
    isActive: boolean;
    allowActions: boolean;
    personality: string;
    languageMode: string;
  } | null;
  mode: "practice" | "live";
  mediaCapabilities?: {
    imageVisionReady: boolean;
    voiceTranscriptionReady: boolean;
    providers: string[];
  };
  stats: {
    totalConversations: number;
    aiHandled: number;
    humanStepped: number;
    aiOnlyPercent: number;
    openConversations: number;
    resolvedConversations: number;
    totalOrders: number;
    pendingOrders: number;
    totalRevenue: string;
    totalLeads: number;
    totalProducts: number;
    connectedChannels: number;
    knowledgeItems: number;
    pendingApprovals: number;
  };
  channels: Array<{
    id: string;
    channelType: string;
    displayName: string;
    status: string;
    aiReplyEnabled: boolean;
  }>;
  recentOrders: Array<{
    id: string;
    orderNumber: string;
    customerName: string;
    customerPhone: string;
    status: string;
    totalAmount: string;
    courierTrackingCode: string | null;
    createdAt: string;
  }>;
  recentProducts: Array<{
    id: string;
    name: string;
    slug: string;
    price: string;
    stockQuantity: number;
    isActive: boolean;
  }>;
  abandonedLeads: Array<{
    id: string;
    name: string;
    phone: string | null;
    stage: string;
    dealValue: string | null;
    notes: string | null;
    createdAt: string;
  }>;
  escalations: Array<{
    id: string;
    status: string;
    mode: string;
    lastMessageAt: string;
    contactName: string | null;
    contactRef: string | null;
  }>;
  alerts: Array<{
    id: string;
    actionLabel: string;
    toolName: string | null;
    status: string;
    createdAt: string;
  }>;
  rules: Array<{
    id: string;
    ruleText: string;
    ruleType: string;
    isActive: boolean;
  }>;
}

const VIDEO_MATCH_ITEMS: Array<{ title: string; status: "matched" | "partial"; note: string; href?: string }> = [
  { title: "কাস্টমারের ছবি ও স্ক্রিনশট বুঝে ক্যাটালগ ম্যাচ", status: "matched", note: "provider.ts-এর ইমেজ স্ট্রিপিং বাগ ফিক্স করা হয়েছে + WhatsApp media ID ডাউনলোড ও লাইভ products ক্যাটালগ যুক্ত।" },
  { title: "কাস্টমারের ভয়েস মেসেজ বুঝে বাংলায় উত্তর (Voice STT)", status: "matched", note: "lib/ai/media-intake.ts দিয়ে Gemini / Groq Whisper / OpenAI Whisper-এ আসল ভয়েস ট্রান্সক্রিপশন চালু।" },
  { title: "স্প্যাম/উল্টাপাল্টা কথা অটো-পজ ও অভিযোগে অটো-এস্কেলেশন", status: "matched", note: "process-message-job.ts-এ স্প্যাম হলে paused ও অভিযোগ/রিফান্ড হলে human মোডে অটো-সুইচ যুক্ত।" },
  { title: "কুপন কোড যাচাই ও '.' (ডট) হ্যান্ডওভার (FB + WA)", status: "matched", note: "apply_coupon ডিসপ্যাচ ও WhatsApp-এ '.' ডট টগল দুটোই চালু করা হয়েছে।" },
  { title: "ইনবক্সের পাশে AI Copilot (সারাংশ ও সাজেস্ট রিপ্লাই)", status: "matched", note: "/api/inbox/copilot দিয়ে সারাংশ ও ড্রাফট রিপ্লাই চালু আছে।", href: "/inbox" },
  { title: "নিজস্ব প্রোডাক্ট পেজ ও অর্ডার ট্র্যাকিং পেজ", status: "matched", note: "/p/[slug] এবং /orders/track/[orderNumber] পেজ লাইভ আছে।", href: "/orders" },
  { title: "সম্পূর্ণ OMS, ফ্রড চেক ও Steadfast কুরিয়ার বুকিং", status: "matched", note: "Pending → Delivered ধাপ, ফোন নম্বর ফ্রড স্কোর ও বুকিং রুট তৈরি আছে।", href: "/orders" },
  { title: "প্র্যাকটিস / লাইভ মোড (ছবি ও ভয়েস টেস্টসহ)", status: "matched", note: "এই '/automatic' পেজের প্র্যাকটিস ট্যাবে টেক্সট, ছবি ও আসল ভয়েস রেকর্ড দিয়ে টেস্ট করুন।" },
  { title: "AI একাই কতটা সামলাল (% AI ONLY) ও সাপোর্ট এস্কেলেশন", status: "matched", note: "এই '/automatic' পেজে রিয়েল Postgres ডেটা থেকে দেখানো হচ্ছে।" },
  { title: "Chrome Extension (Meta Business Suite সাইডবার)", status: "partial", note: "এটি একটি আলাদা ব্রাউজার এক্সটেনশন প্রজেক্ট — এখনো তৈরি করা হয়নি।" },
  { title: "২৪ ঘণ্টায় অ্যাডভান্সড ক্যাশিং বিলিং (পয়সা-ভিত্তিক মিটারিং)", status: "partial", note: "বর্তমানে আপনি Settings-এ নিজের ১টি BYO API Key ব্যবহার করেন (মাসিক ফি ছাড়া)।" },
  { title: "কুরিয়ার লাইভ ওয়েবহুক অটো-আপডেট + রিভিউ রিকোয়েস্ট", status: "partial", note: "বুকিং মেসেজ যায়; Steadfast/Pathao-এর লাইভ কী দিলে ও অটো-ক্রন সেট করলে ডেলিভারি পরের মেসেজ অটো যাবে।" },
];

export default function AutomaticClient() {
  const [tab, setTab] = useState<"overview" | "practice" | "teach" | "orders" | "followup" | "compare">("overview");
  const [data, setData] = useState<OverviewData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [toggling, setToggling] = useState(false);

  // Practice simulator state (Text + Image + Voice!)
  const [simMsgs, setSimMsgs] = useState<
    Array<{
      role: "user" | "assistant";
      content: string;
      imagePreview?: string;
      transcript?: string;
      badge?: string;
    }>
  >([]);
  const [simInput, setSimInput] = useState("");
  const [simImage, setSimImage] = useState<string | null>(null);
  const [simAudio, setSimAudio] = useState<string | null>(null);
  const [recording, setRecording] = useState(false);
  const [simBusy, setSimBusy] = useState(false);
  const imgInputRef = useRef<HTMLInputElement | null>(null);
  const audInputRef = useRef<HTMLInputElement | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);

  // Teach state
  const [faqTitle, setFaqTitle] = useState("");
  const [faqContent, setFaqContent] = useState("");
  const [ruleText, setRuleText] = useState("");
  const [teaching, setTeaching] = useState(false);

  // Fraud check state
  const [fraudPhone, setFraudPhone] = useState("");
  const [fraudResult, setFraudResult] = useState<{
    labelBn: string;
    riskScore: number;
    totalOrders: number;
    delivered: number;
    cancelled: number;
    returned: number;
  } | null>(null);
  const [fraudBusy, setFraudBusy] = useState(false);

  const loadOverview = useCallback(async () => {
    try {
      const res = await fetch("/api/automatic/overview", { cache: "no-store" });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.message || "ডাটা লোড করা যায়নি।");
        return;
      }
      setData(json as OverviewData);
      setError(null);
    } catch {
      setError("নেটওয়ার্ক ত্রুটির কারণে অটোমেটিক ডাটা লোড হয়নি।");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/automatic/overview", { cache: "no-store" })
      .then(async (res) => {
        const json = await res.json().catch(() => ({}));
        if (cancelled) return;
        if (!res.ok) {
          setError(json.message || "ডাটা লোড করা যায়নি।");
          return;
        }
        setData(json as OverviewData);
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

  const handleToggleMode = async () => {
    if (!data) return;
    const nextMode = data.mode === "live" ? "practice" : "live";
    setToggling(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/automatic/practice", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mode: nextMode }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.message || "মোড বদলানো যায়নি।");
        return;
      }
      setNotice(
        nextMode === "live"
          ? "AI এজেন্ট এখন LIVE মোডে চালু আছে!"
          : "AI এজেন্ট এখন PRACTICE (টেস্ট) মোডে রাখা হয়েছে — আসল কাস্টমারকে রিপ্লাই যাবে না।"
      );
      await loadOverview();
    } finally {
      setToggling(false);
    }
  };

  const readAsDataUrl = (file: Blob): Promise<string> =>
    new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ""));
      reader.onerror = () => reject(new Error("ফাইল পড়া যায়নি"));
      reader.readAsDataURL(file);
    });

  const toggleVoiceRecord = async () => {
    if (recording && recorderRef.current) {
      recorderRef.current.stop();
      setRecording(false);
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (ev) => {
        if (ev.data.size > 0) chunksRef.current.push(ev.data);
      };
      mr.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
        const dataUrl = await readAsDataUrl(blob);
        setSimAudio(dataUrl);
      };
      recorderRef.current = mr;
      mr.start();
      setRecording(true);
      setError(null);
    } catch {
      setError("মাইক্রোফোন অ্যাক্সেস পাওয়া যায়নি। ব্রাউজার পারমিশন চেক করুন অথবা অডিও ফাইল আপলোড করুন।");
    }
  };

  const handleSimulate = async (e: React.FormEvent) => {
    e.preventDefault();
    const text = simInput.trim();
    if ((!text && !simImage && !simAudio) || simBusy) return;

    const userLabel =
      text ||
      (simAudio ? "🎤 [কাস্টমার ভয়েস মেসেজ পাঠিয়েছেন]" : "🖼️ [কাস্টমার একটি পণ্যের ছবি পাঠিয়েছেন]");
    const nextMsgs = [
      ...simMsgs,
      { role: "user" as const, content: userLabel, imagePreview: simImage || undefined },
    ];
    const imageToSend = simImage;
    const audioToSend = simAudio;
    setSimMsgs(nextMsgs);
    setSimInput("");
    setSimImage(null);
    setSimAudio(null);
    setSimBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/automatic/practice", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerMessage: text,
          imageDataUrl: imageToSend || undefined,
          audioDataUrl: audioToSend || undefined,
          history: simMsgs.slice(-10).map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.message || "টেস্ট রিপ্লাই তৈরি হয়নি।");
        return;
      }
      const badge =
        json.suggestedAction === "escalate_human"
          ? "🚨 সাপোর্ট টিকিটে এস্কেলেটেড (Human)"
          : json.suggestedAction === "pause_spam"
          ? "⏸️ স্প্যাম ডিটেক্টেড — AI পজড"
          : json.imageAnalyzed
          ? "🖼️ ছবি বিশ্লেষণ সম্পন্ন"
          : undefined;
      setSimMsgs([
        ...nextMsgs,
        {
          role: "assistant",
          content: json.reply,
          transcript: json.transcript,
          badge,
        },
      ]);
    } finally {
      setSimBusy(false);
    }
  };

  const handleTeachFaq = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!faqTitle.trim() || !faqContent.trim()) return;
    setTeaching(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/automatic/teach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "knowledge", title: faqTitle, content: faqContent, sourceType: "faq" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.message || "সেভ করা যায়নি।");
        return;
      }
      setFaqTitle("");
      setFaqContent("");
      setNotice("নতুন উত্তর সফলভাবে AI-কে শেখানো হয়েছে!");
      await loadOverview();
    } finally {
      setTeaching(false);
    }
  };

  const handleTeachRule = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ruleText.trim()) return;
    setTeaching(true);
    setError(null);
    setNotice(null);
    try {
      const res = await fetch("/api/automatic/teach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ kind: "rule", ruleText, ruleType: "guardrail" }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        setError(json.message || "নিয়ম সেভ করা যায়নি।");
        return;
      }
      setRuleText("");
      setNotice("নতুন ব্যবসায়িক নিয়ম যুক্ত হয়েছে!");
      await loadOverview();
    } finally {
      setTeaching(false);
    }
  };

  const handleFraudCheck = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!fraudPhone.trim()) return;
    setFraudBusy(true);
    setFraudResult(null);
    try {
      const res = await fetch(`/api/orders/fraud-check?phone=${encodeURIComponent(fraudPhone.trim())}`);
      const json = await res.json().catch(() => ({}));
      if (res.ok) setFraudResult(json);
      else setError(json.error || "ফ্রড চেক করা যায়নি।");
    } finally {
      setFraudBusy(false);
    }
  };

  const aiPct = data?.stats.aiOnlyPercent ?? 0;

  return (
    <div className="p-4 md:p-6 max-w-6xl mx-auto space-y-4">
      {/* Header + Live/Practice Switch */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-200 dark:border-neutral-800 pb-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="inline-flex items-center justify-center w-8 h-8 rounded-xl bg-emerald-600 text-white text-sm font-black">
              ⚡
            </span>
            <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
              অটোমেটিক — AI বিজনেস কন্ট্রোল প্লেন
            </h1>
          </div>
          <p className="text-xs text-slate-500 dark:text-neutral-400 mt-1">
            সব ইনবক্স, প্র্যাকটিস মোড, এজেন্ট ট্রেনিং, অর্ডার/কুরিয়ার, ফলো-আপ ও সাপোর্ট এস্কেলেশন এক জায়গায়।
          </p>
        </div>

        <button
          type="button"
          disabled={toggling || !data}
          onClick={() => void handleToggleMode()}
          className={`px-4 py-2 rounded-full text-xs font-bold flex items-center gap-2 cursor-pointer transition shrink-0 shadow-xs ${
            data?.mode === "live"
              ? "bg-emerald-600 hover:bg-emerald-700 text-white"
              : "bg-amber-500 hover:bg-amber-600 text-white"
          }`}
        >
          <span className="w-2 h-2 rounded-full bg-white animate-pulse" />
          {data?.mode === "live" ? "LIVE মোড (ক্লিক করলে Practice)" : "PRACTICE মোড (ক্লিক করলে LIVE)"}
        </button>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {(
          [
            ["overview", "📊 ওভারভিউ"],
            ["practice", "🧪 প্র্যাকটিস টেস্ট"],
            ["teach", "🎓 এজেন্টকে শেখান"],
            ["orders", "📦 অর্ডার ও প্রোডাক্ট"],
            ["followup", "🎯 লিড ও ফলো-আপ"],
            ["compare", "🎫 টিকিট ও ভিডিও তুলনা"],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            onClick={() => setTab(key)}
            className={`px-3 py-1.5 rounded-xl text-xs font-semibold cursor-pointer transition ${
              tab === key
                ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                : "bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 text-slate-600 dark:text-neutral-300 hover:bg-slate-50 dark:hover:bg-neutral-800"
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div className="px-3.5 py-2.5 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-xs text-red-700 dark:text-red-300">
          {error}
        </div>
      )}
      {notice && (
        <div className="px-3.5 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-xs text-emerald-700 dark:text-emerald-300">
          {notice}
        </div>
      )}

      {loading ? (
        <div className="p-10 text-center text-xs text-slate-400">লোড হচ্ছে…</div>
      ) : !data ? null : (
        <>
          {/* TAB 1: OVERVIEW */}
          {tab === "overview" && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 lg:grid-cols-3 gap-4">
                {/* % AI ONLY Donut Card */}
                <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 flex flex-col items-center justify-center text-center gap-3">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    AI একাই কতটা সামলাল
                  </h2>
                  <div
                    className="w-32 h-32 rounded-full flex items-center justify-center relative"
                    style={{
                      background: `conic-gradient(#0284c7 ${aiPct * 3.6}deg, #d97706 ${aiPct * 3.6}deg 360deg)`,
                    }}
                  >
                    <div className="w-24 h-24 rounded-full bg-white dark:bg-neutral-900 flex flex-col items-center justify-center">
                      <span className="text-2xl font-black text-slate-900 dark:text-white">{aiPct}%</span>
                      <span className="text-[10px] font-bold text-slate-400 uppercase">AI Only</span>
                    </div>
                  </div>
                  <div className="w-full text-xs space-y-1">
                    <div className="flex justify-between px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/40 text-sky-900 dark:text-sky-200">
                      <span>🤖 AI একাই সামলেছে</span>
                      <span className="font-bold">{data.stats.aiHandled}</span>
                    </div>
                    <div className="flex justify-between px-2 py-1 rounded-lg bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200">
                      <span>👤 মানুষ হস্তক্ষেপ করেছে</span>
                      <span className="font-bold">{data.stats.humanStepped}</span>
                    </div>
                  </div>
                </div>

                {/* Live KPI Grid */}
                <div className="lg:col-span-2 grid grid-cols-2 sm:grid-cols-3 gap-3">
                  {[
                    { label: "মোট কথোপকথন", val: data.stats.totalConversations, href: "/inbox" },
                    { label: "খোলা চ্যাট", val: data.stats.openConversations, href: "/inbox" },
                    { label: "মোট অর্ডার", val: data.stats.totalOrders, href: "/orders" },
                    { label: "পেন্ডিং অর্ডার", val: data.stats.pendingOrders, href: "/orders" },
                    { label: "মোট বিক্রি (৳)", val: data.stats.totalRevenue, href: "/orders" },
                    { label: "সক্রিয় লিড", val: data.stats.totalLeads, href: "/leads" },
                    { label: "প্রোডাক্ট", val: data.stats.totalProducts, href: "/orders" },
                    { label: "সংযুক্ত চ্যানেল", val: data.stats.connectedChannels, href: "/channels" },
                    { label: "পেন্ডিং অনুমোদন", val: data.stats.pendingApprovals, href: "/command-agent?tab=ads" },
                  ].map((k) => (
                    <Link
                      key={k.label}
                      href={k.href}
                      className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3.5 hover:border-blue-400 transition block"
                    >
                      <p className="text-[11px] font-medium text-slate-500 dark:text-neutral-400">{k.label}</p>
                      <p className="text-xl font-black text-slate-900 dark:text-white mt-1">{k.val}</p>
                    </Link>
                  ))}
                </div>
              </div>

              {/* Multimodal Readiness Status Pills */}
              <div className="flex flex-wrap gap-2">
                <span
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold border ${
                    data.mediaCapabilities?.imageVisionReady
                      ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                      : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200"
                  }`}
                >
                  {data.mediaCapabilities?.imageVisionReady ? "✅ ছবি বোঝা চালু (Vision)" : "⚠️ ছবি বুঝতে Gemini/OpenAI কী লাগবে"}
                </span>
                <span
                  className={`px-3 py-1.5 rounded-full text-[11px] font-bold border ${
                    data.mediaCapabilities?.voiceTranscriptionReady
                      ? "bg-emerald-50 dark:bg-emerald-950/40 border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200"
                      : "bg-amber-50 dark:bg-amber-950/40 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-200"
                  }`}
                >
                  {data.mediaCapabilities?.voiceTranscriptionReady ? "✅ ভয়েস বোঝা চালু (STT)" : "⚠️ ভয়েস বুঝতে Gemini/Groq/OpenAI কী লাগবে"}
                </span>
                <span className="px-3 py-1.5 rounded-full text-[11px] font-bold border bg-sky-50 dark:bg-sky-950/40 border-sky-200 dark:border-sky-800 text-sky-800 dark:text-sky-200">
                  ✅ ডট (.) হ্যান্ডওভার (FB + WA)
                </span>
                <span className="px-3 py-1.5 rounded-full text-[11px] font-bold border bg-violet-50 dark:bg-violet-950/40 border-violet-200 dark:border-violet-800 text-violet-800 dark:text-violet-200">
                  ✅ স্প্যাম অটো-পজ ও রিফান্ড এস্কেলেশন
                </span>
              </div>

              {/* Quick Navigation Shortcuts */}
              <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
                <Link href="/inbox" className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 text-xs font-bold hover:border-blue-400">
                  💬 ইউনিফাইড ইনবক্স →
                </Link>
                <Link href="/command-agent" className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 text-xs font-bold hover:border-blue-400">
                  🤖 কমান্ড এজেন্ট ও এডিটর →
                </Link>
                <Link href="/command-agent?tab=video" className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 text-xs font-bold hover:border-blue-400">
                  🎬 ভিডিও অটো-আপলোড →
                </Link>
                <Link href="/command-agent?tab=ads" className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-3 text-xs font-bold hover:border-blue-400">
                  📢 অ্যাড ও অনুমোদন →
                </Link>
              </div>

              <SystemMapGuide />
            </div>
          )}

          {/* TAB 2: PRACTICE SIMULATOR (Text + Image + Voice!) */}
          {tab === "practice" && (
            <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex flex-col gap-3 min-h-[440px]">
              <div>
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  🧪 প্র্যাকটিস মোড — টেক্সট, ছবি ও ভয়েস দিয়ে AI পরীক্ষা করুন
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-neutral-400">
                  কাস্টমারের মতো একটি পণ্যের ছবি আপলোড করুন অথবা মাইকে ভয়েস রেকর্ড করুন — AI আপনার আসল ক্যাটালগ ও নলেজবেস থেকে উত্তর দেবে।
                </p>
              </div>

              <div className="flex-1 overflow-y-auto space-y-2.5 p-3 rounded-xl bg-slate-50 dark:bg-neutral-950 min-h-[260px]">
                {simMsgs.length === 0 ? (
                  <p className="text-xs text-slate-400 text-center py-10">
                    টেস্ট করতে লিখুন, ছবি দিন অথবা 🎤 ভয়েস রেকর্ড করে পাঠান।
                  </p>
                ) : (
                  simMsgs.map((m, i) => (
                    <div key={i} className={`flex ${m.role === "user" ? "justify-end" : "justify-start"}`}>
                      <div
                        className={`max-w-[82%] px-3.5 py-2.5 rounded-2xl text-xs whitespace-pre-wrap space-y-1.5 ${
                          m.role === "user"
                            ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                            : "bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 text-slate-800 dark:text-neutral-100"
                        }`}
                      >
                        {m.imagePreview && (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={m.imagePreview} alt="test" className="w-36 h-36 object-cover rounded-xl" />
                        )}
                        {m.transcript && (
                          <p className="text-[10px] px-2 py-1 rounded-lg bg-sky-50 dark:bg-sky-950/60 text-sky-800 dark:text-sky-200 font-medium">
                            🎤 এজেন্ট শুনেছে: &quot;{m.transcript}&quot;
                          </p>
                        )}
                        {m.badge && (
                          <p className="text-[10px] font-bold text-amber-700 dark:text-amber-300">{m.badge}</p>
                        )}
                        <p>{m.content}</p>
                      </div>
                    </div>
                  ))
                )}
                {simBusy && <p className="text-xs text-slate-400">AI ছবি/ভয়েস বিশ্লেষণ করে ভাবছে…</p>}
              </div>

              {(simImage || simAudio) && (
                <div className="flex flex-wrap items-center gap-2 px-1 text-xs">
                  {simImage && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-blue-50 dark:bg-blue-950/50 border border-blue-200 dark:border-blue-800">
                      🖼️ ছবি প্রস্তুত
                      <button type="button" onClick={() => setSimImage(null)} className="text-red-500 cursor-pointer">✕</button>
                    </span>
                  )}
                  {simAudio && (
                    <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg bg-emerald-50 dark:bg-emerald-950/50 border border-emerald-200 dark:border-emerald-800">
                      🎤 ভয়েস প্রস্তুত
                      <button type="button" onClick={() => setSimAudio(null)} className="text-red-500 cursor-pointer">✕</button>
                    </span>
                  )}
                </div>
              )}

              <form onSubmit={handleSimulate} className="flex items-center gap-1.5">
                <input
                  ref={imgInputRef}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setSimImage(await readAsDataUrl(f));
                    e.target.value = "";
                  }}
                />
                <input
                  ref={audInputRef}
                  type="file"
                  accept="audio/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setSimAudio(await readAsDataUrl(f));
                    e.target.value = "";
                  }}
                />
                <button
                  type="button"
                  title="পণ্যের ছবি দিয়ে টেস্ট করুন"
                  onClick={() => imgInputRef.current?.click()}
                  className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 cursor-pointer shrink-0"
                >
                  🖼️
                </button>
                <button
                  type="button"
                  title={recording ? "রেকর্ডিং বন্ধ করুন" : "মাইকে ভয়েস রেকর্ড করুন"}
                  onClick={() => void toggleVoiceRecord()}
                  className={`w-9 h-9 rounded-xl cursor-pointer shrink-0 ${
                    recording ? "bg-red-600 text-white animate-pulse" : "bg-slate-100 dark:bg-neutral-800"
                  }`}
                >
                  🎤
                </button>
                <button
                  type="button"
                  title="অডিও ফাইল আপলোড করুন"
                  onClick={() => audInputRef.current?.click()}
                  className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-neutral-800 hover:bg-slate-200 dark:hover:bg-neutral-700 cursor-pointer shrink-0 text-xs"
                >
                  📎
                </button>
                <input
                  type="text"
                  value={simInput}
                  onChange={(e) => setSimInput(e.target.value)}
                  placeholder={recording ? "রেকর্ডিং চলছে... থামাতে মাইকে চাপুন" : "কাস্টমার হয়ে লিখুন, ছবি দিন বা ভয়েস পাঠান..."}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs min-w-0"
                />
                <button
                  type="submit"
                  disabled={simBusy || (!simInput.trim() && !simImage && !simAudio)}
                  className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  টেস্ট করুন
                </button>
              </form>
            </div>
          )}

          {/* TAB 3: TEACH AGENT */}
          {tab === "teach" && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <form
                onSubmit={handleTeachFaq}
                className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3"
              >
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  📘 নতুন উত্তর / পণ্য তথ্য শেখান
                </h2>
                <input
                  required
                  type="text"
                  value={faqTitle}
                  onChange={(e) => setFaqTitle(e.target.value)}
                  placeholder="বিষয় / প্রশ্ন (যেমন: ডেলিভারি চার্জ ও সময়)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                />
                <textarea
                  required
                  rows={4}
                  value={faqContent}
                  onChange={(e) => setFaqContent(e.target.value)}
                  placeholder="AI ঠিক কী উত্তর দেবে তা সহজ বাংলায় লিখুন..."
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                />
                <button
                  type="submit"
                  disabled={teaching}
                  className="px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold hover:bg-emerald-700 cursor-pointer"
                >
                  {teaching ? "সেভ হচ্ছে…" : "AI-কে শেখান"}
                </button>
              </form>

              <div className="space-y-4">
                <form
                  onSubmit={handleTeachRule}
                  className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-3"
                >
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    🛡️ নতুন ব্যবসায়িক নিয়ম যোগ করুন
                  </h2>
                  <textarea
                    required
                    rows={2}
                    value={ruleText}
                    onChange={(e) => setRuleText(e.target.value)}
                    placeholder="যেমন: কোনো অবস্থাতেই ৫০০ টাকার নিচে অর্ডার নেবে না।"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={teaching}
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                  >
                    নিয়ম সেভ করুন
                  </button>
                </form>

                <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2">
                  <p className="text-xs font-bold text-slate-700 dark:text-neutral-200">
                    চালু নিয়মসমূহ ({data.rules.length})
                  </p>
                  {data.rules.length === 0 ? (
                    <p className="text-[11px] text-slate-400">এখনো কোনো বিশেষ নিয়ম যোগ করা হয়নি।</p>
                  ) : (
                    <ul className="space-y-1 text-xs text-slate-600 dark:text-neutral-300">
                      {data.rules.map((r) => (
                        <li key={r.id} className="px-2.5 py-1.5 rounded-lg bg-slate-50 dark:bg-neutral-800">
                          • {r.ruleText}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: ORDERS, PRODUCTS & FRAUD CHECK */}
          {tab === "orders" && (
            <div className="space-y-4">
              {/* Fraud Check */}
              <form
                onSubmit={handleFraudCheck}
                className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2.5"
              >
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  🛡️ পার্সেল পাঠানোর আগে কাস্টমার ফ্রড চেক
                </h2>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={fraudPhone}
                    onChange={(e) => setFraudPhone(e.target.value)}
                    placeholder="ফোন নম্বর লিখুন (যেমন 017XXXXXXXX)"
                    className="flex-1 px-3 py-2 rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-950 text-xs"
                  />
                  <button
                    type="submit"
                    disabled={fraudBusy}
                    className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold cursor-pointer"
                  >
                    {fraudBusy ? "চেক হচ্ছে…" : "যাচাই করুন"}
                  </button>
                </div>
                {fraudResult && (
                  <div className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-neutral-800 text-xs flex flex-wrap gap-x-4 gap-y-1">
                    <span className="font-bold">{fraudResult.labelBn}</span>
                    <span>রিস্ক স্কোর: {fraudResult.riskScore}</span>
                    <span>মোট অর্ডার: {fraudResult.totalOrders}</span>
                    <span>ডেলিভার্ড: {fraudResult.delivered}</span>
                    <span>বাতিল/রিটার্ন: {fraudResult.cancelled + fraudResult.returned}</span>
                  </div>
                )}
              </form>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {/* Recent Orders */}
                <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">সাম্প্রতিক অর্ডার</h2>
                    <Link href="/orders" className="text-xs font-semibold text-blue-600 hover:underline">
                      সব দেখুন →
                    </Link>
                  </div>
                  {data.recentOrders.length === 0 ? (
                    <p className="text-xs text-slate-400">এখনো কোনো অর্ডার নেই।</p>
                  ) : (
                    <div className="space-y-2">
                      {data.recentOrders.map((o) => (
                        <div key={o.id} className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-neutral-800/70 flex items-center justify-between text-xs gap-2">
                          <div className="min-w-0">
                            <p className="font-bold truncate">#{o.orderNumber} · {o.customerName}</p>
                            <p className="text-[11px] text-slate-500">{o.customerPhone} · ৳{o.totalAmount}</p>
                          </div>
                          <span className="px-2 py-0.5 rounded-full bg-slate-200 dark:bg-neutral-700 text-[10px] font-bold uppercase shrink-0">
                            {o.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>

                {/* Product Checkout Pages */}
                <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <h2 className="text-sm font-bold text-slate-900 dark:text-white">নিজস্ব প্রোডাক্ট পেজ (/p/slug)</h2>
                    <Link href="/orders" className="text-xs font-semibold text-blue-600 hover:underline">
                      ম্যানেজ →
                    </Link>
                  </div>
                  {data.recentProducts.length === 0 ? (
                    <p className="text-xs text-slate-400">এখনো কোনো প্রোডাক্ট যোগ করা হয়নি।</p>
                  ) : (
                    <div className="space-y-2">
                      {data.recentProducts.map((p) => (
                        <div key={p.id} className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-neutral-800/70 flex items-center justify-between text-xs gap-2">
                          <div className="min-w-0">
                            <p className="font-bold truncate">{p.name}</p>
                            <p className="text-[11px] text-slate-500">৳{p.price} · স্টক: {p.stockQuantity}</p>
                          </div>
                          <Link
                            href={`/p/${p.slug}`}
                            target="_blank"
                            className="text-[11px] font-semibold text-blue-600 hover:underline shrink-0"
                          >
                            পেজ দেখুন ↗
                          </Link>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: FOLLOW-UP & LEADS */}
          {tab === "followup" && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-blue-200 dark:border-blue-800/60 bg-blue-50/70 dark:bg-blue-950/30 p-4">
                <div>
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    📢 সীমিত সময়ের অফার / ব্রডকাস্ট পাঠান
                  </h2>
                  <p className="text-xs text-slate-600 dark:text-neutral-300">
                    যারা গত ২৪ ঘণ্টায় মেসেজ করেছেন বা আগ্রহ দেখিয়েছেন তাদের একসাথে অফার পাঠান।
                  </p>
                </div>
                <Link href="/broadcast" className="px-4 py-2 rounded-xl bg-blue-600 text-white text-xs font-bold hover:bg-blue-700">
                  ব্রডকাস্ট খুলুন →
                </Link>
              </div>

              <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  আগ্রহী কাস্টমার ও ফলো-আপ তালিকা ({data.abandonedLeads.length})
                </h2>
                {data.abandonedLeads.length === 0 ? (
                  <p className="text-xs text-slate-400">কোনো পেন্ডিং লিড নেই।</p>
                ) : (
                  <div className="space-y-2">
                    {data.abandonedLeads.map((l) => (
                      <div key={l.id} className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-neutral-800/70 flex flex-wrap items-center justify-between gap-2 text-xs">
                        <div>
                          <p className="font-bold">{l.name} {l.phone ? `· ${l.phone}` : ""}</p>
                          {l.notes && <p className="text-[11px] text-slate-500">{l.notes}</p>}
                        </div>
                        <span className="px-2 py-0.5 rounded-full bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-200 text-[10px] font-bold uppercase">
                          {l.stage}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* TAB 6: ESCALATIONS & VIDEO COMPARISON */}
          {tab === "compare" && (
            <div className="space-y-4">
              {/* Real Human Escalation Queue */}
              <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                    🎫 মানুষের হস্তক্ষেপ / সাপোর্ট টিকিট ({data.escalations.length})
                  </h2>
                  <Link href="/inbox" className="text-xs font-semibold text-blue-600 hover:underline">
                    ইনবক্স খুলুন →
                  </Link>
                </div>
                {data.escalations.length === 0 ? (
                  <p className="text-xs text-slate-400">এই মুহূর্তে কোনো এস্কেলেটেড চ্যাট নেই।</p>
                ) : (
                  <div className="space-y-1.5">
                    {data.escalations.map((e) => (
                      <Link
                        key={e.id}
                        href="/inbox"
                        className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/30 border border-amber-200 dark:border-amber-900/60 flex items-center justify-between text-xs"
                      >
                        <span className="font-semibold">{e.contactName || e.contactRef || "Customer"}</span>
                        <span className="text-[10px] font-bold uppercase text-amber-700 dark:text-amber-300">
                          {e.mode}
                        </span>
                      </Link>
                    ))}
                  </div>
                )}
              </div>

              {/* Honest Video Comparison Matrix */}
              <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-white">
                  🎬 ভিডিও (AiPraktor)-এর সাথে কী মিলেছে আর কী বাকি আছে
                </h2>
                <div className="space-y-2">
                  {VIDEO_MATCH_ITEMS.map((item) => (
                    <div
                      key={item.title}
                      className={`px-3 py-2.5 rounded-xl border text-xs flex flex-wrap items-start justify-between gap-2 ${
                        item.status === "matched"
                          ? "bg-emerald-50/70 dark:bg-emerald-950/20 border-emerald-200 dark:border-emerald-900"
                          : "bg-amber-50/70 dark:bg-amber-950/20 border-amber-200 dark:border-amber-900"
                      }`}
                    >
                      <div className="space-y-0.5 flex-1 min-w-[220px]">
                        <p className="font-bold text-slate-900 dark:text-white">
                          {item.status === "matched" ? "✅" : "⏳"} {item.title}
                        </p>
                        <p className="text-[11px] text-slate-600 dark:text-neutral-300">{item.note}</p>
                      </div>
                      {item.href && (
                        <Link href={item.href} className="text-[11px] font-semibold text-blue-600 hover:underline shrink-0">
                          খুলুন →
                        </Link>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </>
      )}
    </div>
  );
}
