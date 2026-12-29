"use client";

import { useEffect, useRef, useState, type MutableRefObject } from "react";
import { detectSpeechLocale, speakAssistantReply, stopAssistantSpeech, type AssistantSpeechRefs } from "@/lib/voice/assistant-speech";
import type { AssistantResponse, SpeechRecognitionCtor, SpeechRecognitionLike } from "./types";

interface UseAssistantVoiceOptions {
  isBn: boolean;
  audioMode: "local" | "call";
  command: string;
  setCommand: (v: string) => void;
  running: boolean;
  setRunning: (v: boolean) => void;
  speaking: boolean;
  setSpeaking: (v: boolean) => void;
  setResult: (v: AssistantResponse | null) => void;
  chatHistory: Array<{ role: "user" | "assistant"; content: string }>;
  setChatHistory: React.Dispatch<React.SetStateAction<Array<{ role: "user" | "assistant"; content: string }>>>;
  voiceReplyRef: MutableRefObject<boolean>;
  speechRefs: MutableRefObject<AssistantSpeechRefs>;
  onFallbackCommand: (text: string) => Promise<void>;
}

export function useAssistantVoice(opts: UseAssistantVoiceOptions) {
  const {
    isBn, audioMode, command, setCommand, running, setRunning, speaking, setSpeaking,
    setResult, chatHistory, setChatHistory, voiceReplyRef, speechRefs, onFallbackCommand,
  } = opts;

  const [dictating, setDictating] = useState(false);
  const [listening, setListening] = useState(false);
  const [liveMode, setLiveMode] = useState(false);
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [voiceError, setVoiceError] = useState<string | null>(null);

  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const dictationRecRef = useRef<SpeechRecognitionLike | null>(null);
  const dictationBaseRef = useRef("");
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const maxRecTimerRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const restartTimerRef = useRef<number | null>(null);
  const liveModeRef = useRef(false);
  const recordingAudioRef = useRef(false);
  const busyRef = useRef(false);
  const speakingRef = useRef(false);
  const mountedRef = useRef(true);
  const voiceAbortRef = useRef<AbortController | null>(null);
  const spokenTranscriptRef = useRef("");
  const startLiveTurnRef = useRef<(fromLoop?: boolean) => Promise<void>>(async () => {});

  useEffect(() => { busyRef.current = running; }, [running]);
  useEffect(() => { speakingRef.current = speaking; }, [speaking]);
  useEffect(() => { recordingAudioRef.current = recordingAudio; }, [recordingAudio]);

  function scheduleNextLiveTurn(delayMs = 350) {
    if (!mountedRef.current || !liveModeRef.current || recordingAudioRef.current || speakingRef.current || busyRef.current) return;
    if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
    restartTimerRef.current = window.setTimeout(() => {
      restartTimerRef.current = null;
      if (mountedRef.current && liveModeRef.current && !recordingAudioRef.current && !speakingRef.current && !busyRef.current) {
        void startLiveTurnRef.current(true);
      }
    }, delayMs);
  }

  function stopVadMonitor() {
    if (vadTimerRef.current) { window.clearInterval(vadTimerRef.current); vadTimerRef.current = null; }
    if (maxRecTimerRef.current) { window.clearTimeout(maxRecTimerRef.current); maxRecTimerRef.current = null; }
    if (audioCtxRef.current) { audioCtxRef.current.close().catch(() => {}); audioCtxRef.current = null; }
    setMicLevel(0);
  }

  function stopMediaRecording() {
    stopVadMonitor();
    try {
      if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") { mediaRecRef.current.stop(); return; }
    } catch { /* ignore */ }
    try { mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop()); } catch { /* ignore */ }
    mediaStreamRef.current = null;
    recordingAudioRef.current = false;
    setRecordingAudio(false);
  }

  function stopDictation() {
    try { dictationRecRef.current?.stop(); } catch {
      try { dictationRecRef.current?.abort(); } catch { /* ignore */ }
    }
    dictationRecRef.current = null;
    setDictating(false);
  }

  function stopLiveVoiceSession() {
    liveModeRef.current = false;
    setLiveMode(false);
    if (restartTimerRef.current) { window.clearTimeout(restartTimerRef.current); restartTimerRef.current = null; }
    if (voiceAbortRef.current) { voiceAbortRef.current.abort(); voiceAbortRef.current = null; }
    spokenTranscriptRef.current = "";
    try { recognitionRef.current?.abort(); } catch { /* ignore */ }
    recognitionRef.current = null;
    setListening(false);
    audioChunksRef.current = [];
    stopMediaRecording();
    setRunning(false);
    busyRef.current = false;
    setSpeaking(false);
    speakingRef.current = false;
  }

  function handleToggleDictation() {
    if (audioMode === "call") return;
    setVoiceError(null);
    if (dictating) { stopDictation(); return; }
    if (liveMode || recordingAudio || listening) stopLiveVoiceSession();
    stopAssistantSpeech(speechRefs.current);
    setSpeaking(false);

    const win = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setVoiceError(isBn ? "এই ব্রাউজারে ভয়েস টাইপিং সাপোর্ট নেই। Chrome/Edge ব্যবহার করুন।" : "Web Speech API unavailable.");
      return;
    }
    const rec = new Ctor();
    rec.lang = isBn ? "bn-BD" : "en-US"; rec.interimResults = true; rec.continuous = true;
    dictationBaseRef.current = command.trim();
    rec.onresult = (event) => {
      let spoken = "";
      for (let i = 0; i < event.results.length; i += 1) spoken += event.results[i][0]?.transcript ?? "";
      const clean = spoken.trim();
      const base = dictationBaseRef.current;
      setCommand(base && clean ? `${base} ${clean}` : clean || base);
    };
    rec.onerror = (event) => {
      dictationRecRef.current = null; setDictating(false);
      if (event.error && event.error !== "aborted") {
        setVoiceError(isBn ? `ডিক্টেশন ত্রুটি: ${event.error}। মাইকের অনুমতি (Allow Mic) বা 🗣️ দেখুন।` : `Dictation error: ${event.error}.`);
      }
    };
    rec.onend = () => { dictationRecRef.current = null; setDictating(false); };
    dictationRecRef.current = rec;
    setDictating(true);
    try { rec.start(); } catch { dictationRecRef.current = null; setDictating(false); }
  }

  async function sendVoiceAudioTurn(blob: Blob) {
    if (blob.size < 400) {
      scheduleNextLiveTurn(300);
      return;
    }
    // Always create a brand-new AbortController with a 20s timeout per turn
    voiceAbortRef.current?.abort();
    const controller = new AbortController();
    voiceAbortRef.current = controller;
    const timeoutId = window.setTimeout(() => controller.abort(), 20_000);

    setRunning(true);
    busyRef.current = true;
    setVoiceError(null);
    let willSpeak = false;
    try {
      const dataUrl = await new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(String(reader.result || ""));
        reader.onerror = () => reject(new Error("READ_FAILED"));
        reader.readAsDataURL(blob);
      });
      const res = await fetch("/api/assistant/voice-turn", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ audioBase64: dataUrl, mimeType: blob.type || "audio/webm", locale: isBn ? "bn" : "en", voiceReply: voiceReplyRef.current, history: chatHistory.slice(-10) }),
        signal: controller.signal,
      });
      const data = (await res.json().catch(() => ({}))) as { transcript?: string; detectedLang?: string; reply?: string; error?: string; message?: string; pcTask?: { id?: string } };
      if (!res.ok) {
        const errMsg = data.message || (isBn ? "ভয়েস উত্তর পাওয়া যায়নি।" : "Voice request failed.");
        setVoiceError(errMsg);
        setResult({ reply: errMsg, delegations: [], requiresApproval: false, error: data.error || "VOICE_FAILED" });
        if (res.status === 403 || res.status === 429) stopLiveVoiceSession();
        return;
      }
      const spoken = (data.transcript || "").trim();
      const replyText = (data.reply || "").trim() || (isBn ? "জি ভাই, শুনেছি।" : "Got it.");
      if (!spoken) return;
      setCommand("");
      setResult({ reply: replyText, delegations: [], requiresApproval: false });
      setChatHistory((prev) => [...prev.slice(-8), { role: "user", content: spoken }, { role: "assistant", content: replyText }]);
      // Clear busy BEFORE speaking so `onEnd` -> scheduleNextLiveTurn() can NEVER deadlock on busyRef === true!
      setRunning(false);
      busyRef.current = false;
      if (voiceReplyRef.current && audioMode !== "call") {
        willSpeak = true;
        const ttsLang = data.detectedLang || detectSpeechLocale(replyText, isBn ? "bn" : "en");
        await speakAssistantReply(
          replyText,
          ttsLang,
          speechRefs.current,
          () => { setSpeaking(true); speakingRef.current = true; },
          () => {
            setSpeaking(false);
            speakingRef.current = false;
            scheduleNextLiveTurn(350);
          }
        );
      }
    } catch (err) {
      const isAbort = (err as { name?: string })?.name === "AbortError";
      if (isAbort && !liveModeRef.current) return; // User manually stopped
      setVoiceError(
        isAbort
          ? (isBn ? "ভয়েস সার্ভারে ২০ সেকেন্ডে উত্তর আসেনি (Timeout) — আবার বলুন!" : "Voice request timed out (20s) — please try again.")
          : (isBn ? "নেটওয়ার্ক ত্রুটির কারণে অডিও পাঠানো যায়নি।" : "Network error sending audio.")
      );
    } finally {
      window.clearTimeout(timeoutId);
      if (voiceAbortRef.current === controller) voiceAbortRef.current = null;
      setRunning(false);
      busyRef.current = false;
      if (!willSpeak) scheduleNextLiveTurn(350);
      else if (!speakingRef.current) scheduleNextLiveTurn(450);
    }
  }

  async function startLiveVoiceTurn(fromLoop = false) {
    if (audioMode === "call") return;
    if (fromLoop && (!liveModeRef.current || recordingAudioRef.current || busyRef.current || speakingRef.current)) return;
    setVoiceError(null);
    stopAssistantSpeech(speechRefs.current); setSpeaking(false); speakingRef.current = false;
    if (!fromLoop) { liveModeRef.current = true; setLiveMode(true); }

    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        if (!mountedRef.current || !liveModeRef.current) { stream.getTracks().forEach((t) => t.stop()); return; }
        mediaStreamRef.current = stream;
        const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus") ? "audio/webm;codecs=opus" : MediaRecorder.isTypeSupported("audio/webm") ? "audio/webm" : MediaRecorder.isTypeSupported("audio/mp4") ? "audio/mp4" : "";
        const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        audioChunksRef.current = [];
        recorder.ondataavailable = (ev) => { if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data); };
        let heardSpeech = false; let skipSendOnStop = false;
        recorder.onstop = () => {
          stopVadMonitor();
          const chunks = audioChunksRef.current; audioChunksRef.current = [];
          try { stream.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
          mediaStreamRef.current = null; mediaRecRef.current = null;
          recordingAudioRef.current = false;
          setRecordingAudio(false);
          if (!mountedRef.current) return;
          if (skipSendOnStop) {
            scheduleNextLiveTurn(200);
            return;
          }
          if (chunks.length > 0 && liveModeRef.current) void sendVoiceAudioTurn(new Blob(chunks, { type: recorder.mimeType || "audio/webm" }));
        };
        mediaRecRef.current = recorder;
        recorder.start(250);
        recordingAudioRef.current = true;
        setRecordingAudio(true);
        try {
          const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AudioCtx(); if (ctx.state === "suspended") ctx.resume().catch(() => {});
          audioCtxRef.current = ctx; const src = ctx.createMediaStreamSource(stream); const analyser = ctx.createAnalyser(); analyser.fftSize = 256; src.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount); const startedAt = Date.now(); let silenceSince = 0; let warned = false;
          vadTimerRef.current = window.setInterval(() => {
            if (!mountedRef.current || !mediaRecRef.current || mediaRecRef.current.state === "inactive") { stopVadMonitor(); return; }
            analyser.getByteTimeDomainData(data);
            let sum = 0; for (let i = 0; i < data.length; i += 1) { const n = (data[i] - 128) / 128; sum += n * n; }
            const rms = Math.sqrt(sum / data.length); setMicLevel(Math.min(100, Math.round(rms * 380)));
            if (rms > 0.014) { heardSpeech = true; silenceSince = 0; }
            else if (heardSpeech) { if (!silenceSince) silenceSince = Date.now(); else if (Date.now() - silenceSince >= 1150) stopMediaRecording(); }
            else if (!warned && Date.now() - startedAt > 4500) { warned = true; setVoiceError(isBn ? "মাইক থেকে কোনো শব্দ আসছে না!" : "No audio from mic."); }
          }, 90);
        } catch { /* ignore */ }
        maxRecTimerRef.current = window.setTimeout(() => {
          if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") { if (!heardSpeech) skipSendOnStop = true; stopMediaRecording(); }
        }, 20_000);
        return;
      } catch (err) {
        const name = (err as { name?: string })?.name || "";
        stopLiveVoiceSession();
        setVoiceError(name === "NotAllowedError" || name === "PermissionDeniedError"
          ? (isBn ? "মাইক্রোফোনের অনুমতি (Allow Mic) বন্ধ আছে।" : "Microphone permission denied.")
          : (isBn ? "মাইক্রোফোন চালু হয়নি।" : "Could not start microphone."));
        return;
      }
    }

    const win = window as unknown as { SpeechRecognition?: SpeechRecognitionCtor; webkitSpeechRecognition?: SpeechRecognitionCtor };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) { stopLiveVoiceSession(); setVoiceError(isBn ? "এই ব্রাউজারে লাইভ ভয়েস সাপোর্ট নেই।" : "Live voice unsupported."); return; }
    const rec = new Ctor(); rec.lang = isBn ? "bn-BD" : "en-US"; rec.interimResults = true; rec.continuous = false;
    rec.onresult = (ev) => {
      let tr = ""; for (let i = 0; i < ev.results.length; i += 1) tr += ev.results[i][0]?.transcript ?? "";
      spokenTranscriptRef.current = tr.trim(); setCommand(tr.trim());
    };
    rec.onerror = (ev) => { stopLiveVoiceSession(); if (ev.error && ev.error !== "aborted") setVoiceError(isBn ? `মাইক্রোফোন ত্রুটি: ${ev.error}` : `Mic error: ${ev.error}`); };
    rec.onend = () => { setListening(false); const f = spokenTranscriptRef.current.trim(); spokenTranscriptRef.current = ""; if (f) void onFallbackCommand(f); };
    recognitionRef.current = rec; setListening(true);
    try { rec.start(); } catch { stopLiveVoiceSession(); }
  }

  useEffect(() => {
    startLiveTurnRef.current = startLiveVoiceTurn;
  });

  function handleToggleMic() {
    if (audioMode === "call") return;
    if (liveMode || recordingAudio || listening) stopLiveVoiceSession();
    else void startLiveVoiceTurn(false);
  }

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      liveModeRef.current = false;
      if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
      if (voiceAbortRef.current) voiceAbortRef.current.abort();
      if (vadTimerRef.current) window.clearInterval(vadTimerRef.current);
      if (maxRecTimerRef.current) window.clearTimeout(maxRecTimerRef.current);
      audioCtxRef.current?.close().catch(() => {});
      try { mediaStreamRef.current?.getTracks().forEach((t) => t.stop()); } catch { /* ignore */ }
      try { dictationRecRef.current?.abort(); } catch { /* ignore */ }
      try { recognitionRef.current?.abort(); } catch { /* ignore */ }
    };
  }, []);

  return {
    dictating, listening, liveMode, recordingAudio, micLevel, voiceError, setVoiceError,
    isLiveActive: liveMode || recordingAudio || listening,
    stopDictation, stopLiveVoiceSession, handleToggleDictation, handleToggleMic,
  };
}
