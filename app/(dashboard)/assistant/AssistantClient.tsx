"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useLocale } from "@/app/providers";
import {
  SUB_AGENTS,
  type AgentDelegation,
  type SubAgentId,
} from "@/lib/ai/hierarchical-agent";
import { FALLBACK_CHAIN } from "@/lib/notifications/fallback-chain";
import {
  triggerNativeKillSwitch,
  triggerNativeVibrate,
} from "@/lib/native/android-bridge";
import {
  createSpeechRefs,
  detectSilentModeCommand,
  speakAssistantReply,
  stopAssistantSpeech,
} from "@/lib/voice/assistant-speech";

interface SpeechRecognitionAlternativeLike {
  transcript: string;
}

interface SpeechRecognitionResultLike {
  0: SpeechRecognitionAlternativeLike;
  isFinal: boolean;
}

interface SpeechRecognitionEventLike {
  results: ArrayLike<SpeechRecognitionResultLike>;
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((event: SpeechRecognitionEventLike) => void) | null;
  onerror: ((event: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
  abort: () => void;
}

type SpeechRecognitionCtor = new () => SpeechRecognitionLike;

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

interface WebSearchResult {
  title: string;
  url: string;
  snippet: string;
}

interface AssistantResponse {
  reply?: string;
  delegations: AgentDelegation[];
  requiresApproval: boolean;
  routingMeta?: { provider: string; model: string; tier: string } | null;
  error?: string;
  message?: string;
  keySource?: string;
  allowAdminApi?: boolean;
  usedToday?: number;
  dailyAiQuota?: number;
  webSearch?: {
    provider: string;
    query: string;
    results: WebSearchResult[];
    note?: string;
  } | null;
  sandboxFiles?: Array<{ path: string; size: number }>;
}

interface ApprovalAttempt {
  stepOrder: number;
  channel: string;
  status: string;
  detail?: string | null;
}

interface LiveAgentTask {
  id: string;
  command: string;
  taskType: string;
  targetDevice: string;
  status: string;
  requiresApproval: boolean;
  audioMode: string;
  resultSummary?: string | null;
  screenshotDataUrl?: string | null;
  errorMessage?: string | null;
  approvalAttempts?: ApprovalAttempt[];
  createdAt: string;
}

interface LiveDesktopDevice {
  id: string;
  deviceName: string;
  osPlatform: string;
  audioMode: string;
  micMuted: boolean;
  killSwitchActive: boolean;
  status: string;
  lastSeenAt: string;
}

interface AssistantClientProps {
  workspaceName: string;
  hasWorkspaceApiKey: boolean;
  configuredProviderCount: number;
  initialAllowAdminApi: boolean;
  initialDailyQuota: number;
  initialUsedToday: number;
  hasSystemEnvKey: boolean;
}

export function AssistantClient({
  workspaceName,
  hasWorkspaceApiKey,
  configuredProviderCount,
  initialAllowAdminApi,
  initialDailyQuota,
  initialUsedToday,
  hasSystemEnvKey,
}: AssistantClientProps) {
  const { locale } = useLocale();
  const isBn = locale === "bn";

  const [audioMode, setAudioMode] = useState<"local" | "call">("local");
  const [voiceReplyEnabled, setVoiceReplyEnabled] = useState(true);
  const [command, setCommand] = useState("");
  const [listening, setListening] = useState(false);
  const [running, setRunning] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [stoppedBanner, setStoppedBanner] = useState(false);
  const [voiceError, setVoiceError] = useState<string | null>(null);
  const [result, setResult] = useState<AssistantResponse | null>(null);
  const [chatHistory, setChatHistory] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installedHint, setInstalledHint] = useState<string | null>(null);
  const [notifStatus, setNotifStatus] = useState<NotificationPermission | "unsupported">("default");
  const [realtimeMode, setRealtimeMode] = useState<"connecting" | "sse" | "supabase+sse">("connecting");
  const [tasks, setTasks] = useState<LiveAgentTask[]>([]);
  const [devices, setDevices] = useState<LiveDesktopDevice[]>([]);
  const [taskBusyId, setTaskBusyId] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const speechRefs = useRef(createSpeechRefs());
  const voiceReplyRef = useRef(true);
  const spokenTranscriptRef = useRef("");

  useEffect(() => {
    voiceReplyRef.current = voiceReplyEnabled;
  }, [voiceReplyEnabled]);

  useEffect(() => {
    let cancelled = false;

    const upsertTask = (incoming: LiveAgentTask | undefined) => {
      if (!incoming?.id) return;
      setTasks((prev) => {
        const idx = prev.findIndex((t) => t.id === incoming.id);
        if (idx === -1) return [incoming, ...prev].slice(0, 20);
        const next = [...prev];
        next[idx] = incoming;
        return next;
      });
    };

    const loadInitial = () => {
      fetch("/api/assistant/tasks", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (cancelled || !data) return;
          if (data.realtimeMode === "supabase+sse" || data.realtimeMode === "sse") {
            setRealtimeMode(data.realtimeMode);
          }
          if (Array.isArray(data.tasks)) setTasks(data.tasks as LiveAgentTask[]);
          if (Array.isArray(data.devices)) setDevices(data.devices as LiveDesktopDevice[]);
        })
        .catch(() => {});
    };

    loadInitial();

    const es = new EventSource("/api/assistant/tasks/stream");
    es.addEventListener("connected", (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as { realtimeMode?: string };
        setRealtimeMode(payload.realtimeMode === "supabase+sse" ? "supabase+sse" : "sse");
      } catch {
        setRealtimeMode("sse");
      }
    });
    es.addEventListener("task.created", (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as { payload?: { task?: LiveAgentTask } };
        upsertTask(payload.payload?.task);
      } catch {
        // Ignore malformed event
      }
    });
    es.addEventListener("task.updated", (evt) => {
      try {
        const payload = JSON.parse((evt as MessageEvent).data) as { payload?: { task?: LiveAgentTask } };
        upsertTask(payload.payload?.task);
      } catch {
        // Ignore malformed event
      }
    });
    es.addEventListener("kill_switch", () => {
      loadInitial();
    });
    es.addEventListener("device.heartbeat", () => {
      loadInitial();
    });

    return () => {
      cancelled = true;
      es.close();
    };
  }, []);

  useEffect(() => {
    const onInstallPrompt = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    const onAppInstalled = () => {
      setInstallPrompt(null);
      setInstalledHint(isBn ? "অ্যাপটি সফলভাবে ইনস্টল হয়েছে!" : "App installed successfully!");
    };
    window.addEventListener("beforeinstallprompt", onInstallPrompt);
    window.addEventListener("appinstalled", onAppInstalled);

    // Sync initial browser Notification permission once on mount
    const timer = window.setTimeout(() => {
      if (typeof Notification === "undefined") {
        setNotifStatus("unsupported");
      } else {
        setNotifStatus(Notification.permission);
      }
    }, 0);

    const refs = speechRefs.current;
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("beforeinstallprompt", onInstallPrompt);
      window.removeEventListener("appinstalled", onAppInstalled);
      recognitionRef.current?.abort();
      abortRef.current?.abort();
      stopAssistantSpeech(refs);
    };
  }, [isBn]);

  function handleSwitchMode(nextMode: "local" | "call") {
    if (nextMode === "call") {
      // Audio lock rule: hard-mute local mic immediately when entering Call Mode
      spokenTranscriptRef.current = "";
      recognitionRef.current?.abort();
      setListening(false);
      stopAssistantSpeech(speechRefs.current);
      setSpeaking(false);
    }
    setAudioMode(nextMode);
    setVoiceError(null);
  }

  function handleKillSwitch() {
    spokenTranscriptRef.current = "";
    recognitionRef.current?.abort();
    setListening(false);
    abortRef.current?.abort();
    abortRef.current = null;
    stopAssistantSpeech(speechRefs.current);
    setSpeaking(false);
    triggerNativeKillSwitch();
    triggerNativeVibrate(180);
    setRunning(false);
    setStoppedBanner(true);
    void fetch("/api/assistant/kill-switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "mobile_or_web_stop_button" }),
    }).catch(() => {});
    window.setTimeout(() => setStoppedBanner(false), 4000);
  }

  async function handleQueueDesktopTask(taskType: "screenshot" | "browser_task" = "browser_task") {
    const text =
      taskType === "screenshot"
        ? isBn
          ? "পিসির 720p JPEG স্ক্রিনশট নাও"
          : "Capture 720p JPEG PC screenshot"
        : command.trim();
    if (!text) return;
    await fetch("/api/assistant/tasks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        command: text,
        taskType,
        targetDevice: "desktop",
        audioMode,
        locale: isBn ? "bn" : "en",
      }),
    }).catch(() => {});
  }

  async function handleTaskAction(taskId: string, action: "approve" | "deny" | "cancel") {
    setTaskBusyId(taskId);
    try {
      await fetch(`/api/assistant/tasks/${taskId}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, approvalChannel: "in_app_push" }),
      });
    } finally {
      setTaskBusyId(null);
    }
  }

  function handleToggleMic() {
    if (audioMode === "call") return;
    setVoiceError(null);
    setStoppedBanner(false);

    if (listening) {
      recognitionRef.current?.stop();
      setListening(false);
      return;
    }
    spokenTranscriptRef.current = "";

    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceError(
        isBn
          ? "এই ব্রাউজারে ভয়েস ইনপুট (Web Speech API) পাওয়া যায়নি। Android Chrome বা Edge ব্যবহার করুন অথবা নিচে টাইপ করুন।"
          : "Web Speech API is unavailable in this browser. Use Android Chrome/Edge or type below."
      );
      return;
    }

    const rec = new Ctor();
    rec.lang = isBn ? "bn-BD" : "en-US";
    rec.interimResults = true;
    rec.continuous = false;

    rec.onresult = (event) => {
      let transcript = "";
      for (let i = 0; i < event.results.length; i += 1) {
        transcript += event.results[i][0]?.transcript ?? "";
      }
      const clean = transcript.trim();
      spokenTranscriptRef.current = clean;
      setCommand(clean);
    };
    rec.onerror = (event) => {
      setListening(false);
      if (event.error && event.error !== "aborted") {
        setVoiceError(
          isBn
            ? `মাইক্রোফোন ত্রুটি: ${event.error}। অনুমতি (Allow Mic) চেক করুন।`
            : `Microphone error: ${event.error}. Check microphone permissions.`
        );
      }
    };
    rec.onend = () => {
      setListening(false);
      const finalSpoken = spokenTranscriptRef.current.trim();
      spokenTranscriptRef.current = "";
      if (finalSpoken) {
        void handleSubmitCommand(finalSpoken);
      }
    };

    recognitionRef.current = rec;
    setListening(true);
    try {
      rec.start();
    } catch {
      setListening(false);
    }
  }

  async function handleSubmitCommand(rawText?: string) {
    const text = (rawText ?? command).trim();
    if (!text || running) return;

    const silentCmd = detectSilentModeCommand(text);
    if (silentCmd === "mute") {
      setVoiceReplyEnabled(false);
      voiceReplyRef.current = false;
      stopAssistantSpeech(speechRefs.current);
      setSpeaking(false);
      setResult({
        reply: isBn
          ? "জি ভাই, ভয়েস উত্তর বন্ধ করা হলো — এখন থেকে চুপচাপ শুধু কাজ করবো।"
          : "Voice replies muted. I will work silently.",
        delegations: [],
        requiresApproval: false,
      });
      return;
    }
    if (silentCmd === "unmute") {
      setVoiceReplyEnabled(true);
      voiceReplyRef.current = true;
      const msg = isBn
        ? "জি ভাই, ভয়েস উত্তর আবার চালু করেছি।"
        : "Voice replies are back on.";
      setResult({ reply: msg, delegations: [], requiresApproval: false });
      void speakAssistantReply(
        msg,
        isBn ? "bn" : "en",
        speechRefs.current,
        () => setSpeaking(true),
        () => setSpeaking(false)
      );
      return;
    }

    setStoppedBanner(false);
    setVoiceError(null);
    setRunning(true);
    setResult(null);

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const res = await fetch("/api/assistant/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          command: text,
          mode: audioMode,
          locale: isBn ? "bn" : "en",
          voiceReply: voiceReplyRef.current,
          history: chatHistory.slice(-10),
        }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as AssistantResponse;
      const replyText = (data.reply || data.message || "").trim();
      setResult({
        reply: data.reply,
        delegations: Array.isArray(data.delegations) ? data.delegations : [],
        requiresApproval: Boolean(data.requiresApproval),
        routingMeta: data.routingMeta ?? null,
        error: res.ok ? undefined : data.error || "REQUEST_FAILED",
        message: data.message,
        keySource: data.keySource,
        allowAdminApi: data.allowAdminApi,
        usedToday: data.usedToday,
        dailyAiQuota: data.dailyAiQuota,
        webSearch: data.webSearch ?? null,
        sandboxFiles: Array.isArray(data.sandboxFiles) ? data.sandboxFiles : [],
      });
      if (res.ok && replyText) {
        setChatHistory((prev) => [
          ...prev.slice(-8),
          { role: "user", content: text },
          { role: "assistant", content: replyText },
        ]);
      }
      if (replyText && voiceReplyRef.current && audioMode !== "call") {
        void speakAssistantReply(
          replyText,
          isBn ? "bn" : "en",
          speechRefs.current,
          () => setSpeaking(true),
          () => setSpeaking(false)
        );
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setResult({
          delegations: [],
          requiresApproval: false,
          error: "NETWORK_ERROR",
          message: isBn
            ? "সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে। আবার চেষ্টা করুন।"
            : "Could not reach the server. Please try again.",
        });
      }
    } finally {
      setRunning(false);
      abortRef.current = null;
    }
  }

  async function handleInstallApp() {
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice.outcome === "accepted") {
        setInstalledHint(isBn ? "ইনস্টল শুরু হয়েছে!" : "Installation started!");
      }
      setInstallPrompt(null);
      return;
    }
    setInstalledHint(
      isBn
        ? "Android Chrome মেনু (⋮) থেকে 'Install app' অথবা 'Add to Home screen' চাপুন।"
        : "Open Chrome menu (⋮) and tap 'Install app' or 'Add to Home screen'."
    );
  }

  async function handleEnableNotifications() {
    if (typeof Notification === "undefined") {
      setNotifStatus("unsupported");
      return;
    }
    const perm = await Notification.requestPermission();
    setNotifStatus(perm);
    if (perm === "granted" && "serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready.catch(() => null);
      if (!reg) return;

      // Attempt real VAPID PushManager subscription when server VAPID keys are configured
      try {
        const keyRes = await fetch("/api/push/public-key");
        const keyData = (await keyRes.json()) as { configured?: boolean; publicKey?: string | null };
        if (keyData.configured && keyData.publicKey && "pushManager" in reg) {
          const padding = "=".repeat((4 - (keyData.publicKey.length % 4)) % 4);
          const base64 = (keyData.publicKey + padding).replaceAll("-", "+").replaceAll("_", "/");
          const rawData = window.atob(base64);
          const applicationServerKey = Uint8Array.from([...rawData].map((c) => c.charCodeAt(0)));

          const existing = await reg.pushManager.getSubscription();
          const sub =
            existing ??
            (await reg.pushManager.subscribe({
              userVisibleOnly: true,
              applicationServerKey,
            }));

          const subJson = sub.toJSON();
          if (subJson.endpoint && subJson.keys?.p256dh && subJson.keys?.auth) {
            await fetch("/api/push/subscribe", {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({
                endpoint: subJson.endpoint,
                keys: { p256dh: subJson.keys.p256dh, auth: subJson.keys.auth },
                deviceLabel: navigator.userAgent.slice(0, 60),
              }),
            });
          }
        }
      } catch {
        // Local notification still works even if VAPID subscription fails
      }

      await reg.showNotification("Omnichat AI Ready", {
        body: isBn
          ? "নোটিফিকেশন চালু হয়েছে! ঝুঁকিপূর্ণ কাজের অনুমোদন অনুরোধ এখানে দেখাবে।"
          : "Notifications enabled! Approval alerts will appear here.",
        icon: "/icon.svg",
        tag: "omnichat-test",
      });
    }
  }

  const activeAgentIds = new Set<SubAgentId>(
    result?.delegations?.map((d) => d.agentId) ?? []
  );

  const quickCommands = isBn
    ? [
        "আজকের ব্যবসার কাজের প্ল্যান সাজিয়ে দাও",
        "গুগলে বর্তমান মার্কেট ট্রেন্ড সার্চ করার প্ল্যান দাও",
        "একটি সিম্পল ল্যান্ডিং পেজ কোড করার ধাপ বলো",
        "কাস্টমারকে মেসেজ পাঠানোর আগে অনুমোদন ফ্লো দেখাও",
      ]
    : [
        "Plan today's business workflow",
        "Plan a live web search for market trends",
        "Outline steps to build a simple landing page",
        "Show the approval flow before messaging a customer",
      ];

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8 space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 mb-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            {realtimeMode === "supabase+sse"
              ? isBn
                ? "Phase 3 • Supabase Realtime + SSE লাইভ"
                : "Phase 3 • Supabase Realtime + SSE Live"
              : realtimeMode === "sse"
                ? isBn
                  ? "Phase 3 • SSE লাইভ সিঙ্ক চালু"
                  : "Phase 3 • SSE Live Sync Active"
                : isBn
                  ? "Phase 3 • রিয়েল-টাইম যুক্ত হচ্ছে..."
                  : "Phase 3 • Connecting realtime..."}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">
            {isBn ? "Super Master AI সহকারী" : "Super Master AI Assistant"}
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-neutral-400">
            {isBn
              ? `${workspaceName} • একটি মাত্র API Key-তে ৫টি সাব-এজেন্ট সমন্বয়`
              : `${workspaceName} • One API key orchestrating 5 specialized sub-agents`}
          </p>
        </div>

        {/* Big Red Kill Switch */}
        <button
          type="button"
          onClick={handleKillSwitch}
          className="inline-flex items-center justify-center gap-2 rounded-2xl bg-red-600 hover:bg-red-500 active:scale-[0.98] text-white font-bold text-sm px-5 py-3 shadow-lg shadow-red-600/25 ring-1 ring-inset ring-white/20 transition cursor-pointer shrink-0"
        >
          <span className="h-2.5 w-2.5 rounded-sm bg-white" />
          {isBn ? "STOP (জরুরি বন্ধ)" : "STOP (Kill Switch)"}
        </button>
      </div>

      {stoppedBanner && (
        <div className="rounded-xl border border-red-500/30 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300">
          {isBn
            ? "সব চলমান ভয়েস ও রিকোয়েস্ট সাথে সাথে বন্ধ করা হয়েছে। (পিসি Kill Switch: Ctrl+Alt+X — Phase 3-এ যুক্ত হবে)"
            : "Active voice and requests stopped immediately. (PC hotkey Ctrl+Alt+X wires in Phase 3.)"}
        </div>
      )}

      {/* BYOK & Admin API Control Status */}
      {!hasWorkspaceApiKey && !initialAllowAdminApi && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-amber-900 dark:text-amber-200 leading-relaxed">
            <p className="font-bold">
              {isBn
                ? "নিজস্ব API Key সেট করা নেই (allowAdminApi = OFF)"
                : "No personal API Key configured (allowAdminApi = OFF)"}
            </p>
            <p className="text-xs mt-0.5 text-amber-800 dark:text-amber-300">
              {isBn
                ? "অ্যাডমিন API শেয়ারিং বর্তমানে বন্ধ (কোনো ক্যাশ নেই)। Settings থেকে একটি API Key যোগ করুন — অথবা অ্যাডমিন প্যানেল থেকে allowAdminApi ON করুন।"
                : "Admin API sharing is currently OFF (zero cache). Add one key under Settings or enable allowAdminApi in the Admin Console."}
            </p>
          </div>
          <Link
            href="/settings"
            className="inline-flex items-center justify-center whitespace-nowrap rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold px-4 py-2.5 shadow-xs transition shrink-0"
          >
            {isBn ? "API Key যোগ করুন" : "Add API Key"}
          </Link>
        </div>
      )}

      {!hasWorkspaceApiKey && initialAllowAdminApi && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/25 p-4 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200">
          <span className="font-semibold">
            {isBn
              ? `✅ অ্যাডমিন API অনুমোদিত (allowAdminApi = ON) • আজকের ব্যবহার: ${initialUsedToday}/${initialDailyQuota}`
              : `✅ Admin API enabled (allowAdminApi = ON) • Used today: ${initialUsedToday}/${initialDailyQuota}`}
          </span>
          {!hasSystemEnvKey && (
            <span className="text-amber-700 dark:text-amber-300 font-medium">
              {isBn ? "নোট: সার্ভারে System API Key সেট নেই" : "Note: No server system API key set"}
            </span>
          )}
        </div>
      )}

      {/* Install App (PWA) + Notifications Strip */}
      <div className="grid sm:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {isBn ? "মোবাইল অ্যাপ (PWA)" : "Install Mobile App (PWA)"}
            </p>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              {installedHint ??
                (isBn
                  ? "Android হোম স্ক্রিনে সরাসরি অ্যাপের মতো ইনস্টল করুন"
                  : "Install directly onto your Android home screen")}
            </p>
          </div>
          <button
            type="button"
            onClick={handleInstallApp}
            className="rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3.5 py-2 whitespace-nowrap shrink-0 cursor-pointer transition"
          >
            {isBn ? "ইনস্টল করুন" : "Install"}
          </button>
        </div>

        <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white">
              {isBn ? "পুশ নোটিফিকেশন" : "Push Notifications"}
            </p>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              {notifStatus === "granted"
                ? isBn
                  ? "চালু আছে (অনুমোদন অ্যালার্ট পাবেন)"
                  : "Enabled (ready for approval alerts)"
                : notifStatus === "denied"
                  ? isBn
                    ? "ব্রাউজারে ব্লক করা — সেটিংস থেকে Allow করুন"
                    : "Blocked in browser settings"
                  : notifStatus === "unsupported"
                    ? isBn
                      ? "এই ব্রাউজারে সাপোর্টেড নয়"
                      : "Not supported in this browser"
                    : isBn
                      ? "অনুমোদন অনুরোধের জন্য চালু করুন (VAPID/FCM Phase 4)"
                      : "Enable for alerts (server VAPID/FCM in Phase 4)"}
            </p>
          </div>
          <button
            type="button"
            onClick={handleEnableNotifications}
            disabled={notifStatus === "granted" || notifStatus === "unsupported"}
            className="rounded-xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 hover:bg-slate-100 dark:hover:bg-neutral-700 disabled:opacity-50 text-slate-800 dark:text-neutral-100 text-xs font-semibold px-3.5 py-2 whitespace-nowrap shrink-0 cursor-pointer transition"
          >
            {notifStatus === "granted"
              ? isBn
                ? "চালু ✓"
                : "On ✓"
              : isBn
                ? "চালু করুন"
                : "Enable"}
          </button>
        </div>
      </div>

      {/* Main Command Card (Dual-Mode Audio Lock + Mic + Text) */}
      <section className="rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {isBn ? "ডুয়াল-মোড অডিও লক ও কমান্ড" : "Dual-Mode Audio Lock & Command"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              {audioMode === "call"
                ? isBn
                  ? "🔒 Call Mode চালু: পিসির লোকাল মাইক হার্ড-মিউট — বাইরের শব্দে ভুল কাজ হবে না।"
                  : "🔒 Call Mode active: PC local mic is hard-muted to prevent stray voice triggers."
                : isBn
                  ? "🎙️ Local Mode চালু: সরাসরি মাইকে কথা বলে বা লিখে কমান্ড দিন।"
                  : "🎙️ Local Mode active: speak via Push-to-Talk or type your command."}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                setVoiceReplyEnabled((prev) => {
                  const next = !prev;
                  voiceReplyRef.current = next;
                  if (!next) {
                    stopAssistantSpeech(speechRefs.current);
                    setSpeaking(false);
                  }
                  return next;
                });
              }}
              className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                voiceReplyEnabled
                  ? "bg-blue-600 border-blue-600 text-white"
                  : "bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200"
              }`}
            >
              {speaking
                ? isBn
                  ? "🔊 বলছি..."
                  : "🔊 Speaking..."
                : voiceReplyEnabled
                  ? isBn
                    ? "🔊 ভয়েস উত্তর: ON"
                    : "🔊 Voice Reply: ON"
                  : isBn
                    ? "🔇 সাইলেন্ট (শুধু কাজ)"
                    : "🔇 Silent (Work Only)"}
            </button>

            <div className="inline-flex rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-100 dark:bg-neutral-800 p-1 shrink-0">
              <button
                type="button"
                onClick={() => handleSwitchMode("local")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  audioMode === "local"
                    ? "bg-white dark:bg-neutral-900 text-emerald-700 dark:text-emerald-300 shadow-xs"
                    : "text-slate-600 dark:text-neutral-400"
                }`}
              >
                {isBn ? "লোকাল মোড" : "Local Mode"}
              </button>
              <button
                type="button"
                onClick={() => handleSwitchMode("call")}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition cursor-pointer ${
                  audioMode === "call"
                    ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs"
                    : "text-slate-600 dark:text-neutral-400"
                }`}
              >
                {isBn ? "কল মোড 🔒" : "Call Mode 🔒"}
              </button>
            </div>
          </div>
        </div>

        {/* Input Row */}
        <div className="flex flex-col sm:flex-row gap-3">
          <button
            type="button"
            onClick={handleToggleMic}
            disabled={audioMode === "call"}
            aria-label={listening ? "Stop voice input" : "Start voice input"}
            className={`sm:w-14 h-12 sm:h-auto rounded-2xl flex items-center justify-center font-semibold text-sm transition cursor-pointer shrink-0 disabled:opacity-45 disabled:cursor-not-allowed ${
              listening
                ? "bg-rose-600 text-white shadow-lg shadow-rose-600/30 animate-pulse"
                : audioMode === "call"
                  ? "bg-slate-200 dark:bg-neutral-800 text-slate-500"
                  : "bg-gradient-to-br from-emerald-600 to-cyan-600 hover:from-emerald-500 hover:to-cyan-500 text-white shadow-md shadow-emerald-600/20"
            }`}
          >
            <svg className="w-5 h-5" fill="none" stroke="currentColor" strokeWidth={2} viewBox="0 0 24 24" aria-hidden="true">
              {audioMode === "call" ? (
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3zM19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8M3 3l18 18" />
              ) : (
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 1a3 3 0 00-3 3v8a3 3 0 006 0V4a3 3 0 00-3-3zM19 10v2a7 7 0 01-14 0v-2M12 19v4M8 23h8" />
              )}
            </svg>
          </button>

          <textarea
            rows={2}
            value={command}
            onChange={(e) => setCommand(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                void handleSubmitCommand();
              }
            }}
            placeholder={
              isBn
                ? "আপনার নির্দেশ লিখুন বা মাইকে বলুন... (যেমন: আজকের কাজের প্ল্যান সাজাও)"
                : "Type or speak your command... (e.g. Plan today's tasks)"
            }
            className="flex-1 min-w-0 rounded-2xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 px-4 py-3 text-sm text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500 resize-none"
          />

          <button
            type="button"
            onClick={() => void handleSubmitCommand()}
            disabled={running || !command.trim()}
            className="sm:w-32 h-12 sm:h-auto rounded-2xl bg-slate-900 dark:bg-white hover:bg-slate-800 dark:hover:bg-neutral-200 disabled:opacity-50 text-white dark:text-neutral-950 font-semibold text-sm transition cursor-pointer shrink-0"
          >
            {running
              ? isBn
                ? "চলছে..."
                : "Running..."
              : isBn
                ? "পাঠান →"
                : "Send →"}
          </button>
        </div>

        {/* Quick prompts */}
        <div className="flex flex-wrap gap-2">
          {quickCommands.map((qc) => (
            <button
              key={qc}
              type="button"
              onClick={() => {
                setCommand(qc);
              }}
              className="rounded-full border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950 hover:border-emerald-500/40 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-neutral-300 transition cursor-pointer"
            >
              {qc}
            </button>
          ))}
        </div>

        {voiceError && (
          <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{voiceError}</p>
        )}

        {/* Result Box */}
        {result && (
          <div
            className={`rounded-2xl border p-4 space-y-3 ${
              result.error
                ? "border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/25"
                : "border-emerald-500/35 bg-emerald-50/60 dark:bg-emerald-950/25"
            }`}
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-neutral-200">
                {result.error
                  ? isBn
                    ? "অর্কেস্ট্রেশন প্ল্যান (API Key বাকি)"
                    : "Orchestration Plan (API Key Needed)"
                  : isBn
                    ? "Super Master উত্তর"
                    : "Super Master Response"}
              </p>
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                {result.requiresApproval && (
                  <span className="rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/25 px-2.5 py-0.5 font-semibold">
                    {isBn ? "অনুমোদন প্রয়োজন" : "Approval Required"}
                  </span>
                )}
                {result.routingMeta && (
                  <span className="rounded-full bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-700 px-2.5 py-0.5 font-mono text-slate-600 dark:text-neutral-300">
                    {result.routingMeta.provider} • {result.routingMeta.tier}
                  </span>
                )}
              </div>
            </div>

            <p className="text-sm whitespace-pre-wrap leading-relaxed text-slate-800 dark:text-neutral-100">
              {result.reply || result.message}
            </p>

            {result.webSearch && result.webSearch.results.length > 0 && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-neutral-800/70 space-y-2">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                  {isBn
                    ? `লাইভ ওয়েব সার্চ সোর্স (${result.webSearch.provider}):`
                    : `Live web search sources (${result.webSearch.provider}):`}
                </p>
                <div className="grid sm:grid-cols-2 gap-2">
                  {result.webSearch.results.map((item) => (
                    <a
                      key={item.url}
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 hover:border-emerald-500/40 p-2.5 text-xs transition block"
                    >
                      <p className="font-bold text-slate-900 dark:text-white line-clamp-1">
                        {item.title}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-neutral-400 line-clamp-2 mt-0.5">
                        {item.snippet}
                      </p>
                    </a>
                  ))}
                </div>
              </div>
            )}

            {result.sandboxFiles && result.sandboxFiles.length > 0 && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-neutral-800/70 space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                  {isBn ? "Sandbox প্রজেক্ট ফাইল:" : "Sandbox project files:"}
                </p>
                <div className="flex flex-wrap gap-1.5">
                  {result.sandboxFiles.map((f) => (
                    <span
                      key={f.path}
                      className="rounded-lg bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 px-2.5 py-1 font-mono text-[11px] text-slate-700 dark:text-neutral-300"
                    >
                      {f.path}
                    </span>
                  ))}
                </div>
              </div>
            )}

            {result.delegations.length > 0 && (
              <div className="pt-2 border-t border-slate-200/70 dark:border-neutral-800/70 space-y-1.5">
                <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
                  {isBn ? "নির্বাচিত সাব-এজেন্ট:" : "Assigned sub-agents:"}
                </p>
                <div className="flex flex-wrap gap-2">
                  {result.delegations.map((d) => {
                    const spec = SUB_AGENTS.find((a) => a.id === d.agentId);
                    return (
                      <div
                        key={d.agentId}
                        className="rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 px-3 py-1.5 text-xs"
                      >
                        <span className="font-bold text-slate-900 dark:text-white">
                          {isBn ? spec?.titleBn : spec?.titleEn}
                        </span>
                        <span className="text-slate-500 dark:text-neutral-400"> — {d.reason}</span>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}
      </section>

      {/* 5 Sub-Agents Roster */}
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {isBn
              ? `৫টি স্পেশালাইজড সাব-এজেন্ট (সিঙ্গেল API শেয়ার্ড)`
              : "5 Specialized Sub-Agents (Single Shared API Key)"}
          </h2>
          <span className="text-xs text-slate-500 dark:text-neutral-400">
            {isBn
              ? `সক্রিয় BYOK Key: ${configuredProviderCount}`
              : `Configured BYOK Keys: ${configuredProviderCount}`}
          </span>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {SUB_AGENTS.map((agent) => {
            const isHighlighted = activeAgentIds.has(agent.id);
            return (
              <div
                key={agent.id}
                className={`rounded-2xl border p-4 transition ${
                  isHighlighted
                    ? "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 shadow-sm"
                    : "border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900"
                }`}
              >
                <div className="flex items-center justify-between gap-2 mb-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {isBn ? agent.titleBn : agent.titleEn}
                  </span>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300">
                    {isBn ? agent.phaseBn : agent.phaseEn}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed">
                  {isBn ? agent.descBn : agent.descEn}
                </p>
                <div className="mt-3 flex items-center gap-2 text-[10px] font-semibold">
                  <span className="rounded-md bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 px-2 py-0.5">
                    tier: {agent.complexity}
                  </span>
                  {agent.requiresApprovalForActions && (
                    <span className="rounded-md bg-amber-500/10 text-amber-800 dark:text-amber-300 px-2 py-0.5">
                      {isBn ? "অনুমোদন গেট" : "Approval gate"}
                    </span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </section>

      {/* Live Desktop Companion & Realtime Task/Approval Queue */}
      <section className="space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {isBn
                ? "লাইভ টাস্ক, অনুমোদন ও পিসি কম্প্যানিয়ন"
                : "Live Tasks, Approvals & Desktop Companion"}
            </h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400">
              {isBn
                ? "পিসিতে `node desktop-helper/companion.mjs` চালান (Kill Switch: Ctrl+Alt+X)"
                : "Run `node desktop-helper/companion.mjs` on PC (Kill Switch: Ctrl+Alt+X)"}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Link
              href="/download"
              className="rounded-xl border border-blue-500/35 bg-blue-50 dark:bg-blue-950/40 hover:bg-blue-100 px-3 py-1.5 text-xs font-semibold text-blue-700 dark:text-blue-300 transition"
            >
              {isBn ? "⬇ অ্যাপ ডাউনলোড" : "⬇ Get App"}
            </Link>
            <Link
              href="/assistant/pair"
              className="rounded-xl border border-emerald-500/35 bg-emerald-50 dark:bg-emerald-950/40 hover:bg-emerald-100 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300 transition"
            >
              {isBn ? "🔗 ১-ক্লিক পেয়ার" : "🔗 Pair Device"}
            </Link>
            <button
              type="button"
              onClick={() => void handleQueueDesktopTask("screenshot")}
              className="rounded-xl border border-slate-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 hover:border-emerald-500/40 px-3 py-1.5 text-xs font-semibold text-slate-800 dark:text-neutral-100 cursor-pointer transition"
            >
              {isBn ? "📸 720p স্ক্রিনশট" : "📸 720p Screenshot"}
            </button>
            <button
              type="button"
              disabled={!command.trim()}
              onClick={() => void handleQueueDesktopTask("browser_task")}
              className="rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 px-3 py-1.5 text-xs font-semibold text-white cursor-pointer transition"
            >
              {isBn ? "পিসিতে টাস্ক পাঠান" : "Send to PC"}
            </button>
          </div>
        </div>

        {devices.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {devices.map((dev) => (
              <div
                key={dev.id}
                className="rounded-xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-3 py-2 text-xs flex items-center gap-2"
              >
                <span
                  className={`h-2 w-2 rounded-full ${
                    dev.killSwitchActive
                      ? "bg-rose-500"
                      : dev.status === "online"
                        ? "bg-emerald-500"
                        : "bg-slate-400"
                  }`}
                />
                <span className="font-bold text-slate-900 dark:text-white">{dev.deviceName}</span>
                <span className="text-slate-500 dark:text-neutral-400">
                  {dev.audioMode === "call" || dev.micMuted
                    ? isBn
                      ? "মাইক মিউট 🔒"
                      : "Mic Muted 🔒"
                    : isBn
                      ? "মাইক চালু"
                      : "Mic Live"}
                </span>
                {dev.killSwitchActive && (
                  <span className="rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 px-2 py-0.5 text-[10px] font-bold">
                    STOPPED
                  </span>
                )}
              </div>
            ))}
          </div>
        )}

        {tasks.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-slate-300 dark:border-neutral-700 bg-white/60 dark:bg-neutral-900/40 p-5 text-center text-xs text-slate-500 dark:text-neutral-400">
            {isBn
              ? "এখনো কোনো লাইভ টাস্ক নেই। উপরের '720p স্ক্রিনশট' অথবা 'পিসিতে টাস্ক পাঠান' চাপলে রিয়েল-টাইমে এখানে দেখাবে।"
              : "No live tasks yet. Click '720p Screenshot' or 'Send to PC' above to see realtime updates here."}
          </div>
        ) : (
          <div className="space-y-2.5">
            {tasks.slice(0, 8).map((task) => {
              const busy = taskBusyId === task.id;
              return (
                <div
                  key={task.id}
                  className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-2"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white min-w-0 truncate">
                      {task.command}
                    </p>
                    <span
                      className={`text-[10px] font-bold uppercase px-2.5 py-0.5 rounded-full ${
                        task.status === "completed"
                          ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300"
                          : task.status === "pending_approval"
                            ? "bg-amber-500/15 text-amber-800 dark:text-amber-300"
                            : task.status === "cancelled" || task.status === "denied" || task.status === "failed"
                              ? "bg-rose-500/15 text-rose-700 dark:text-rose-300"
                              : "bg-cyan-500/15 text-cyan-700 dark:text-cyan-300"
                      }`}
                    >
                      {task.status}
                    </span>
                  </div>

                  {task.resultSummary && (
                    <p className="text-xs text-slate-600 dark:text-neutral-300">{task.resultSummary}</p>
                  )}
                  {task.errorMessage && (
                    <p className="text-xs text-rose-600 dark:text-rose-400">{task.errorMessage}</p>
                  )}
                  {task.screenshotDataUrl && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={task.screenshotDataUrl}
                      alt="Captured 720p PC screen"
                      className="rounded-xl border border-slate-200 dark:border-neutral-700 max-h-60 w-auto"
                    />
                  )}

                  {task.approvalAttempts && task.approvalAttempts.length > 0 && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {task.approvalAttempts.map((a) => (
                        <span
                          key={`${task.id}-${a.stepOrder}-${a.channel}`}
                          title={a.detail || ""}
                          className={`rounded-md px-2 py-0.5 text-[10px] font-semibold border ${
                            a.status === "delivered"
                              ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/25"
                              : a.status === "skipped"
                                ? "bg-slate-100 dark:bg-neutral-800 text-slate-500 dark:text-neutral-400 border-slate-200 dark:border-neutral-700"
                                : "bg-amber-500/10 text-amber-800 dark:text-amber-300 border-amber-500/25"
                          }`}
                        >
                          {a.stepOrder}. {a.channel}: {a.status}
                        </span>
                      ))}
                    </div>
                  )}

                  {task.status === "pending_approval" && (
                    <div className="flex items-center gap-2 pt-1">
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTaskAction(task.id, "approve")}
                        className="rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3 py-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isBn ? "অনুমোদন দিন" : "Approve"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleTaskAction(task.id, "deny")}
                        className="rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-semibold px-3 py-1.5 cursor-pointer disabled:opacity-50"
                      >
                        {isBn ? "বাতিল করুন" : "Deny"}
                      </button>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* 4-Step Call & Notification Fallback Chain */}
      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {isBn
            ? "৪-ধাপের স্মার্ট কল ও নোটিফিকেশন ফলব্যাক"
            : "4-Step Smart Call & Notification Fallback Chain"}
        </h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {FALLBACK_CHAIN.map((step) => (
            <div
              key={step.id}
              className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-1.5"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold">
                  {step.order}
                </span>
                <span
                  className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${
                    step.defaultEnabled
                      ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                      : "bg-slate-200 dark:bg-neutral-800 text-slate-600 dark:text-neutral-400"
                  }`}
                >
                  {isBn ? step.costLabelBn : step.costLabelEn}
                </span>
              </div>
              <p className="text-xs font-bold text-slate-900 dark:text-white pt-1">
                {isBn ? step.titleBn : step.titleEn}
              </p>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 leading-relaxed">
                {isBn ? step.statusNoteBn : step.statusNoteEn}
              </p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
