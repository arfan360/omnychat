"use client";

import { useCallback, useEffect, useRef, type MutableRefObject } from "react";
import {
  detectHideCommand,
  detectPcQuickAction,
  detectSilentModeCommand,
  parseWakeWord,
  stopAssistantSpeech,
  type AssistantSpeechRefs,
} from "@/lib/voice/assistant-speech";
import type { ComposerAttachment } from "@/lib/ai/composer-attachments";
import type { CornerMessage, SpeechRecognitionCtor, SpeechRecognitionLike } from "./types";

interface UseCornerVoiceLoopOptions {
  localeRef: MutableRefObject<"bn" | "en">;
  voiceReplyRef: MutableRefObject<boolean>;
  busyRef: MutableRefObject<boolean>;
  speakingRef: MutableRefObject<boolean>;
  handsFreeRef: MutableRefObject<boolean>;
  useAudioLoopRef: MutableRefObject<boolean>;
  wakeOnlyRef: MutableRefObject<boolean>;
  armedRef: MutableRefObject<boolean>;
  messagesRef: MutableRefObject<CornerMessage[]>;
  speechRefs: MutableRefObject<AssistantSpeechRefs>;
  stopSpeech: () => void;
  inputText: string;
  dictating: boolean;
  handsFree: boolean;
  recordingAudio: boolean;
  setInputText: (v: string) => void;
  setDictating: (v: boolean) => void;
  setHandsFree: (v: boolean) => void;
  setUseAudioLoop: (v: boolean) => void;
  setRecordingAudio: (v: boolean) => void;
  setListening: (v: boolean) => void;
  setBusy: (v: boolean) => void;
  setMicLevel: (v: number) => void;
  setInterimText: (v: string) => void;
  setPanelOpen: (v: boolean) => void;
  setStatusNote: (v: string | null) => void;
  clearArmedWindow: () => void;
  armCommandWindow: (ms?: number) => void;
  pushMessage: (msg: Omit<CornerMessage, "id">) => void;
  speakIfAllowed: (text: string, forceSpeak?: boolean, langOverride?: string) => Promise<void>;
  executeCommand: (rawText: string, attachedItems?: ComposerAttachment[]) => Promise<void>;
  recRef: MutableRefObject<SpeechRecognitionLike | null>;
  setRecRef: (r: SpeechRecognitionLike | null) => void;
  restartTimerRef: MutableRefObject<number | null>;
  setRestartTimer: (t: number | null) => void;
  startRecognitionRef: MutableRefObject<() => void>;
  startAudioTurnRef: MutableRefObject<(fromLoop?: boolean) => Promise<void>>;
}

export function useCornerVoiceLoop(opts: UseCornerVoiceLoopOptions) {
  const {
    localeRef, voiceReplyRef, busyRef, speakingRef, handsFreeRef, useAudioLoopRef,
    wakeOnlyRef, armedRef, messagesRef, speechRefs, stopSpeech, inputText, dictating, handsFree,
    recordingAudio, setInputText, setDictating, setHandsFree, setUseAudioLoop,
    setRecordingAudio, setListening, setBusy, setMicLevel, setInterimText,
    setPanelOpen, setStatusNote, clearArmedWindow, armCommandWindow, pushMessage,
    speakIfAllowed, executeCommand, recRef, setRecRef, restartTimerRef, setRestartTimer,
    startRecognitionRef, startAudioTurnRef,
  } = opts;

  const dictationRecRef = useRef<SpeechRecognitionLike | null>(null);
  const dictationBaseRef = useRef("");
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const maxRecTimerRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const mountedRef = useRef(true);
  const voiceAbortRef = useRef<AbortController | null>(null);
  const handleTranscriptRef = useRef<(t: string, fromWake: boolean) => void>(() => {});

  const stopRecognition = useCallback(() => {
    if (restartTimerRef.current) { window.clearTimeout(restartTimerRef.current); setRestartTimer(null); }
    try { recRef.current?.abort(); } catch { /* ignore */ }
    setRecRef(null);
    setListening(false);
  }, [recRef, restartTimerRef, setListening, setRecRef, setRestartTimer]);

  const stopVadMonitor = useCallback(() => {
    if (vadTimerRef.current) { window.clearInterval(vadTimerRef.current); vadTimerRef.current = null; }
    if (maxRecTimerRef.current) { window.clearTimeout(maxRecTimerRef.current); maxRecTimerRef.current = null; }
    if (audioCtxRef.current) { audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
    setMicLevel(0);
  }, [setMicLevel]);

  const stopMediaRecording = useCallback(() => {
    stopVadMonitor();
    try {
      if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") { mediaRecRef.current.stop(); return; }
    } catch { /* ignore */ }
    try { mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop()); } catch { /* ignore */ }
    mediaStreamRef.current = null;
    setRecordingAudio(false);
  }, [setRecordingAudio, stopVadMonitor]);

  const stopDictation = useCallback(() => {
    try { dictationRecRef.current?.stop(); } catch {
      try { dictationRecRef.current?.abort(); } catch { /* ignore */ }
    }
    dictationRecRef.current = null;
    setDictating(false);
  }, [setDictating]);

  const stopAllLive = useCallback((note?: string) => {
    setHandsFree(false);
    setUseAudioLoop(false);
    clearArmedWindow();
    stopRecognition();
    if (voiceAbortRef.current) { voiceAbortRef.current.abort(); voiceAbortRef.current = null; }
    audioChunksRef.current = [];
    stopMediaRecording();
    setBusy(false);
    setInterimText("");
    if (note) setStatusNote(note);
  }, [clearArmedWindow, setBusy, setHandsFree, setInterimText, setStatusNote, setUseAudioLoop, stopMediaRecording, stopRecognition]);

  const handleTranscript = useCallback((rawTranscript: string, fromWake: boolean) => {
    const clean = rawTranscript.trim();
    if (!clean) return;
    if (fromWake) {
      const parsed = parseWakeWord(clean);
      if (detectSilentModeCommand(clean) || detectHideCommand(clean)) { void executeCommand(clean); return; }
      if (parsed.wakeOnly) {
        armCommandWindow(20_000); setPanelOpen(true);
        const ack = localeRef.current === "bn" ? "জি ভাই, শুনছি! বলুন, কী কাজ করতে হবে?" : "Yes, I am listening!";
        pushMessage({ role: "assistant", text: ack }); void speakIfAllowed(ack); return;
      }
      if (parsed.detected && parsed.command) { clearArmedWindow(); setPanelOpen(true); void executeCommand(parsed.command); return; }
      if (!wakeOnlyRef.current || armedRef.current) { clearArmedWindow(); setPanelOpen(true); void executeCommand(clean); return; }
      setStatusNote(localeRef.current === "bn" ? `শোনা গেছে: "${clean.slice(0, 35)}" — "ভাই শুনছো?" বলুন` : `Heard: "${clean.slice(0, 35)}"`);
      return;
    }
    void executeCommand(clean);
  }, [armCommandWindow, armedRef, clearArmedWindow, executeCommand, localeRef, pushMessage, setPanelOpen, setStatusNote, speakIfAllowed, wakeOnlyRef]);

  useEffect(() => { handleTranscriptRef.current = handleTranscript; }, [handleTranscript]);

  const startRecognition = useCallback((continuousMode = true) => {
    if (typeof window === "undefined" || speakingRef.current || recRef.current) return;
    const win = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) { setHandsFree(false); setStatusNote(localeRef.current === "bn" ? "এই ব্রাউজারে ভয়েস সাপোর্ট নেই।" : "Voice API unavailable."); return; }
    const rec = new Ctor();
    rec.lang = localeRef.current === "bn" ? "bn-BD" : "en-US"; rec.interimResults = true; rec.continuous = continuousMode;
    rec.onresult = (event) => {
      let interim = ""; let finalChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i]; const piece = res?.[0]?.transcript ?? "";
        if (res?.isFinal) finalChunk += piece; else interim += piece;
      }
      setInterimText(interim.trim());
      if (finalChunk.trim()) { setInterimText(""); handleTranscriptRef.current(finalChunk.trim(), continuousMode); }
    };
    rec.onerror = (event) => {
      const code = event.error;
      if (code === "not-allowed" || code === "service-not-allowed") {
        setHandsFree(false); setStatusNote(localeRef.current === "bn" ? "মাইক্রোফোনের অনুমতি (Allow Mic) বন্ধ আছে।" : "Mic permission denied.");
      } else if (code === "network" && continuousMode && handsFreeRef.current) {
        setUseAudioLoop(true); stopRecognition();
        setStatusNote(localeRef.current === "bn" ? "🎙️ সরাসরি AI ভয়েস লাইভ মোড চালু!" : "🎙️ Switched to direct AI live voice!");
        void startAudioTurnRef.current(true);
      } else if (code && code !== "no-speech" && code !== "aborted") {
        setStatusNote(localeRef.current === "bn" ? `মাইক সমস্যা: ${code}` : `Mic issue: ${code}`);
      }
    };
    rec.onend = () => {
      setRecRef(null); setListening(false);
      if (mountedRef.current && handsFreeRef.current && !speakingRef.current && continuousMode && !useAudioLoopRef.current) {
        if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
        setRestartTimer(window.setTimeout(() => {
          if (mountedRef.current && handsFreeRef.current && !speakingRef.current && !useAudioLoopRef.current) startRecognitionRef.current();
        }, 400));
      }
    };
    setRecRef(rec);
    try { rec.start(); setListening(true); } catch { setRecRef(null); setListening(false); }
  }, [handsFreeRef, localeRef, recRef, restartTimerRef, setHandsFree, setInterimText, setListening, setRecRef, setRestartTimer, setStatusNote, setUseAudioLoop, speakingRef, startAudioTurnRef, startRecognitionRef, stopRecognition, useAudioLoopRef]);

  useEffect(() => { startRecognitionRef.current = () => startRecognition(true); }, [startRecognition, startRecognitionRef]);

  const sendAudioToAssistant = useCallback(async (blob: Blob, fallbackPreviewText = "", fromLiveLoop = false) => {
    const curLocale = localeRef.current;
    const resume = () => {
      if (mountedRef.current && handsFreeRef.current && useAudioLoopRef.current && !speakingRef.current && !busyRef.current) {
        if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
        setRestartTimer(window.setTimeout(() => {
          if (mountedRef.current && handsFreeRef.current && useAudioLoopRef.current && !speakingRef.current && !busyRef.current) void startAudioTurnRef.current(true);
        }, 400));
      }
    };
    if (blob.size < 400) {
      if (fallbackPreviewText.trim()) { await executeCommand(fallbackPreviewText.trim()); resume(); return; }
      if (!fromLiveLoop) setStatusNote(curLocale === "bn" ? "কোনো স্পষ্ট কথা শোনা যায়নি।" : "No clear speech heard.");
      resume(); return;
    }
    voiceAbortRef.current?.abort();
    const controller = new AbortController();
    voiceAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 20_000);

    setBusy(true); setStatusNote(curLocale === "bn" ? "Omnichat AI শুনছে..." : "Listening...");
    let spokeReply = false;
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader(); reader.onload = () => resolve(String(reader.result || "")); reader.onerror = () => reject(new Error("read failed")); reader.readAsDataURL(blob);
      });
      const historyPayload = messagesRef.current.slice(-10).filter((m) => !m.errorCode).map((m) => ({ role: m.role, content: m.text.replace(/^🎙️\s*/, "") }));
      const res = await fetch("/api/assistant/voice-turn", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audioBase64: dataUrl, mimeType: blob.type || "audio/webm", locale: curLocale, voiceReply: voiceReplyRef.current, history: historyPayload }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; transcript?: string; detectedLang?: string; reply?: string; error?: string; message?: string; fallbackToPreview?: boolean; pcTask?: { id?: string } };
      if (!res.ok || !data.ok) {
        if ((data.fallbackToPreview || res.status === 403 || res.status === 502) && fallbackPreviewText.trim()) {
          setBusy(false); setStatusNote(null); spokeReply = voiceReplyRef.current; await executeCommand(fallbackPreviewText.trim()); return;
        }
        if (res.status === 403 || res.status === 429) { setHandsFree(false); setUseAudioLoop(false); }
        pushMessage({ role: "assistant", text: data.message || (curLocale === "bn" ? "অডিও উত্তর পাওয়া যায়নি।" : "Voice turn failed."), errorCode: data.error || "VOICE_FAILED" });
        setStatusNote(null); return;
      }
      const spoken = (data.transcript || "").trim() || fallbackPreviewText.trim();
      if (!spoken) { if (!fromLiveLoop) setStatusNote(curLocale === "bn" ? "স্পষ্ট কথা শোনা যায়নি।" : "No clear speech."); return; }
      if (/(লাইভ\s*বন্ধ|মাইক\s*বন্ধ|কথা\s*শেষ|stop\s*live|end\s*live|close\s*mic)/i.test(spoken) || detectSilentModeCommand(spoken) || detectHideCommand(spoken) || (!data.pcTask?.id && detectPcQuickAction(spoken))) {
        setBusy(false); setStatusNote(null); spokeReply = true; await executeCommand(spoken); return;
      }
      const replyText = (data.reply || "").trim() || (curLocale === "bn" ? "জি ভাই, শুনেছি।" : "Got it.");
      pushMessage({ role: "user", text: `🎙️ ${spoken}` });
      pushMessage({ role: "assistant", text: replyText, pcQueued: Boolean(data.pcTask?.id) });
      setStatusNote(null);
      setBusy(false);
      spokeReply = voiceReplyRef.current;
      await speakIfAllowed(replyText, false, data.detectedLang);
    } catch (err) {
      const isAbort = (err as { name?: string })?.name === "AbortError";
      if (isAbort && !handsFreeRef.current) return;
      if (!isAbort && fallbackPreviewText.trim()) { setBusy(false); setStatusNote(null); spokeReply = voiceReplyRef.current; await executeCommand(fallbackPreviewText.trim()); return; }
      pushMessage({ role: "assistant", text: isAbort ? (curLocale === "bn" ? "ভয়েস সার্ভারে ২০ সেকেন্ডে উত্তর আসেনি (Timeout)।" : "Voice timed out (20s).") : (curLocale === "bn" ? "নেটওয়ার্ক ত্রুটি।" : "Network error."), errorCode: isAbort ? "TIMEOUT" : "NETWORK_ERROR" });
      setStatusNote(null);
    } finally {
      window.clearTimeout(timeoutId);
      if (voiceAbortRef.current === controller) voiceAbortRef.current = null;
      setBusy(false);
      if (!spokeReply || !speakingRef.current) resume();
    }
  }, [busyRef, executeCommand, handsFreeRef, localeRef, messagesRef, pushMessage, restartTimerRef, setBusy, setHandsFree, setRestartTimer, setStatusNote, setUseAudioLoop, speakIfAllowed, speakingRef, startAudioTurnRef, useAudioLoopRef, voiceReplyRef]);

  const handlePushToTalk = useCallback(async (fromLiveLoop = false) => {
    const isBn = localeRef.current === "bn";
    if (!fromLiveLoop && mediaRecRef.current) { stopRecognition(); setInterimText(""); stopMediaRecording(); return; }
    if (fromLiveLoop && (Boolean(mediaRecRef.current) || busyRef.current || speakingRef.current || !handsFreeRef.current)) return;
    stopRecognition(); stopSpeech(); setInterimText("");
    if (!fromLiveLoop) { setUseAudioLoop(true); setHandsFree(true); }
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!mountedRef.current || !handsFreeRef.current) { stream.getTracks().forEach((tr) => tr.stop()); return; }
        mediaStreamRef.current = stream;
        const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "";
        const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        audioChunksRef.current = [];
        recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data); };
        let heardSpeech = false; let skipSendOnStop = false;
        recorder.onstop = () => {
          stopVadMonitor(); stopRecognition();
          const chunks = audioChunksRef.current; audioChunksRef.current = [];
          try { stream.getTracks().forEach((tr) => tr.stop()); } catch { /* ignore */ }
          mediaStreamRef.current = null; mediaRecRef.current = null; setRecordingAudio(false); setInterimText("");
          if (!mountedRef.current) return;
          if (skipSendOnStop) {
            if (handsFreeRef.current && useAudioLoopRef.current && !busyRef.current && !speakingRef.current) {
              setRestartTimer(window.setTimeout(() => { if (mountedRef.current && handsFreeRef.current && useAudioLoopRef.current && !busyRef.current && !speakingRef.current) void startAudioTurnRef.current(true); }, 200));
            }
            return;
          }
          if (chunks.length > 0) void sendAudioToAssistant(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }), "", true);
        };
        mediaRecRef.current = recorder; recorder.start(250); setRecordingAudio(true);
        setStatusNote(isBn ? "🔴 লাইভ চালু — কথা বলুন!" : "🔴 Live ON — speak naturally!");
        try {
          const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AudioCtx(); if (ctx.state === "suspended") ctx.resume().catch(() => {});
          audioCtxRef.current = ctx; const src = ctx.createMediaStreamSource(stream); const analyser = ctx.createAnalyser(); analyser.fftSize = 256; src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount); let silenceSince = 0; const startedAt = Date.now(); let warned = false;
          vadTimerRef.current = window.setInterval(() => {
            if (!mountedRef.current || !mediaRecRef.current || mediaRecRef.current.state === "inactive") { stopVadMonitor(); return; }
            analyser.getByteTimeDomainData(data);
            let sum = 0; for (let i = 0; i < data.length; i += 1) { const n = (data[i] - 128) / 128; sum += n * n; }
            const rms = Math.sqrt(sum / data.length); setMicLevel(Math.min(100, Math.round(rms * 380)));
            if (rms > 0.014) { heardSpeech = true; silenceSince = 0; }
            else if (heardSpeech) { if (!silenceSince) silenceSince = Date.now(); else if (Date.now() - silenceSince >= 1150) stopMediaRecording(); }
            else if (!warned && Date.now() - startedAt > 4000) { warned = true; setStatusNote(isBn ? "⚠️ মাইক থেকে কোনো শব্দ আসছে না!" : "⚠️ No audio from mic!"); }
          }, 90);
        } catch { /* ignore */ }
        maxRecTimerRef.current = window.setTimeout(() => {
          if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") { if (!heardSpeech) skipSendOnStop = true; stopMediaRecording(); }
        }, 20_000);
        return;
      } catch (err) {
        const name = (err as { name?: string })?.name || "";
        stopAllLive(name === "NotAllowedError" || name === "PermissionDeniedError" ? (isBn ? "মাইক্রোফোনের অনুমতি (Allow Mic) দিন।" : "Allow mic permission.") : (isBn ? "মাইক্রোফোন পাওয়া যায়নি।" : "No microphone found."));
        return;
      }
    }
    setStatusNote(isBn ? "বলুন..." : "Speak now...");
    startRecognition(false);
  }, [busyRef, handsFreeRef, localeRef, sendAudioToAssistant, setHandsFree, setInterimText, setMicLevel, setRecordingAudio, setRestartTimer, setStatusNote, setUseAudioLoop, speakingRef, startAudioTurnRef, startRecognition, stopAllLive, stopMediaRecording, stopRecognition, stopSpeech, stopVadMonitor, useAudioLoopRef]);

  useEffect(() => { startAudioTurnRef.current = handlePushToTalk; }, [handlePushToTalk, startAudioTurnRef]);

  const handleToggleHandsFree = useCallback(() => {
    const isBn = localeRef.current === "bn";
    if (handsFree) { stopAllLive(isBn ? "হ্যান্ডস-ফ্রি বন্ধ করা হয়েছে।" : "Hands-free paused."); }
    else {
      stopMediaRecording(); setUseAudioLoop(false); setHandsFree(true);
      setStatusNote(isBn ? (wakeOnlyRef.current ? 'চালু আছে — বলুন: "ভাই শুনছো?"' : "লাইভ চালু আছে — সরাসরি কথা বলুন!") : "Live mode ON!");
      startRecognition(true);
    }
  }, [handsFree, localeRef, setHandsFree, setStatusNote, setUseAudioLoop, startRecognition, stopAllLive, stopMediaRecording, wakeOnlyRef]);

  const handleToggleDictation = useCallback(() => {
    if (dictating) { stopDictation(); setStatusNote(localeRef.current === "bn" ? "ডিক্টেশন বন্ধ — নীল → বাটনে পাঠান।" : "Dictation paused."); return; }
    if (handsFreeRef.current || recordingAudio) stopAllLive();
    stopSpeech();
    const win = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) { setStatusNote(localeRef.current === "bn" ? "ডিক্টেশন সাপোর্ট নেই — 🗣️ আইকন ব্যবহার করুন।" : "Dictation unavailable."); return; }
    const rec = new Ctor();
    rec.lang = localeRef.current === "bn" ? "bn-BD" : "en-US"; rec.interimResults = true; rec.continuous = true;
    dictationBaseRef.current = inputText.trim();
    rec.onresult = (ev) => {
      let s = ""; for (let i = 0; i < ev.results.length; i += 1) s += ev.results[i]?.[0]?.transcript ?? "";
      const c = s.trim(); const b = dictationBaseRef.current;
      setInputText(b && c ? `${b} ${c}` : c || b);
    };
    rec.onerror = (ev) => {
      if (ev.error === "network") setStatusNote(localeRef.current === "bn" ? "ডিক্টেশন সার্ভিস বন্ধ — 🗣️ ব্যবহার করুন!" : "Dictation offline — use 🗣️!");
      else if (ev.error === "not-allowed" || ev.error === "service-not-allowed") setStatusNote(localeRef.current === "bn" ? "মাইকের অনুমতি (Allow Mic) দিন।" : "Allow mic.");
      dictationRecRef.current = null; setDictating(false);
    };
    rec.onend = () => { dictationRecRef.current = null; setDictating(false); };
    dictationRecRef.current = rec;
    try { rec.start(); setDictating(true); setStatusNote(localeRef.current === "bn" ? "ডিক্টেশন চালু — শেষে নীল → চাপুন!" : "Dictating..."); }
    catch { dictationRecRef.current = null; setDictating(false); }
  }, [dictating, handsFreeRef, inputText, localeRef, recordingAudio, setDictating, setInputText, setStatusNote, stopAllLive, stopDictation, stopSpeech]);

  useEffect(() => {
    mountedRef.current = true;
    const refs = speechRefs.current;
    return () => {
      mountedRef.current = false;
      stopDictation(); stopRecognition(); stopMediaRecording(); clearArmedWindow();
      stopAssistantSpeech(refs);
    };
  }, [clearArmedWindow, speechRefs, stopDictation, stopMediaRecording, stopRecognition]);

  return { stopRecognition, stopDictation, stopMediaRecording, stopAllLive, handlePushToTalk, handleToggleHandsFree, handleToggleDictation };
}
