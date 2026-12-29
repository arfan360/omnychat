"use client";

import { useEffect, useRef, useState } from "react";
import { useLocale } from "@/app/providers";
import type { SubAgentId } from "@/lib/ai/hierarchical-agent";
import { triggerNativeKillSwitch, triggerNativeVibrate } from "@/lib/native/android-bridge";
import {
  createSpeechRefs,
  detectSilentModeCommand,
  getSavedVoiceGender,
  saveVoiceGender,
  speakAssistantReply,
  stopAssistantSpeech,
  type VoiceGender,
} from "@/lib/voice/assistant-speech";
import { getLiveStateCopy, resolveLiveVoiceState } from "@/app/_components/GeminiLiveOrb";
import { UnifiedVoiceComposer } from "@/app/_components/UnifiedVoiceComposer";
import { MAX_COMPOSER_ATTACHMENTS, type ComposerAttachment } from "@/lib/ai/composer-attachments";
import type { AssistantClientProps, AssistantResponse, BeforeInstallPromptEvent, LiveAgentTask, LiveDesktopDevice } from "./_components/types";
import { AssistantResultCard } from "./_components/AssistantResultCard";
import { AssistantTasksSection } from "./_components/AssistantTasksSection";
import { AssistantInfoSections, AssistantTopBanners } from "./_components/AssistantInfoSections";
import { useAssistantVoice } from "./_components/useAssistantVoice";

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
  const [voiceGender, setVoiceGender] = useState<VoiceGender>("male");
  const [command, setCommand] = useState("");
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [sentAttachments, setSentAttachments] = useState<ComposerAttachment[]>([]);
  const [running, setRunning] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [stoppedBanner, setStoppedBanner] = useState(false);
  const [result, setResult] = useState<AssistantResponse | null>(null);
  const [chatHistory, setChatHistory] = useState<Array<{ role: "user" | "assistant"; content: string }>>([]);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [installedHint, setInstalledHint] = useState<string | null>(null);
  const [notifStatus, setNotifStatus] = useState<NotificationPermission | "unsupported">("default");
  const [realtimeMode, setRealtimeMode] = useState<"connecting" | "sse" | "supabase+sse">("connecting");
  const [tasks, setTasks] = useState<LiveAgentTask[]>([]);
  const [devices, setDevices] = useState<LiveDesktopDevice[]>([]);
  const [taskBusyId, setTaskBusyId] = useState<string | null>(null);

  const abortRef = useRef<AbortController | null>(null);
  const speechRefs = useRef(createSpeechRefs());
  const voiceReplyRef = useRef(true);

  useEffect(() => { voiceReplyRef.current = voiceReplyEnabled; }, [voiceReplyEnabled]);

  useEffect(() => {
    const savedGender = getSavedVoiceGender();
    const gTimer = window.setTimeout(() => setVoiceGender(savedGender), 0);
    const onGenderSync = (e: Event) => {
      const val = (e as CustomEvent<VoiceGender>).detail;
      if (val === "male" || val === "female") setVoiceGender(val);
    };
    window.addEventListener("omnichat:voice-gender-changed", onGenderSync);
    try {
      const raw = window.localStorage.getItem("omnichat_corner_assistant_v1");
      if (raw) {
        const parsed = JSON.parse(raw) as { voiceReply?: boolean };
        if (typeof parsed.voiceReply === "boolean") {
          voiceReplyRef.current = parsed.voiceReply;
          window.setTimeout(() => setVoiceReplyEnabled(parsed.voiceReply as boolean), 0);
        }
      }
    } catch { /* ignore */ }
    const onSync = (e: Event) => {
      const val = (e as CustomEvent<boolean>).detail;
      if (typeof val === "boolean" && val !== voiceReplyRef.current) {
        voiceReplyRef.current = val;
        setVoiceReplyEnabled(val);
        if (!val) { stopAssistantSpeech(speechRefs.current); setSpeaking(false); }
      }
    };
    window.addEventListener("omnichat:voice-reply-changed", onSync);
    return () => {
      window.clearTimeout(gTimer);
      window.removeEventListener("omnichat:voice-gender-changed", onGenderSync);
      window.removeEventListener("omnichat:voice-reply-changed", onSync);
    };
  }, []);

  const [showBubbleStatus, setShowBubbleStatus] = useState<string | null>(null);

  const handleShowFloatingBubble = async () => {
    // 1. Instantly show web corner bubble too
    window.dispatchEvent(new CustomEvent("omnichat:show-corner-assistant"));
    // 2. Instantly broadcast to PC desktop companion (`overlay.control`)
    setShowBubbleStatus(isBn ? "পিসিতে বাবল দেখানো হচ্ছে..." : "Showing bubble...");
    try {
      const res = await fetch("/api/assistant/desktop/overlay", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "show_panel" }),
      });
      if (res.ok) {
        setShowBubbleStatus(isBn ? "✅ বাবল দেখানো হয়েছে! (আবার আনতে এই বাটন বা Alt+L)" : "✅ Bubble restored!");
      } else {
        setShowBubbleStatus(isBn ? "ওয়েব বাবল চালু হয়েছে (পিসি সিঙ্ক হয়নি)।" : "Web bubble restored.");
      }
    } catch {
      setShowBubbleStatus(isBn ? "ওয়েব বাবল চালু হয়েছে।" : "Web bubble restored.");
    }
    window.setTimeout(() => setShowBubbleStatus(null), 4000);
  };

  const handleToggleVoiceGender = () => {
    const next: VoiceGender = voiceGender === "male" ? "female" : "male";
    setVoiceGender(next);
    saveVoiceGender(next);
  };

  const updateVoiceReplySynced = (next: boolean) => {
    voiceReplyRef.current = next;
    setVoiceReplyEnabled(next);
    if (!next) { stopAssistantSpeech(speechRefs.current); setSpeaking(false); }
    try {
      const raw = window.localStorage.getItem("omnichat_corner_assistant_v1");
      const prev = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      window.localStorage.setItem("omnichat_corner_assistant_v1", JSON.stringify({ ...prev, voiceReply: next }));
    } catch { /* ignore */ }
    window.dispatchEvent(new CustomEvent("omnichat:voice-reply-changed", { detail: next }));
  };

  useEffect(() => {
    let cancelled = false;
    const upsertTask = (incoming: LiveAgentTask | undefined) => {
      if (!incoming?.id) return;
      setTasks((prev) => {
        const idx = prev.findIndex((t) => t.id === incoming.id);
        if (idx === -1) return [incoming, ...prev].slice(0, 20);
        const next = [...prev]; next[idx] = incoming; return next;
      });
    };
    const loadInitial = () => {
      fetch("/api/assistant/tasks", { cache: "no-store" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => {
          if (cancelled || !d) return;
          if (d.realtimeMode === "supabase+sse" || d.realtimeMode === "sse") setRealtimeMode(d.realtimeMode);
          if (Array.isArray(d.tasks)) setTasks(d.tasks as LiveAgentTask[]);
          if (Array.isArray(d.devices)) setDevices(d.devices as LiveDesktopDevice[]);
        }).catch(() => {});
    };
    loadInitial();
    const es = new EventSource("/api/assistant/tasks/stream");
    es.addEventListener("connected", (evt) => {
      try { const p = JSON.parse((evt as MessageEvent).data) as { realtimeMode?: string }; setRealtimeMode(p.realtimeMode === "supabase+sse" ? "supabase+sse" : "sse"); } catch { setRealtimeMode("sse"); }
    });
    es.addEventListener("task.created", (evt) => { try { upsertTask((JSON.parse((evt as MessageEvent).data) as { payload?: { task?: LiveAgentTask } }).payload?.task); } catch { /* ignore */ } });
    es.addEventListener("task.updated", (evt) => { try { upsertTask((JSON.parse((evt as MessageEvent).data) as { payload?: { task?: LiveAgentTask } }).payload?.task); } catch { /* ignore */ } });
    es.addEventListener("kill_switch", loadInitial);
    es.addEventListener("device.heartbeat", loadInitial);
    return () => { cancelled = true; es.close(); };
  }, []);

  useEffect(() => {
    const onPrompt = (e: Event) => { e.preventDefault(); setInstallPrompt(e as BeforeInstallPromptEvent); };
    const onInstalled = () => { setInstallPrompt(null); setInstalledHint(isBn ? "অ্যাপটি সফলভাবে ইনস্টল হয়েছে!" : "App installed!"); };
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    const t = window.setTimeout(() => setNotifStatus(typeof Notification === "undefined" ? "unsupported" : Notification.permission), 0);
    const refs = speechRefs.current;
    return () => { window.clearTimeout(t); window.removeEventListener("beforeinstallprompt", onPrompt); window.removeEventListener("appinstalled", onInstalled); abortRef.current?.abort(); stopAssistantSpeech(refs); };
  }, [isBn]);

  async function handleSubmitCommand(rawText?: string, attachedItems: ComposerAttachment[] = []) {
    const text = (rawText ?? command).trim();
    const hasAttached = attachedItems.length > 0;
    if ((!text && !hasAttached) || running) return;
    const silentCmd = !hasAttached ? detectSilentModeCommand(text) : null;
    if (silentCmd === "mute") { updateVoiceReplySynced(false); setResult({ reply: isBn ? "জি ভাই, ভয়েস উত্তর বন্ধ করা হলো।" : "Voice replies muted.", delegations: [], requiresApproval: false }); return; }
    if (silentCmd === "unmute") {
      updateVoiceReplySynced(true);
      const msg = isBn ? "জি ভাই, ভয়েস উত্তর আবার চালু করেছি।" : "Voice replies are back on.";
      setResult({ reply: msg, delegations: [], requiresApproval: false });
      void speakAssistantReply(msg, isBn ? "bn" : "en", speechRefs.current, () => setSpeaking(true), () => setSpeaking(false));
      return;
    }
    setStoppedBanner(false); voice.setVoiceError(null); setRunning(true); setResult(null); setSentAttachments(attachedItems);
    const controller = new AbortController(); abortRef.current = controller;
    try {
      const res = await fetch("/api/assistant/command", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          command: text, mode: audioMode, locale: isBn ? "bn" : "en", voiceReply: voiceReplyRef.current, history: chatHistory.slice(-10),
          ...(hasAttached ? { attachments: attachedItems.map((a) => ({ kind: a.kind, name: a.name, mimeType: a.mimeType, ...(a.dataUrl ? { dataUrl: a.dataUrl } : {}), ...(a.textContent ? { textContent: a.textContent } : {}) })) } : {}),
        }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as AssistantResponse;
      const replyText = (data.reply || data.message || "").trim();
      setResult({ ...data, delegations: Array.isArray(data.delegations) ? data.delegations : [], requiresApproval: Boolean(data.requiresApproval), error: res.ok ? undefined : data.error || "REQUEST_FAILED", sandboxFiles: Array.isArray(data.sandboxFiles) ? data.sandboxFiles : [] });
      if (res.ok && replyText) {
        const label = text || (isBn ? "ছবি/ফাইল দেখো" : "Check attachment");
        setChatHistory((p) => [...p.slice(-8), { role: "user", content: label }, { role: "assistant", content: replyText }]);
      }
      if (replyText && voiceReplyRef.current && audioMode !== "call") {
        void speakAssistantReply(replyText, isBn ? "bn" : "en", speechRefs.current, () => setSpeaking(true), () => setSpeaking(false));
      }
    } catch (err) {
      if ((err as { name?: string })?.name !== "AbortError") {
        setResult({ delegations: [], requiresApproval: false, error: "NETWORK_ERROR", message: isBn ? "সার্ভারের সাথে সংযোগ ব্যর্থ হয়েছে।" : "Could not reach server." });
      }
    } finally { setRunning(false); abortRef.current = null; }
  }

  const voice = useAssistantVoice({
    isBn, audioMode, command, setCommand, running, setRunning, speaking, setSpeaking,
    setResult, chatHistory, setChatHistory, voiceReplyRef, speechRefs,
    onFallbackCommand: (txt) => handleSubmitCommand(txt),
  });

  function handleSwitchMode(nextMode: "local" | "call") {
    if (nextMode === "call") { voice.stopDictation(); voice.stopLiveVoiceSession(); stopAssistantSpeech(speechRefs.current); setSpeaking(false); }
    setAudioMode(nextMode); voice.setVoiceError(null);
  }

  function handleKillSwitch() {
    voice.stopDictation(); voice.stopLiveVoiceSession(); abortRef.current?.abort(); abortRef.current = null;
    stopAssistantSpeech(speechRefs.current); setSpeaking(false); triggerNativeKillSwitch(); triggerNativeVibrate(180);
    setRunning(false); setStoppedBanner(true);
    void fetch("/api/assistant/kill-switch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: "mobile_or_web_stop_button" }) }).catch(() => {});
    window.setTimeout(() => setStoppedBanner(false), 4000);
  }

  async function handleInstallApp() {
    if (installPrompt) { await installPrompt.prompt(); const c = await installPrompt.userChoice; if (c.outcome === "accepted") setInstalledHint(isBn ? "ইনস্টল শুরু হয়েছে!" : "Installing..."); setInstallPrompt(null); return; }
    setInstalledHint(isBn ? "Chrome মেনু (⋮) থেকে 'Install app' চাপুন।" : "Open Chrome menu (⋮) → 'Install app'.");
  }

  async function handleEnableNotifications() {
    if (typeof Notification === "undefined") { setNotifStatus("unsupported"); return; }
    const perm = await Notification.requestPermission(); setNotifStatus(perm);
    if (perm === "granted" && "serviceWorker" in navigator) {
      const reg = await navigator.serviceWorker.ready.catch(() => null);
      if (reg) await reg.showNotification("Omnichat AI Ready", { body: isBn ? "অনুমোদন অ্যালার্ট চালু হয়েছে।" : "Approval alerts enabled." }).catch(() => {});
    }
  }

  const activeAgentIds = new Set<SubAgentId>(result?.delegations?.map((d) => d.agentId) ?? []);
  const liveVoiceState = resolveLiveVoiceState({ speaking, busy: running, listening: voice.listening, recordingAudio: voice.recordingAudio, handsFree: voice.liveMode });
  const silentMode = !voiceReplyEnabled;
  const liveVoiceCopy = getLiveStateCopy(liveVoiceState, silentMode, isBn);
  const quickCommands = isBn
    ? ["আজকের ব্যবসার কাজের প্ল্যান সাজিয়ে দাও", "গুগলে বর্তমান মার্কেট ট্রেন্ড সার্চ করো", "একটি সিম্পল ল্যান্ডিং পেজ কোড করার ধাপ বলো", "কাস্টমারকে মেসেজ পাঠানোর আগে অনুমোদন ফ্লো দেখাও"]
    : ["Plan today's business workflow", "Search Google for market trends", "Outline steps to build a landing page", "Show approval flow before messaging"];

  return (
    <div className="mx-auto max-w-5xl px-4 sm:px-6 py-6 sm:py-8 pb-28 space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:text-emerald-300 mb-2">
            <span className="h-2 w-2 rounded-full bg-emerald-500 animate-pulse" />
            {realtimeMode === "supabase+sse" ? (isBn ? "Supabase Realtime + SSE লাইভ" : "Supabase Realtime + SSE Live") : realtimeMode === "sse" ? (isBn ? "SSE লাইভ সিঙ্ক চালু" : "SSE Live Sync Active") : (isBn ? "রিয়েল-টাইম যুক্ত হচ্ছে..." : "Connecting...")}
          </div>
          <h1 className="text-2xl sm:text-3xl font-extrabold tracking-tight text-slate-900 dark:text-white">{isBn ? "Super Master AI সহকারী" : "Super Master AI Assistant"}</h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-neutral-400">{isBn ? `${workspaceName} • একটি মাত্র API Key-তে ৫টি সাব-এজেন্ট সমন্বয়` : `${workspaceName} • One API key orchestrating 5 sub-agents`}</p>
        </div>
        <button type="button" onClick={handleKillSwitch} className="inline-flex items-center justify-center gap-2 rounded-2xl bg-red-600 hover:bg-red-500 text-white font-bold text-sm px-5 py-3 shadow-lg shadow-red-600/25 cursor-pointer shrink-0">
          <span className="h-2.5 w-2.5 rounded-sm bg-white" />
          {isBn ? "STOP (জরুরি বন্ধ)" : "STOP (Kill Switch)"}
        </button>
      </div>

      {stoppedBanner && <div className="rounded-xl border border-red-500/30 bg-red-50 dark:bg-red-950/40 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300">{isBn ? "সব চলমান ভয়েস ও রিকোয়েস্ট বন্ধ করা হয়েছে।" : "All active voice and requests stopped."}</div>}

      <AssistantTopBanners
        hasWorkspaceApiKey={hasWorkspaceApiKey} initialAllowAdminApi={initialAllowAdminApi}
        initialUsedToday={initialUsedToday} initialDailyQuota={initialDailyQuota} hasSystemEnvKey={hasSystemEnvKey}
        installedHint={installedHint} notifStatus={notifStatus} isBn={isBn}
        onInstallApp={() => void handleInstallApp()} onEnableNotifications={() => void handleEnableNotifications()}
      />

      <section className="rounded-3xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 sm:p-6 shadow-sm space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">{isBn ? "ডুয়াল-মোড অডিও লক ও কমান্ড" : "Dual-Mode Audio Lock & Command"}</h2>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              {audioMode === "call" ? (isBn ? "🔒 Call Mode চালু: পিসির লোকাল মাইক হার্ড-মিউট।" : "🔒 Call Mode active: mic hard-muted.") : (isBn ? "🎙️ Local Mode চালু: কথা বলে, লিখে বা ছবি/ফাইল দেখিয়ে কমান্ড দিন।" : "🎙️ Local Mode active.")}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <button type="button" onClick={() => void handleShowFloatingBubble()} title={isBn ? "কেটে দিলে এক ক্লিকে পিসি ও ওয়েব লোগো বাবল ফিরিয়ে আনুন" : "Restore PC & Web floating logo bubble"} className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border border-indigo-500/40 bg-indigo-50 dark:bg-indigo-950/50 text-indigo-700 dark:text-indigo-200 hover:bg-indigo-100 dark:hover:bg-indigo-900/60 transition cursor-pointer">
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" className="w-3.5 h-3.5 shrink-0" aria-hidden="true">
                <circle cx="12" cy="12" r="9" />
                <circle cx="12" cy="12" r="3" fill="currentColor" stroke="none" />
              </svg>
              <span>{isBn ? "বাবল দেখান" : "Show Bubble"}</span>
            </button>
            <button type="button" onClick={handleToggleVoiceGender} title={isBn ? "ছেলে / মেয়ে ভয়েস পরিবর্তন করুন" : "Switch Male / Female voice"} className="px-3 py-2 rounded-xl text-xs font-bold border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 text-slate-800 dark:text-neutral-100 hover:border-indigo-500/50 transition cursor-pointer">
              {voiceGender === "male" ? (isBn ? "♂️ ছেলে ভয়েস" : "♂️ Male") : (isBn ? "♀️ মেয়ে ভয়েস" : "♀️ Female")}
            </button>
            <button type="button" onClick={() => updateVoiceReplySynced(!voiceReplyRef.current)} className={`px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${voiceReplyEnabled ? "bg-blue-600 border-blue-600 text-white" : "bg-amber-50 dark:bg-amber-950/50 border-amber-300 dark:border-amber-700 text-amber-800 dark:text-amber-200"}`}>
              {speaking ? (isBn ? "🔊 বলছি..." : "🔊 Speaking...") : voiceReplyEnabled ? (isBn ? "🔊 ভয়েস উত্তর: ON" : "🔊 Voice Reply: ON") : (isBn ? "🔇 সাইলেন্ট (শুধু কাজ)" : "🔇 Silent")}
            </button>
            <div className="inline-flex rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-100 dark:bg-neutral-800 p-1 shrink-0">
              <button type="button" onClick={() => handleSwitchMode("local")} className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${audioMode === "local" ? "bg-white dark:bg-neutral-900 text-emerald-700 dark:text-emerald-300 shadow-xs" : "text-slate-600 dark:text-neutral-400"}`}>{isBn ? "লোকাল মোড" : "Local Mode"}</button>
              <button type="button" onClick={() => handleSwitchMode("call")} className={`px-3 py-1.5 rounded-lg text-xs font-semibold cursor-pointer ${audioMode === "call" ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs" : "text-slate-600 dark:text-neutral-400"}`}>{isBn ? "কল মোড 🔒" : "Call Mode 🔒"}</button>
            </div>
          </div>
        </div>

        <UnifiedVoiceComposer
          value={command} onChange={setCommand} attachments={attachments}
          onAddAttachments={(items) => setAttachments((p) => [...p, ...items].slice(0, MAX_COMPOSER_ATTACHMENTS))}
          onRemoveAttachment={(id) => setAttachments((p) => p.filter((a) => a.id !== id))}
          onSubmit={() => { if (voice.dictating) voice.stopDictation(); const txt = command.trim(); const pending = attachments; if ((!txt && pending.length === 0) || running) return; setCommand(""); setAttachments([]); void handleSubmitCommand(txt, pending); }}
          isDictating={voice.dictating} onToggleDictation={voice.handleToggleDictation}
          isLiveActive={voice.isLiveActive} onToggleLiveVoice={() => { if (voice.dictating) voice.stopDictation(); voice.handleToggleMic(); }}
          liveState={liveVoiceState} micLevel={voice.micLevel} silentMode={silentMode} disabled={running} liveDisabled={audioMode === "call"}
          placeholder={isBn ? "কিছু লিখুন, ছবি পেস্ট করুন, অথবা 🎤 / 🗣️ ব্যবহার করুন..." : "Type, paste image, or use 🎤 / 🗣️..."}
          isBn={isBn} leftExtra={<span className="hidden sm:inline text-[11px] font-medium text-slate-500 dark:text-neutral-400">{liveVoiceCopy.fullLabel}</span>}
        />

        <div className="flex flex-wrap gap-2">
          {quickCommands.map((qc) => (
            <button key={qc} type="button" onClick={() => setCommand(qc)} className="rounded-full border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950 hover:border-emerald-500/40 px-3 py-1.5 text-xs font-medium text-slate-700 dark:text-neutral-300 transition cursor-pointer">{qc}</button>
          ))}
        </div>
        {showBubbleStatus && <p className="text-xs text-indigo-600 dark:text-indigo-300 font-semibold">{showBubbleStatus}</p>}
        {voice.voiceError && <p className="text-xs text-rose-600 dark:text-rose-400 font-medium">{voice.voiceError}</p>}
        {result && <AssistantResultCard result={result} sentAttachments={sentAttachments} isBn={isBn} />}
      </section>

      <AssistantInfoSections activeAgentIds={activeAgentIds} configuredProviderCount={configuredProviderCount} isBn={isBn} />
      <AssistantTasksSection
        devices={devices} tasks={tasks} taskBusyId={taskBusyId} command={command} isBn={isBn}
        onQueueDesktopTask={(t) => { const text = t === "screenshot" ? (isBn ? "পিসির 720p JPEG স্ক্রিনশট নাও" : "Capture 720p screenshot") : command.trim(); if (!text) return; void fetch("/api/assistant/tasks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ command: text, taskType: t, targetDevice: "desktop", audioMode, locale: isBn ? "bn" : "en" }) }).catch(() => {}); }}
        onTaskAction={(id, action) => { setTaskBusyId(id); void fetch(`/api/assistant/tasks/${id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ action, approvalChannel: "in_app_push" }) }).finally(() => setTaskBusyId(null)); }}
      />
    </div>
  );
}
