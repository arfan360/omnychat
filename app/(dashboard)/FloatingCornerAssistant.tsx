"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "@/app/providers";
import {
  createSpeechRefs,
  getSavedVoiceGender,
  saveVoiceGender,
  speakAssistantReply,
  stopAssistantSpeech,
  type VoiceGender,
} from "@/lib/voice/assistant-speech";
import {
  GeminiLiveOrb,
  LiveStatusBadge,
  getLiveStateCopy,
  resolveLiveVoiceState,
} from "@/app/_components/GeminiLiveOrb";
import { UnifiedVoiceComposer } from "@/app/_components/UnifiedVoiceComposer";
import { MAX_COMPOSER_ATTACHMENTS, type ComposerAttachment } from "@/lib/ai/composer-attachments";
import { loadSavedPrefs, savePrefs, type CornerMessage, type SpeechRecognitionLike } from "./_corner-assistant/types";
import { CornerMessageList } from "./_corner-assistant/CornerMessageList";
import { CornerPanelHeader } from "./_corner-assistant/CornerPanelHeader";
import { useCornerCommands } from "./_corner-assistant/useCornerCommands";
import { useCornerVoiceLoop } from "./_corner-assistant/useCornerVoiceLoop";

export default function FloatingCornerAssistant() {
  const { locale } = useLocale();
  const isBn = locale === "bn";

  const [mounted, setMounted] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [side, setSide] = useState<"right" | "left">("right");
  const [handsFree, setHandsFree] = useState(false);
  const [wakeOnlyMode, setWakeOnlyMode] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [voiceReply, setVoiceReply] = useState(true);
  const [voiceGender, setVoiceGender] = useState<VoiceGender>("male");
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [inputText, setInputText] = useState("");
  const [attachments, setAttachments] = useState<ComposerAttachment[]>([]);
  const [dictating, setDictating] = useState(false);
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [messages, setMessages] = useState<CornerMessage[]>([]);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const restartTimerRef = useRef<number | null>(null);
  const armedTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const speechRefs = useRef(createSpeechRefs());
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);

  const hydratedRef = useRef(false);
  const handsFreeRef = useRef(false);
  const useAudioLoopRef = useRef(false);
  const wakeOnlyRef = useRef(false);
  const voiceReplyRef = useRef(true);
  const speakingRef = useRef(false);
  const busyRef = useRef(false);
  const armedRef = useRef(false);
  const localeRef = useRef<"bn" | "en">("bn");
  const messagesRef = useRef<CornerMessage[]>([]);
  const startRecognitionRef = useRef<() => void>(() => {});
  const startAudioTurnRef = useRef<(fromLoop?: boolean) => Promise<void>>(async () => {});

  useEffect(() => { handsFreeRef.current = handsFree; }, [handsFree]);
  useEffect(() => { wakeOnlyRef.current = wakeOnlyMode; }, [wakeOnlyMode]);
  useEffect(() => { voiceReplyRef.current = voiceReply; }, [voiceReply]);
  useEffect(() => { speakingRef.current = speaking; }, [speaking]);
  useEffect(() => { busyRef.current = busy; }, [busy]);
  useEffect(() => { localeRef.current = isBn ? "bn" : "en"; }, [isBn]);
  useEffect(() => { messagesRef.current = messages; }, [messages]);

  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const syncViewport = () => setIsDesktop(mq.matches);
    const t = window.setTimeout(() => {
      setMounted(true);
      syncViewport();
      const saved = loadSavedPrefs();
      setVoiceGender(getSavedVoiceGender());
      if (typeof saved.hidden === "boolean") setHidden(saved.hidden);
      if (saved.side === "left" || saved.side === "right") setSide(saved.side);
      if (typeof saved.voiceReply === "boolean") {
        setVoiceReply(saved.voiceReply);
        voiceReplyRef.current = saved.voiceReply;
      }
      if (Array.isArray(saved.messages) && saved.messages.length > 0) {
        const clean = saved.messages.filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string").slice(-12);
        setMessages(clean);
        messagesRef.current = clean;
      }
      hydratedRef.current = true;
    }, 0);
    mq.addEventListener("change", syncViewport);
    return () => { window.clearTimeout(t); mq.removeEventListener("change", syncViewport); };
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    savePrefs({ hidden, side, voiceReply, messages });
    window.dispatchEvent(new CustomEvent("omnichat:voice-reply-changed", { detail: voiceReply }));
  }, [hidden, side, voiceReply, messages]);

  useEffect(() => {
    const onSync = (e: Event) => {
      const val = (e as CustomEvent<boolean>).detail;
      if (typeof val === "boolean" && val !== voiceReplyRef.current) {
        voiceReplyRef.current = val;
        setVoiceReply(val);
        if (!val) { stopAssistantSpeech(speechRefs.current); setSpeaking(false); speakingRef.current = false; }
      }
    };
    window.addEventListener("omnichat:voice-reply-changed", onSync);
    const onGenderSync = (e: Event) => {
      const val = (e as CustomEvent<VoiceGender>).detail;
      if (val === "male" || val === "female") setVoiceGender(val);
    };
    window.addEventListener("omnichat:voice-gender-changed", onGenderSync);
    const onShowCorner = () => { setHidden(false); setPanelOpen(true); };
    window.addEventListener("omnichat:show-corner-assistant", onShowCorner);
    return () => {
      window.removeEventListener("omnichat:voice-reply-changed", onSync);
      window.removeEventListener("omnichat:voice-gender-changed", onGenderSync);
      window.removeEventListener("omnichat:show-corner-assistant", onShowCorner);
    };
  }, []);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el && panelOpen) el.scrollTop = el.scrollHeight;
  }, [messages, busy, interimText, panelOpen]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setHidden((prev) => { const next = !prev; if (!next) setPanelOpen(true); return next; });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const clearArmedWindow = useCallback(() => {
    armedRef.current = false; setArmed(false);
    if (armedTimerRef.current) { window.clearTimeout(armedTimerRef.current); armedTimerRef.current = null; }
  }, []);

  const armCommandWindow = useCallback((ms = 20_000) => {
    armedRef.current = true; setArmed(true);
    if (armedTimerRef.current) window.clearTimeout(armedTimerRef.current);
    armedTimerRef.current = window.setTimeout(() => { armedRef.current = false; setArmed(false); }, ms);
  }, []);

  const pushMessage = useCallback((msg: Omit<CornerMessage, "id">) => {
    setMessages((prev) => [...prev.slice(-19), { ...msg, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` }]);
  }, []);

  const stopRecognitionDirect = useCallback(() => {
    if (restartTimerRef.current) { window.clearTimeout(restartTimerRef.current); restartTimerRef.current = null; }
    try { recRef.current?.abort(); } catch { /* ignore */ }
    recRef.current = null; setListening(false);
  }, []);

  const speakIfAllowed = useCallback(async (text: string, forceSpeak = false, langOverride?: string) => {
    if (!forceSpeak && !voiceReplyRef.current) return;
    if (recRef.current) { try { recRef.current.abort(); } catch { /* ignore */ } recRef.current = null; setListening(false); }
    await speakAssistantReply(
      text, langOverride || localeRef.current, speechRefs.current,
      () => { speakingRef.current = true; setSpeaking(true); },
      () => {
        speakingRef.current = false; setSpeaking(false);
        if (handsFreeRef.current) {
          if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
          restartTimerRef.current = window.setTimeout(() => {
            if (handsFreeRef.current && !speakingRef.current && !busyRef.current) {
              if (useAudioLoopRef.current) void startAudioTurnRef.current(true);
              else startRecognitionRef.current();
            }
          }, 350);
        }
      }
    );
  }, []);

  const setUseAudioLoop = useCallback((v: boolean) => { useAudioLoopRef.current = v; }, []);
  const setHandsFreeSynced = useCallback((v: boolean) => { handsFreeRef.current = v; setHandsFree(v); }, []);
  const setVoiceReplySynced = useCallback((v: boolean) => { voiceReplyRef.current = v; setVoiceReply(v); }, []);
  const setSpeakingSynced = useCallback((v: boolean) => { speakingRef.current = v; setSpeaking(v); }, []);
  const setBusySynced = useCallback((v: boolean) => { busyRef.current = v; setBusy(v); }, []);
  const setAbortCtrl = useCallback((c: AbortController | null) => { abortRef.current = c; }, []);
  const setRecRef = useCallback((r: SpeechRecognitionLike | null) => { recRef.current = r; }, []);
  const setRestartTimer = useCallback((t: number | null) => { restartTimerRef.current = t; }, []);

  const executeCommand = useCornerCommands({
    localeRef, voiceReplyRef, busyRef, messagesRef, speechRefs,
    setHandsFree: setHandsFreeSynced, setUseAudioLoop, setVoiceReply: setVoiceReplySynced,
    setSpeaking: setSpeakingSynced, setBusy: setBusySynced, setAbortCtrl,
    setHidden, setPanelOpen, setStatusNote, clearArmedWindow, armCommandWindow,
    stopRecognition: stopRecognitionDirect, pushMessage, speakIfAllowed,
  });

  const stopSpeech = useCallback(() => {
    stopAssistantSpeech(speechRefs.current);
    speakingRef.current = false;
    setSpeaking(false);
  }, []);

  const voice = useCornerVoiceLoop({
    localeRef, voiceReplyRef, busyRef, speakingRef, handsFreeRef, useAudioLoopRef,
    wakeOnlyRef, armedRef, messagesRef, speechRefs, stopSpeech, inputText, dictating, handsFree,
    recordingAudio, setInputText, setDictating, setHandsFree: setHandsFreeSynced,
    setUseAudioLoop, setRecordingAudio, setListening, setBusy: setBusySynced,
    setMicLevel, setInterimText, setPanelOpen, setStatusNote, clearArmedWindow,
    armCommandWindow, pushMessage, speakIfAllowed, executeCommand, recRef, setRecRef,
    restartTimerRef, setRestartTimer, startRecognitionRef, startAudioTurnRef,
  });

  const handleKillSwitch = () => {
    voice.stopDictation(); voice.stopAllLive(isBn ? "সব কাজ ও ভয়েস সাথে সাথে বন্ধ!" : "Stopped immediately!");
    abortRef.current?.abort(); abortRef.current = null;
    stopAssistantSpeech(speechRefs.current);
    setSpeaking(false); speakingRef.current = false; setBusy(false); busyRef.current = false;
    void fetch("/api/assistant/kill-switch", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reason: "floating_corner_stop" }) }).catch(() => {});
  };

  if (!mounted) return null;

  const liveState = resolveLiveVoiceState({ speaking, busy, listening: listening || armed, recordingAudio, handsFree });
  const silentMode = !voiceReply;
  const liveCopy = getLiveStateCopy(liveState, silentMode, isBn);
  const isMicActive = handsFree || recordingAudio || listening;

  const floatingStyle: React.CSSProperties = {
    position: "fixed", zIndex: 45, bottom: isDesktop ? 20 : 80,
    ...(side === "right" ? { right: isDesktop ? 16 : 12 } : { left: isDesktop ? 268 : 12 }),
  };

  if (hidden) {
    return createPortal(
      <button type="button" onClick={() => { setHidden(false); setPanelOpen(true); }} title="Alt+A" aria-label={isBn ? "AI সহকারী দেখান" : "Show AI Assistant"} style={floatingStyle} className="h-9 px-2 rounded-full bg-slate-900/35 hover:bg-slate-900/85 dark:bg-white/20 dark:hover:bg-white/90 text-white dark:text-slate-900 text-[10px] font-bold backdrop-blur-xs transition cursor-pointer flex items-center gap-1">
        <span className={`w-1.5 h-1.5 rounded-full ${handsFree ? "bg-emerald-400 animate-pulse" : "bg-slate-300"}`} />
        <span>AI</span>
      </button>,
      document.body
    );
  }

  return createPortal(
    <div style={floatingStyle} className={`flex flex-col ${side === "right" ? "items-end" : "items-start"} gap-2`}>
      {panelOpen && (
        <div className="w-[336px] max-w-[calc(100vw-24px)] rounded-2xl border border-slate-200 dark:border-neutral-700 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md shadow-2xl overflow-hidden flex flex-col max-h-[calc(100vh-156px)] md:max-h-[70vh]">
          <CornerPanelHeader
            liveState={liveState} micLevel={micLevel} silentMode={silentMode} fullLabel={liveCopy.fullLabel}
            handsFree={handsFree} wakeOnlyMode={wakeOnlyMode} voiceReply={voiceReply} voiceGender={voiceGender} isBn={isBn}
            onSwapSide={() => setSide((s) => (s === "right" ? "left" : "right"))}
            onHide={() => { setHidden(true); setPanelOpen(false); }}
            onMinimize={() => setPanelOpen(false)}
            onToggleHandsFree={voice.handleToggleHandsFree}
            onToggleVoiceReply={() => setVoiceReply((prev) => { const n = !prev; voiceReplyRef.current = n; if (!n) { stopAssistantSpeech(speechRefs.current); setSpeaking(false); speakingRef.current = false; } setStatusNote(n ? (isBn ? "ভয়েস উত্তর চালু" : "Voice ON") : (isBn ? "সাইলেন্ট মোড" : "Silent ON")); return n; })}
            onToggleVoiceGender={() => { const next: VoiceGender = voiceGender === "male" ? "female" : "male"; setVoiceGender(next); saveVoiceGender(next); setStatusNote(next === "male" ? (isBn ? "♂️ ছেলে ভয়েস চালু" : "♂️ Male voice") : (isBn ? "♀️ মেয়ে ভয়েস চালু" : "♀️ Female voice")); }}
            onKillSwitch={handleKillSwitch}
          />
          <CornerMessageList scrollRef={scrollContainerRef} messages={messages} interimText={interimText} busy={busy} isBn={isBn} />
          {statusNote && (
            <div className="px-3 py-1.5 text-[10px] font-medium text-slate-600 dark:text-neutral-300 bg-slate-50 dark:bg-neutral-950/60 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-2">
              <span className="truncate">{statusNote}</span>
              {recordingAudio && (
                <span className="inline-flex items-end gap-0.5 h-3.5 shrink-0" aria-hidden="true">
                  {[0.55, 1.0, 0.75, 0.45].map((s, i) => (
                    <span key={i} style={{ height: `${Math.max(20, Math.round(micLevel * s))}%` }} className="w-1 rounded-full bg-emerald-500 transition-all duration-75" />
                  ))}
                </span>
              )}
            </div>
          )}
          <div className="p-2.5 border-t border-slate-100 dark:border-neutral-800 bg-slate-50/70 dark:bg-neutral-950/50">
            <UnifiedVoiceComposer
              value={inputText} onChange={setInputText} attachments={attachments}
              onAddAttachments={(items) => setAttachments((p) => [...p, ...items].slice(0, MAX_COMPOSER_ATTACHMENTS))}
              onRemoveAttachment={(id) => setAttachments((p) => p.filter((a) => a.id !== id))}
              onSubmit={() => { if (dictating) voice.stopDictation(); const t = inputText.trim(); const pending = attachments; if (!t && pending.length === 0) return; setInputText(""); setAttachments([]); void executeCommand(t, pending); }}
              isDictating={dictating} onToggleDictation={voice.handleToggleDictation}
              isLiveActive={isMicActive}
              onToggleLiveVoice={() => { if (dictating) voice.stopDictation(); if (isMicActive) voice.stopAllLive(isBn ? "লাইভ মোড বন্ধ করা হয়েছে।" : "Live stopped."); else void voice.handlePushToTalk(false); }}
              liveState={liveState} micLevel={micLevel} silentMode={silentMode} disabled={busy}
              placeholder={isBn ? "বলুন বা লিখুন..." : "Speak or type..."} isBn={isBn} compact
            />
          </div>
          <div className="px-3 py-1.5 bg-slate-50 dark:bg-neutral-950/60 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-neutral-400">
            <div className="flex items-center gap-2">
              <Link href="/assistant" className="hover:underline font-medium">{isBn ? "ফুল পাতা ↗" : "Full page ↗"}</Link>
              <Link href="/settings" className="hover:underline font-medium">API Key ↗</Link>
              <button type="button" onClick={() => setWakeOnlyMode((w) => !w)} className="hover:underline font-medium cursor-pointer">{wakeOnlyMode ? (isBn ? "ওয়েক-মোড" : "Wake") : (isBn ? "সরাসরি কথা" : "Direct")}</button>
            </div>
            {messages.length > 0 && (
              <button type="button" onClick={() => { setMessages([]); clearArmedWindow(); setStatusNote(isBn ? "মেমোরি পরিষ্কার।" : "Memory cleared."); }} className="hover:text-rose-600 font-medium cursor-pointer">
                {isBn ? `মেমোরি (${messages.length}) ✕` : `Clear (${messages.length})`}
              </button>
            )}
          </div>
        </div>
      )}
      <div className={`flex flex-col ${side === "right" ? "items-end" : "items-start"} gap-1.5`}>
        <LiveStatusBadge state={liveState} silentMode={silentMode} isBn={isBn} />
        <div className="flex items-center gap-1.5">
          {!panelOpen && (
            <button type="button" onClick={() => setHidden(true)} title="Alt+A" aria-label={isBn ? "লুকান" : "Hide"} className="w-7 h-7 rounded-full bg-white/90 dark:bg-neutral-800/90 border border-slate-200 dark:border-neutral-700 text-slate-500 hover:text-slate-900 dark:hover:text-white shadow-sm text-[11px] font-bold flex items-center justify-center cursor-pointer transition">×</button>
          )}
          <button
            type="button" onClick={() => setPanelOpen((o) => !o)} aria-label={isBn ? "AI সহকারী" : "Corner AI Assistant"}
            className={`relative h-12 rounded-full pl-2 pr-3.5 shadow-xl flex items-center gap-2 text-xs font-bold transition cursor-pointer border ${
              liveState === "listening" ? "bg-emerald-950/95 text-white border-emerald-400/70 ring-4 ring-emerald-500/20"
                : liveState === "thinking" ? "bg-slate-900 text-amber-100 border-amber-400/70 ring-4 ring-amber-500/20"
                  : liveState === "speaking" && !silentMode ? "bg-indigo-950 text-white border-violet-400/70 ring-4 ring-violet-500/20"
                    : "bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-transparent hover:opacity-95"
            }`}
          >
            <GeminiLiveOrb state={liveState} micLevel={micLevel} silentMode={silentMode} size="sm" />
            <span className="hidden sm:inline">{silentMode && liveState === "idle" ? (isBn ? "🔇 শুধু কাজ" : "🔇 Silent") : isBn ? "AI ভাই" : "AI"}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
