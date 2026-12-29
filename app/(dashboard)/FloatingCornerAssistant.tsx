"use client";

import Link from "next/link";
import { createPortal } from "react-dom";
import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "@/app/providers";
import {
  createSpeechRefs,
  detectHideCommand,
  detectPcQuickAction,
  detectSilentModeCommand,
  parseWakeWord,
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
  resultIndex: number;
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

interface CornerMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  errorCode?: string;
  pcQueued?: boolean;
}

const STORAGE_KEY = "omnichat_corner_assistant_v1";

interface SavedCornerPrefs {
  hidden?: boolean;
  side?: "right" | "left";
  voiceReply?: boolean;
  messages?: CornerMessage[];
}

function loadSavedPrefs(): SavedCornerPrefs {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as SavedCornerPrefs;
  } catch {
    return {};
  }
}

function savePrefs(partial: {
  hidden: boolean;
  side: "right" | "left";
  voiceReply: boolean;
  messages: CornerMessage[];
}) {
  try {
    window.localStorage.setItem(
      STORAGE_KEY,
      JSON.stringify({
        ...partial,
        messages: partial.messages.slice(-12),
      })
    );
  } catch {
    // Ignore storage quota errors
  }
}

export default function FloatingCornerAssistant() {
  const { locale } = useLocale();
  const isBn = locale === "bn";

  const [mounted, setMounted] = useState(false);
  const [isDesktop, setIsDesktop] = useState(false);
  const [hidden, setHidden] = useState(false);
  const [panelOpen, setPanelOpen] = useState(false);
  const [side, setSide] = useState<"right" | "left">("right");
  const [handsFree, setHandsFree] = useState(false);
  const [wakeOnlyMode, setWakeOnlyMode] = useState(false); // default FALSE = Direct Talk
  const [recordingAudio, setRecordingAudio] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [voiceReply, setVoiceReply] = useState(true);
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useState(false);
  const [interimText, setInterimText] = useState("");
  const [inputText, setInputText] = useState("");
  const [statusNote, setStatusNote] = useState<string | null>(null);
  const [messages, setMessages] = useState<CornerMessage[]>([]);

  const recRef = useRef<SpeechRecognitionLike | null>(null);
  const mediaRecRef = useRef<MediaRecorder | null>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const vadTimerRef = useRef<number | null>(null);
  const maxRecTimerRef = useRef<number | null>(null);
  const audioChunksRef = useRef<Blob[]>([]);
  const restartTimerRef = useRef<number | null>(null);
  const armedTimerRef = useRef<number | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const speechRefs = useRef(createSpeechRefs());
  const scrollContainerRef = useRef<HTMLDivElement | null>(null);
  const hydratedRef = useRef(false);

  // Refs for fresh state inside long-lived SpeechRecognition callbacks
  const handsFreeRef = useRef(false);
  const wakeOnlyRef = useRef(false);
  const voiceReplyRef = useRef(true);
  const speakingRef = useRef(false);
  const busyRef = useRef(false);
  const armedRef = useRef(false);
  const localeRef = useRef<"bn" | "en">(isBn ? "bn" : "en");
  const messagesRef = useRef<CornerMessage[]>([]);
  const mountedRef = useRef(true);
  const handleTranscriptRef = useRef<(raw: string, fromWake: boolean) => void>(() => {});
  const startRecognitionRef = useRef<() => void>(() => {});

  useEffect(() => {
    handsFreeRef.current = handsFree;
  }, [handsFree]);
  useEffect(() => {
    wakeOnlyRef.current = wakeOnlyMode;
  }, [wakeOnlyMode]);
  useEffect(() => {
    voiceReplyRef.current = voiceReply;
  }, [voiceReply]);
  useEffect(() => {
    speakingRef.current = speaking;
  }, [speaking]);
  useEffect(() => {
    busyRef.current = busy;
  }, [busy]);
  useEffect(() => {
    localeRef.current = isBn ? "bn" : "en";
  }, [isBn]);
  useEffect(() => {
    messagesRef.current = messages;
  }, [messages]);

  // Hydrate saved preferences & memory once after mount (never overwrite before reading!)
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 768px)");
    const syncViewport = () => setIsDesktop(mq.matches);
    const t = window.setTimeout(() => {
      setMounted(true);
      syncViewport();
      const saved = loadSavedPrefs();
      if (typeof saved.hidden === "boolean") setHidden(saved.hidden);
      if (saved.side === "left" || saved.side === "right") setSide(saved.side);
      if (typeof saved.voiceReply === "boolean") {
        setVoiceReply(saved.voiceReply);
        voiceReplyRef.current = saved.voiceReply;
      }
      if (Array.isArray(saved.messages) && saved.messages.length > 0) {
        const clean = saved.messages
          .filter((m) => m && (m.role === "user" || m.role === "assistant") && typeof m.text === "string")
          .slice(-12);
        setMessages(clean);
        messagesRef.current = clean;
      }
      hydratedRef.current = true;
    }, 0);
    mq.addEventListener("change", syncViewport);
    return () => {
      window.clearTimeout(t);
      mq.removeEventListener("change", syncViewport);
    };
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    savePrefs({ hidden, side, voiceReply, messages });
  }, [hidden, side, voiceReply, messages]);

  useEffect(() => {
    const el = scrollContainerRef.current;
    if (el && panelOpen) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, busy, interimText, panelOpen]);

  // Keyboard shortcut Alt+A toggles Show/Hide from any page
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.altKey && e.key.toLowerCase() === "a") {
        e.preventDefault();
        setHidden((prev) => {
          const next = !prev;
          if (!next) setPanelOpen(true);
          return next;
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const clearArmedWindow = useCallback(() => {
    armedRef.current = false;
    setArmed(false);
    if (armedTimerRef.current) {
      window.clearTimeout(armedTimerRef.current);
      armedTimerRef.current = null;
    }
  }, []);

  const armCommandWindow = useCallback((ms = 20_000) => {
    armedRef.current = true;
    setArmed(true);
    if (armedTimerRef.current) window.clearTimeout(armedTimerRef.current);
    armedTimerRef.current = window.setTimeout(() => {
      armedRef.current = false;
      setArmed(false);
    }, ms);
  }, []);

  const pushMessage = useCallback((msg: Omit<CornerMessage, "id">) => {
    setMessages((prev) => [
      ...prev.slice(-19),
      { ...msg, id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}` },
    ]);
  }, []);

  const stopRecognition = useCallback(() => {
    if (restartTimerRef.current) {
      window.clearTimeout(restartTimerRef.current);
      restartTimerRef.current = null;
    }
    try {
      recRef.current?.abort();
    } catch {
      // Ignore
    }
    recRef.current = null;
    setListening(false);
  }, []);

  const speakIfAllowed = useCallback(
    async (text: string, forceSpeak = false) => {
      if (!forceSpeak && !voiceReplyRef.current) {
        return;
      }
      // Pause mic while AI speaks so it never triggers on its own voice
      if (recRef.current) {
        try {
          recRef.current.abort();
        } catch {
          // Ignore
        }
        recRef.current = null;
        setListening(false);
      }

      await speakAssistantReply(
        text,
        localeRef.current,
        speechRefs.current,
        () => {
          if (!mountedRef.current) return;
          speakingRef.current = true;
          setSpeaking(true);
        },
        () => {
          if (!mountedRef.current) return;
          speakingRef.current = false;
          setSpeaking(false);
          if (handsFreeRef.current) {
            if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
            restartTimerRef.current = window.setTimeout(() => {
              if (mountedRef.current && handsFreeRef.current && !speakingRef.current) {
                startRecognitionRef.current();
              }
            }, 350);
          }
        }
      );
    },
    []
  );

  const executeCommand = useCallback(
    async (rawText: string) => {
      const text = rawText.trim();
      if (!text || busyRef.current) return;

      const curLocale = localeRef.current;

      // 0. Standalone wake phrase check (works for both push-to-talk and typed tests)
      const wakeCheck = parseWakeWord(text);
      if (wakeCheck.wakeOnly) {
        armCommandWindow(20_000);
        const ack =
          curLocale === "bn"
            ? "জি ভাই, শুনছি! বলুন, কী কাজ করতে হবে?"
            : "Yes, I am listening! What should I do?";
        pushMessage({ role: "user", text });
        pushMessage({ role: "assistant", text: ack });
        await speakIfAllowed(ack);
        return;
      }

      // 1. Silent mode voice toggles
      const silentCmd = detectSilentModeCommand(text);
      if (silentCmd === "mute") {
        setVoiceReply(false);
        voiceReplyRef.current = false;
        stopAssistantSpeech(speechRefs.current);
        setSpeaking(false);
        speakingRef.current = false;
        pushMessage({ role: "user", text });
        pushMessage({
          role: "assistant",
          text:
            curLocale === "bn"
              ? "জি ভাই, এখন থেকে মুখে উত্তর দেওয়া বন্ধ — চুপচাপ শুধু কাজ করবো।"
              : "Voice replies muted. I will work silently from now on.",
        });
        setStatusNote(curLocale === "bn" ? "সাইলেন্ট মোড চালু" : "Silent mode ON");
        return;
      }
      if (silentCmd === "unmute") {
        setVoiceReply(true);
        voiceReplyRef.current = true;
        const reply =
          curLocale === "bn"
            ? "জি ভাই, ভয়েস উত্তর আবার চালু করেছি। বলুন কী করতে হবে?"
            : "Voice replies are back on. How can I help?";
        pushMessage({ role: "user", text });
        pushMessage({ role: "assistant", text: reply });
        setStatusNote(curLocale === "bn" ? "ভয়েস উত্তর চালু" : "Voice reply ON");
        await speakIfAllowed(reply, true);
        return;
      }

      // 2. Hide voice command
      if (detectHideCommand(text)) {
        const reply =
          curLocale === "bn"
            ? "জি ভাই, স্ক্রিন থেকে লুকিয়ে যাচ্ছি। আবার আনতে Alt+A চাপবেন।"
            : "Hiding from screen. Press Alt+A anytime to bring me back.";
        pushMessage({ role: "user", text });
        pushMessage({ role: "assistant", text: reply });
        await speakIfAllowed(reply);
        setHidden(true);
        setPanelOpen(false);
        return;
      }

      // 3. Direct PC quick actions (screenshot, open app, open website, volume)
      const pcAction = detectPcQuickAction(text);
      if (pcAction) {
        pushMessage({ role: "user", text });
        setBusy(true);
        busyRef.current = true;
        try {
          const res = await fetch("/api/assistant/tasks", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              command: pcAction.command,
              taskType: pcAction.taskType,
              targetDevice: "desktop",
              audioMode: "local",
              locale: curLocale,
            }),
          });
          if (res.ok) {
            const reply = curLocale === "bn" ? pcAction.replyBn : pcAction.replyEn;
            pushMessage({ role: "assistant", text: reply, pcQueued: true });
            await speakIfAllowed(reply);
          } else {
            const errText =
              curLocale === "bn"
                ? "পিসিতে টাস্ক পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।"
                : "Could not send task to your PC. Please try again.";
            pushMessage({ role: "assistant", text: errText });
            await speakIfAllowed(errText);
          }
        } catch {
          const errText =
            curLocale === "bn"
              ? "নেটওয়ার্ক ত্রুটির কারণে পিসিতে কমান্ড পাঠানো যায়নি।"
              : "Network error sending task to PC.";
          pushMessage({ role: "assistant", text: errText });
          await speakIfAllowed(errText);
        } finally {
          setBusy(false);
          busyRef.current = false;
        }
        return;
      }

      // 4. Normal AI conversation with history
      pushMessage({ role: "user", text });
      setBusy(true);
      busyRef.current = true;
      setStatusNote(null);

      const historyPayload = messagesRef.current
        .slice(-10)
        .filter((m) => !m.errorCode)
        .map((m) => ({ role: m.role, content: m.text }));

      const controller = new AbortController();
      abortRef.current = controller;

      try {
        const res = await fetch("/api/assistant/command", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            command: text,
            mode: "local",
            locale: curLocale,
            voiceReply: voiceReplyRef.current,
            history: historyPayload,
          }),
          signal: controller.signal,
        });
        const data = (await res.json().catch(() => ({}))) as {
          reply?: string;
          message?: string;
          error?: string;
        };

        if (!res.ok) {
          const errMsg =
            data.message ||
            (curLocale === "bn"
              ? "AI উত্তর দিতে পারেনি। Settings থেকে API Key যাচাই করুন।"
              : "AI could not respond. Check your API key in Settings.");
          pushMessage({
            role: "assistant",
            text: errMsg,
            errorCode: data.error || "REQUEST_FAILED",
          });
          await speakIfAllowed(errMsg);
          return;
        }

        const replyText =
          (data.reply || data.message || "").trim() ||
          (curLocale === "bn" ? "কাজটি গ্রহণ করা হয়েছে।" : "Done.");
        pushMessage({ role: "assistant", text: replyText });
        await speakIfAllowed(replyText);
      } catch (err) {
        if ((err as { name?: string })?.name !== "AbortError") {
          const netMsg =
            curLocale === "bn"
              ? "সার্ভারে যোগাযোগ করা যায়নি। আবার চেষ্টা করুন।"
              : "Could not reach server. Please try again.";
          pushMessage({ role: "assistant", text: netMsg, errorCode: "NETWORK_ERROR" });
          await speakIfAllowed(netMsg);
        }
      } finally {
        setBusy(false);
        busyRef.current = false;
        abortRef.current = null;
      }
    },
    [armCommandWindow, pushMessage, speakIfAllowed]
  );

  const handleTranscript = useCallback(
    (rawTranscript: string, fromWake: boolean) => {
      const clean = rawTranscript.trim();
      if (!clean) return;

      if (fromWake) {
        const parsed = parseWakeWord(clean);

        // Always allow immediate mute/unmute/hide even without wake phrase
        const silentCmd = detectSilentModeCommand(clean);
        if (silentCmd || detectHideCommand(clean)) {
          void executeCommand(clean);
          return;
        }

        if (parsed.wakeOnly) {
          armCommandWindow(20_000);
          setPanelOpen(true);
          const ack =
            localeRef.current === "bn"
              ? "জি ভাই, শুনছি! বলুন, কী কাজ করতে হবে?"
              : "Yes, I am listening! What should I do?";
          pushMessage({ role: "assistant", text: ack });
          void speakIfAllowed(ack);
          return;
        }

        if (parsed.detected && parsed.command) {
          clearArmedWindow();
          setPanelOpen(true);
          void executeCommand(parsed.command);
          return;
        }

        // If Wake-Only mode is OFF (default Direct Talk), send every sentence straight to Gemini!
        if (!wakeOnlyRef.current) {
          clearArmedWindow();
          setPanelOpen(true);
          void executeCommand(clean);
          return;
        }

        // If user already said "ভাই শুনছো?" within last 20 seconds, treat next sentence as the command
        if (armedRef.current) {
          clearArmedWindow();
          void executeCommand(clean);
          return;
        }

        // In Wake-Only mode, show what was heard instead of silently dropping it
        setStatusNote(
          localeRef.current === "bn"
            ? `শোনা গেছে: "${clean.slice(0, 35)}" — শুরু করতে "ভাই শুনছো?" বলুন`
            : `Heard: "${clean.slice(0, 35)}" — say "Hey assistant" first`
        );
        return;
      }

      // Single-shot manual mic press always sends directly
      void executeCommand(clean);
    },
    [armCommandWindow, clearArmedWindow, executeCommand, pushMessage, speakIfAllowed]
  );

  useEffect(() => {
    handleTranscriptRef.current = handleTranscript;
  }, [handleTranscript]);

  const startRecognition = useCallback((continuousMode = true) => {
    if (typeof window === "undefined" || speakingRef.current) return;
    const win = window as unknown as {
      SpeechRecognition?: SpeechRecognitionCtor;
      webkitSpeechRecognition?: SpeechRecognitionCtor;
    };
    const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
    if (!Ctor) {
      setHandsFree(false);
      handsFreeRef.current = false;
      setStatusNote(
        localeRef.current === "bn"
          ? "এই ব্রাউজারে ভয়েস সাপোর্ট নেই — Chrome/Edge ব্যবহার করুন বা নিচে লিখুন।"
          : "Voice API unavailable — use Chrome/Edge or type below."
      );
      return;
    }

    if (recRef.current) return;

    const rec = new Ctor();
    rec.lang = localeRef.current === "bn" ? "bn-BD" : "en-US";
    rec.interimResults = true;
    rec.continuous = continuousMode;

    rec.onresult = (event) => {
      let interim = "";
      let finalChunk = "";
      for (let i = event.resultIndex; i < event.results.length; i += 1) {
        const res = event.results[i];
        const piece = res?.[0]?.transcript ?? "";
        if (res?.isFinal) finalChunk += piece;
        else interim += piece;
      }
      setInterimText(interim.trim());
      if (finalChunk.trim()) {
        setInterimText("");
        handleTranscriptRef.current(finalChunk.trim(), continuousMode);
      }
    };

    rec.onerror = (event) => {
      const code = event.error;
      if (code === "not-allowed" || code === "service-not-allowed") {
        setHandsFree(false);
        handsFreeRef.current = false;
        setStatusNote(
          localeRef.current === "bn"
            ? "মাইক্রোফোনের অনুমতি (Allow Mic) বন্ধ আছে। ব্রাউজার সেটিংস থেকে Allow করুন।"
            : "Microphone permission was denied. Allow mic access in browser settings."
        );
      } else if (code === "network") {
        setHandsFree(false);
        handsFreeRef.current = false;
        setStatusNote(
          localeRef.current === "bn"
            ? "ব্রাউজারের লাইভ ভয়েস সার্ভিস বন্ধ আছে — নিচের 🎙️ বাটনে চেপে সরাসরি Omnichat AI-এর সাথে কথা বলুন!"
            : "Live browser speech service unavailable — tap 🎙️ below to talk directly with Omnichat AI!"
        );
      } else if (code === "audio-capture") {
        setHandsFree(false);
        handsFreeRef.current = false;
        setStatusNote(
          localeRef.current === "bn"
            ? "কোনো মাইক্রোফোন পাওয়া যায়নি। পিসিতে মাইক কানেক্ট আছে কিনা দেখুন।"
            : "No microphone detected."
        );
      } else if (code === "no-speech" && !continuousMode) {
        setStatusNote(
          localeRef.current === "bn"
            ? "কিছু শোনা যায়নি — মাইকের কাছে কথা বলুন অথবা 🎙️ চেপে কথা বলুন।"
            : "No speech heard — speak closer or tap 🎙️."
        );
      } else if (code && code !== "no-speech" && code !== "aborted") {
        setStatusNote(
          localeRef.current === "bn"
            ? `মাইক সমস্যা: ${code} — নিচের 🎙️ বাটন ব্যবহার করুন।`
            : `Mic issue: ${code} — try the 🎙️ button below.`
        );
      }
    };

    rec.onend = () => {
      recRef.current = null;
      setListening(false);
      if (mountedRef.current && handsFreeRef.current && !speakingRef.current && continuousMode) {
        if (restartTimerRef.current) window.clearTimeout(restartTimerRef.current);
        restartTimerRef.current = window.setTimeout(() => {
          if (mountedRef.current && handsFreeRef.current && !speakingRef.current) {
            startRecognitionRef.current();
          }
        }, 400);
      }
    };

    recRef.current = rec;
    try {
      rec.start();
      setListening(true);
    } catch {
      recRef.current = null;
      setListening(false);
    }
  }, []);

  useEffect(() => {
    startRecognitionRef.current = () => startRecognition(true);
  }, [startRecognition]);

  const stopVadMonitor = useCallback(() => {
    if (vadTimerRef.current) {
      window.clearInterval(vadTimerRef.current);
      vadTimerRef.current = null;
    }
    if (maxRecTimerRef.current) {
      window.clearTimeout(maxRecTimerRef.current);
      maxRecTimerRef.current = null;
    }
    if (audioCtxRef.current) {
      audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    setMicLevel(0);
  }, []);

  const stopMediaRecording = useCallback(() => {
    stopVadMonitor();
    try {
      if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
        // Flush final buffered audio before stopping; recorder.onstop releases tracks cleanly
        try {
          mediaRecRef.current.requestData();
        } catch {
          // Ignore if unsupported
        }
        mediaRecRef.current.stop();
        return;
      }
    } catch {
      // Ignore
    }
    try {
      mediaStreamRef.current?.getTracks().forEach((tr) => tr.stop());
    } catch {
      // Ignore
    }
    mediaStreamRef.current = null;
    setRecordingAudio(false);
  }, [stopVadMonitor]);

  const sendAudioToAssistant = useCallback(
    async (blob: Blob) => {
      const curLocale = localeRef.current;
      if (blob.size < 400) {
        setStatusNote(
          curLocale === "bn"
            ? "কোনো স্পষ্ট কথা শোনা যায়নি — মাইকের কাছে স্পষ্ট করে বলুন।"
            : "No clear speech heard — please try speaking clearly."
        );
        return;
      }

      setBusy(true);
      busyRef.current = true;
      setStatusNote(
        curLocale === "bn"
          ? "Omnichat AI আপনার কথা শুনছে ও উত্তর তৈরি করছে..."
          : "Omnichat AI is listening and responding..."
      );

      try {
        const dataUrl = await new Promise<string>((resolve, reject) => {
          const reader = new FileReader();
          reader.onload = () => resolve(String(reader.result || ""));
          reader.onerror = () => reject(new Error("read failed"));
          reader.readAsDataURL(blob);
        });

        const historyPayload = messagesRef.current
          .slice(-10)
          .filter((m) => !m.errorCode)
          .map((m) => ({ role: m.role, content: m.text }));

        const res = await fetch("/api/assistant/voice-turn", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            audioBase64: dataUrl,
            mimeType: blob.type || "audio/webm",
            locale: curLocale,
            voiceReply: voiceReplyRef.current,
            history: historyPayload,
          }),
        });
        const data = (await res.json().catch(() => ({}))) as {
          ok?: boolean;
          transcript?: string;
          reply?: string;
          error?: string;
          message?: string;
        };

        if (!res.ok || !data.ok) {
          const errMsg =
            data.message ||
            (curLocale === "bn" ? "অডিও থেকে উত্তর পাওয়া যায়নি।" : "Voice turn failed.");
          pushMessage({ role: "assistant", text: errMsg, errorCode: data.error || "VOICE_FAILED" });
          setStatusNote(null);
          return;
        }

        const spoken = (data.transcript || "").trim();
        if (!spoken) {
          setStatusNote(
            curLocale === "bn"
              ? "অডিওতে কোনো স্পষ্ট কথা শোনা যায়নি — আবার চেষ্টা করুন।"
              : "No clear speech detected — try again."
          );
          return;
        }

        // Handle instant local commands (Silent mode / Hide / PC quick action)
        if (
          detectSilentModeCommand(spoken) ||
          detectHideCommand(spoken) ||
          detectPcQuickAction(spoken)
        ) {
          setBusy(false);
          busyRef.current = false;
          setStatusNote(null);
          await executeCommand(spoken);
          return;
        }

        const replyText = (data.reply || "").trim() || (curLocale === "bn" ? "জি ভাই, শুনেছি।" : "Got it.");
        pushMessage({ role: "user", text: `🎙️ ${spoken}` });
        pushMessage({ role: "assistant", text: replyText });
        setStatusNote(null);
        await speakIfAllowed(replyText);
      } catch {
        pushMessage({
          role: "assistant",
          text:
            curLocale === "bn"
              ? "নেটওয়ার্ক ত্রুটির কারণে অডিও পাঠানো যায়নি।"
              : "Network error sending audio.",
          errorCode: "NETWORK_ERROR",
        });
        setStatusNote(null);
      } finally {
        setBusy(false);
        busyRef.current = false;
      }
    },
    [executeCommand, pushMessage, speakIfAllowed]
  );

  useEffect(() => {
    mountedRef.current = true;
    const refs = speechRefs.current;
    return () => {
      mountedRef.current = false;
      stopRecognition();
      stopMediaRecording();
      clearArmedWindow();
      abortRef.current?.abort();
      stopAssistantSpeech(refs);
    };
  }, [clearArmedWindow, stopMediaRecording, stopRecognition]);

  function handleToggleHandsFree() {
    if (handsFree) {
      setHandsFree(false);
      handsFreeRef.current = false;
      clearArmedWindow();
      stopRecognition();
      setInterimText("");
      setStatusNote(isBn ? "হ্যান্ডস-ফ্রি বন্ধ করা হয়েছে।" : "Hands-free paused.");
    } else {
      stopMediaRecording();
      setHandsFree(true);
      handsFreeRef.current = true;
      setStatusNote(
        isBn
          ? wakeOnlyRef.current
            ? 'চালু আছে — মুখে বলুন: "ভাই শুনছো?"'
            : "চালু আছে — সরাসরি যেকোনো কথা বলুন!"
          : wakeOnlyRef.current
            ? 'Listening — say "Hey assistant"'
            : "Listening — speak directly!"
      );
      startRecognition(true);
    }
  }

  async function handlePushToTalk() {
    // If currently recording audio, stop & send right now!
    if (recordingAudio && mediaRecRef.current) {
      stopRecognition();
      setInterimText("");
      stopMediaRecording();
      return;
    }

    // Stop any running Web Speech / TTS so mic is cleanly free
    stopRecognition();
    stopAssistantSpeech(speechRefs.current);
    setSpeaking(false);
    speakingRef.current = false;
    setInterimText("");

    if (handsFree) {
      setHandsFree(false);
      handsFreeRef.current = false;
    }

    // Real-time Hybrid Voice:
    //  1) Live volume meter + Auto-Silence Detection (VAD) stops 1.3s after you finish speaking!
    //  2) Live SpeechRecognition overlay streams words on screen AS you speak (when browser supports it)
    //  3) Always falls back cleanly to recorded audio -> /api/assistant/voice-turn so it NEVER fails silently!
    if (typeof navigator !== "undefined" && navigator.mediaDevices?.getUserMedia && typeof MediaRecorder !== "undefined") {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;

        const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
          ? "audio/webm;codecs=opus"
          : MediaRecorder.isTypeSupported("audio/webm")
            ? "audio/webm"
            : MediaRecorder.isTypeSupported("audio/mp4")
              ? "audio/mp4"
              : "";
        const recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
        audioChunksRef.current = [];
        recorder.ondataavailable = (ev) => {
          if (ev.data && ev.data.size > 0) audioChunksRef.current.push(ev.data);
        };

        // Best-effort live streaming captions while recording (never blocks or double-sends!)
        let livePreviewSent = false;
        let lastPreviewText = "";
        try {
          const win = window as unknown as {
            SpeechRecognition?: SpeechRecognitionCtor;
            webkitSpeechRecognition?: SpeechRecognitionCtor;
          };
          const Ctor = win.SpeechRecognition || win.webkitSpeechRecognition;
          if (Ctor) {
            const previewRec = new Ctor();
            previewRec.lang = localeRef.current === "bn" ? "bn-BD" : "en-US";
            previewRec.interimResults = true;
            previewRec.continuous = true;
            previewRec.onresult = (event) => {
              let full = "";
              for (let i = 0; i < event.results.length; i += 1) {
                full += event.results[i]?.[0]?.transcript ?? "";
              }
              const trimmed = full.trim();
              if (trimmed) {
                lastPreviewText = trimmed;
                setInterimText(trimmed);
              }
            };
            previewRec.onerror = () => {
              // Silent: recorded audio handles everything automatically
            };
            recRef.current = previewRec;
            previewRec.start();
          }
        } catch {
          // Silent fallback to pure audio
        }

        recorder.onstop = () => {
          stopVadMonitor();
          stopRecognition();
          const chunks = audioChunksRef.current;
          audioChunksRef.current = [];
          try {
            stream.getTracks().forEach((tr) => tr.stop());
          } catch {
            // Ignore
          }
          mediaStreamRef.current = null;
          mediaRecRef.current = null;
          setRecordingAudio(false);
          setInterimText("");

          if (livePreviewSent || !mountedRef.current) return;
          if (chunks.length > 0) {
            const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
            void sendAudioToAssistant(blob);
          } else if (lastPreviewText) {
            livePreviewSent = true;
            void executeCommand(lastPreviewText);
          }
        };

        mediaRecRef.current = recorder;
        recorder.start(250);
        setRecordingAudio(true);
        setStatusNote(
          isBn
            ? "🎙️ শুনছি — সরাসরি বলুন (কথা শেষ হলে নিজে থেকেই পাঠাবে)!"
            : "🎙️ Listening — speak now (auto-sends when you pause)!"
        );

        // Live Audio Meter + Auto-Silence Detection (VAD)
        try {
          const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
          const ctx = new AudioCtx();
          if (ctx.state === "suspended") {
            ctx.resume().catch(() => {});
          }
          audioCtxRef.current = ctx;
          const source = ctx.createMediaStreamSource(stream);
          const analyser = ctx.createAnalyser();
          analyser.fftSize = 256;
          source.connect(analyser);
          const data = new Uint8Array(analyser.frequencyBinCount);

          const startedAt = Date.now();
          let heardSpeech = false;
          let silenceSince = 0;
          let warnedNoAudio = false;

          vadTimerRef.current = window.setInterval(() => {
            if (!mountedRef.current || !mediaRecRef.current || mediaRecRef.current.state === "inactive") {
              stopVadMonitor();
              return;
            }
            analyser.getByteTimeDomainData(data);
            let sumSq = 0;
            for (let i = 0; i < data.length; i += 1) {
              const norm = (data[i] - 128) / 128;
              sumSq += norm * norm;
            }
            const rms = Math.sqrt(sumSq / data.length);
            const pct = Math.min(100, Math.round(rms * 380));
            setMicLevel(pct);

            if (rms > 0.022) {
              heardSpeech = true;
              silenceSince = 0;
              if (warnedNoAudio) {
                warnedNoAudio = false;
                setStatusNote(
                  isBn
                    ? "🎙️ আপনার কথা পাচ্ছি — শেষ হলে নিজে থেকেই পাঠাবে!"
                    : "🎙️ Hearing you — auto-sends when you pause!"
                );
              }
            } else if (heardSpeech) {
              if (!silenceSince) silenceSince = Date.now();
              else if (Date.now() - silenceSince >= 1300) {
                // User finished speaking! Auto-stop & send right away
                stopMediaRecording();
              }
            } else if (!warnedNoAudio && Date.now() - startedAt > 4000) {
              warnedNoAudio = true;
              setStatusNote(
                isBn
                  ? "⚠️ মাইক থেকে কোনো শব্দ আসছে না — Google Chrome/Edge-এ খুলুন বা পিসির মাইক চেক করুন!"
                  : "⚠️ No audio from mic — open in Chrome/Edge or check PC mic input!"
              );
            }
          }, 90);
        } catch {
          // VAD unavailable — manual tap still works
        }

        // Hard safety cap (20s)
        maxRecTimerRef.current = window.setTimeout(() => {
          if (mediaRecRef.current && mediaRecRef.current.state !== "inactive") {
            stopMediaRecording();
          }
        }, 20_000);
        return;
      } catch (err) {
        const name = (err as { name?: string })?.name || "";
        if (name === "NotAllowedError" || name === "PermissionDeniedError") {
          setStatusNote(
            isBn
              ? "মাইক্রোফোনের অনুমতি (Allow Mic) দিন, তারপর আবার 🎙️ চাপুন।"
              : "Please allow microphone permission, then tap 🎙️ again."
          );
          return;
        }
        if (name === "NotFoundError") {
          setStatusNote(
            isBn ? "কোনো মাইক্রোফোন পাওয়া যায়নি।" : "No microphone found."
          );
          return;
        }
      }
    }

    // Fallback: Web Speech single-shot
    setStatusNote(isBn ? "বলুন..." : "Speak now...");
    startRecognition(false);
  }

  function handleKillSwitch() {
    setHandsFree(false);
    handsFreeRef.current = false;
    clearArmedWindow();
    stopRecognition();
    audioChunksRef.current = [];
    stopMediaRecording();
    abortRef.current?.abort();
    abortRef.current = null;
    stopAssistantSpeech(speechRefs.current);
    setSpeaking(false);
    speakingRef.current = false;
    setBusy(false);
    busyRef.current = false;
    setInterimText("");
    setStatusNote(isBn ? "সব কাজ ও ভয়েস সাথে সাথে বন্ধ!" : "Stopped immediately!");
    void fetch("/api/assistant/kill-switch", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "floating_corner_stop" }),
    }).catch(() => {});
  }

  function handleToggleVoiceReply() {
    setVoiceReply((prev) => {
      const next = !prev;
      voiceReplyRef.current = next;
      if (!next) {
        stopAssistantSpeech(speechRefs.current);
        setSpeaking(false);
        speakingRef.current = false;
        setStatusNote(
          isBn ? "সাইলেন্ট মোড: শুধু কাজ করবে, কথা বলবে না" : "Silent work mode ON"
        );
      } else {
        setStatusNote(isBn ? "ভয়েস উত্তর চালু আছে" : "Voice reply ON");
      }
      return next;
    });
  }

  if (!mounted) return null;

  const floatingStyle: React.CSSProperties = {
    position: "fixed",
    zIndex: 45,
    bottom: isDesktop ? 20 : 76,
    ...(side === "right" ? { right: 12 } : { left: 12 }),
  };

  // Hidden state: ultra-subtle translucent pill so user can always restore (+ Alt+A)
  if (hidden) {
    return createPortal(
      <button
        type="button"
        onClick={() => {
          setHidden(false);
          setPanelOpen(true);
        }}
        title={isBn ? "AI সহকারী দেখান (Alt+A)" : "Show AI Assistant (Alt+A)"}
        aria-label={isBn ? "AI সহকারী দেখান" : "Show AI Assistant"}
        style={{
          position: "fixed",
          zIndex: 45,
          bottom: isDesktop ? 16 : 76,
          ...(side === "right" ? { right: 4 } : { left: 4 }),
        }}
        className="h-9 px-2 rounded-full bg-slate-900/35 hover:bg-slate-900/85 dark:bg-white/20 dark:hover:bg-white/90 text-white dark:text-slate-900 text-[10px] font-bold backdrop-blur-xs transition cursor-pointer flex items-center gap-1"
      >
        <span className={`w-1.5 h-1.5 rounded-full ${handsFree ? "bg-emerald-400 animate-pulse" : "bg-slate-300"}`} />
        <span>AI</span>
      </button>,
      document.body
    );
  }

  return createPortal(
    <div
      style={floatingStyle}
      className={`flex flex-col ${side === "right" ? "items-end" : "items-start"} gap-2`}
    >
      {/* Expandable Corner Panel */}
      {panelOpen && (
        <div className="w-[330px] max-w-[calc(100vw-24px)] rounded-2xl border border-slate-200 dark:border-neutral-700 bg-white/95 dark:bg-neutral-900/95 backdrop-blur-md shadow-2xl overflow-hidden flex flex-col max-h-[70vh]">
          {/* Header */}
          <div className="px-3.5 py-2.5 bg-slate-900 dark:bg-neutral-950 text-white flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 ${
                  speaking
                    ? "bg-cyan-400 animate-pulse"
                    : armed || listening
                      ? "bg-emerald-400 animate-pulse"
                      : "bg-slate-400"
                }`}
              />
              <div className="min-w-0">
                <p className="text-xs font-bold truncate">
                  {isBn ? "ব্যাকগ্রাউন্ড AI সহকারী" : "Corner AI Assistant"}
                </p>
                <p className="text-[10px] text-slate-300 truncate">
                  {speaking
                    ? isBn
                      ? "কথা বলছি..."
                      : "Speaking..."
                    : armed
                      ? isBn
                        ? "শুনছি — আপনার কমান্ড বলুন..."
                        : "Armed — speak your command"
                      : handsFree
                        ? isBn
                          ? '"ভাই শুনছো?" বলুন'
                          : 'Say "Hey assistant"'
                        : voiceReply
                          ? isBn
                            ? "ভয়েস উত্তর চালু"
                            : "Voice reply ON"
                          : isBn
                            ? "সাইলেন্ট (শুধু কাজ)"
                            : "Silent work mode"}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={() => setSide((s) => (s === "right" ? "left" : "right"))}
                title={isBn ? "অন্য কর্নারে নিন" : "Move corner"}
                className="w-7 h-7 rounded-lg hover:bg-white/15 text-[11px] flex items-center justify-center cursor-pointer"
              >
                ⇄
              </button>
              <button
                type="button"
                onClick={() => {
                  setHidden(true);
                  setPanelOpen(false);
                }}
                title={isBn ? "স্ক্রিন থেকে লুকান (Alt+A)" : "Hide from screen (Alt+A)"}
                className="px-2 h-7 rounded-lg hover:bg-white/15 text-[10px] font-semibold cursor-pointer"
              >
                {isBn ? "লুকান" : "Hide"}
              </button>
              <button
                type="button"
                onClick={() => setPanelOpen(false)}
                title={isBn ? "ছোট করুন" : "Minimize"}
                className="w-7 h-7 rounded-lg hover:bg-white/15 text-xs flex items-center justify-center cursor-pointer"
              >
                —
              </button>
            </div>
          </div>

          {/* Control Bar: Hands-Free | Silent Mode | Stop */}
          <div className="px-3 py-2 border-b border-slate-100 dark:border-neutral-800 flex items-center gap-1.5 bg-slate-50 dark:bg-neutral-900">
            <button
              type="button"
              onClick={handleToggleHandsFree}
              className={`flex-1 px-2 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                handsFree
                  ? "bg-emerald-600 text-white"
                  : "bg-white dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-200 hover:border-emerald-500/50"
              }`}
            >
              {handsFree
                ? isBn
                  ? '🟢 শুনছি ("ভাই শুনছো?")'
                  : "🟢 Hands-Free ON"
                : isBn
                  ? "🎙️ হ্যান্ডস-ফ্রি"
                  : "🎙️ Hands-Free"}
            </button>
            <button
              type="button"
              onClick={handleToggleVoiceReply}
              title={
                isBn
                  ? "বন্ধ করলে মুখে উত্তর দেবে না, চুপচাপ শুধু কাজ করবে"
                  : "Mute voice replies and work silently"
              }
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                voiceReply
                  ? "bg-blue-600 text-white"
                  : "bg-amber-100 dark:bg-amber-950/60 text-amber-800 dark:text-amber-300 border border-amber-300 dark:border-amber-700"
              }`}
            >
              {voiceReply ? (isBn ? "🔊 উত্তর" : "🔊 Speak") : isBn ? "🔇 শুধু কাজ" : "🔇 Silent"}
            </button>
            <button
              type="button"
              onClick={handleKillSwitch}
              title={isBn ? "সব কাজ ও কথা বন্ধ" : "Emergency Stop"}
              className="px-2 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-bold cursor-pointer"
            >
              STOP
            </button>
          </div>

          {/* Messages */}
          <div
            ref={scrollContainerRef}
            className="flex-1 overflow-y-auto px-3 py-3 space-y-2.5 min-h-[140px] max-h-[260px]"
          >
            {messages.length === 0 && (
              <div className="text-[11px] text-slate-500 dark:text-neutral-400 space-y-1.5 bg-slate-50 dark:bg-neutral-800/50 rounded-xl p-3">
                <p className="font-semibold text-slate-700 dark:text-neutral-200">
                  {isBn ? "যেভাবে ব্যবহার করবেন:" : "Quick tips:"}
                </p>
                <p>
                  {isBn
                    ? '• হ্যান্ডস-ফ্রি চালু করে বলুন: "ভাই শুনছো?"'
                    : '• Turn on Hands-Free & say "Hey assistant"'}
                </p>
                <p>
                  {isBn
                    ? '• মুখে বলুন: "উত্তর বন্ধ" (শুধু কাজ করবে) / "কথা বলো"'
                    : '• Say "Silent mode" (work only) or "Speak again"'}
                </p>
                <p>
                  {isBn
                    ? '• পিসির কাজ: "স্ক্রিনশট নাও", "নোটপ্যাড খোলো", "ইউটিউব খোলো"'
                    : '• PC actions: "screenshot", "open YouTube", "open Notepad"'}
                </p>
                <p>
                  {isBn ? "• লুকাতে/আনতে: Alt+A চাপুন" : "• Hide/Show shortcut: Alt+A"}
                </p>
              </div>
            )}

            {messages.map((m) => (
              <div
                key={m.id}
                className={`flex flex-col ${m.role === "user" ? "items-end" : "items-start"}`}
              >
                <div
                  className={`max-w-[88%] rounded-2xl px-3 py-2 text-xs leading-relaxed whitespace-pre-wrap ${
                    m.role === "user"
                      ? "bg-slate-900 dark:bg-white text-white dark:text-slate-900"
                      : m.errorCode
                        ? "bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200 border border-amber-300 dark:border-amber-800"
                        : "bg-slate-100 dark:bg-neutral-800 text-slate-800 dark:text-neutral-100"
                  }`}
                >
                  {m.text}
                </div>
                {(m.errorCode === "NO_API_KEY" ||
                  m.errorCode === "DAILY_QUOTA_EXCEEDED" ||
                  m.errorCode === "ADMIN_API_DISABLED") && (
                  <Link
                    href="/settings"
                    className="mt-1 inline-flex items-center text-[11px] font-bold text-blue-600 dark:text-blue-400 hover:underline"
                  >
                    {isBn ? "🔑 Settings-এ API Key যোগ করুন →" : "🔑 Add API Key in Settings →"}
                  </Link>
                )}
                {m.pcQueued && (
                  <Link
                    href="/assistant"
                    className="mt-1 inline-flex items-center text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline"
                  >
                    {isBn ? "লাইভ টাস্ক দেখুন →" : "View live task →"}
                  </Link>
                )}
              </div>
            ))}

            {interimText && (
              <div className="text-[11px] italic text-emerald-700 dark:text-emerald-300 bg-emerald-50 dark:bg-emerald-950/40 rounded-xl px-2.5 py-1.5">
                🎙️ {interimText}
              </div>
            )}

            {busy && (
              <div className="text-[11px] text-slate-500 dark:text-neutral-400 animate-pulse">
                {isBn ? "কাজ করছি..." : "Working..."}
              </div>
            )}
          </div>

          {statusNote && (
            <div className="px-3 py-1.5 text-[10px] font-medium text-slate-600 dark:text-neutral-300 bg-slate-50 dark:bg-neutral-950/60 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-2">
              <span className="truncate">{statusNote}</span>
              {recordingAudio && (
                <span className="inline-flex items-end gap-0.5 h-3.5 shrink-0" aria-hidden="true">
                  {[0.55, 1.0, 0.75, 0.45].map((scale, i) => (
                    <span
                      key={i}
                      style={{ height: `${Math.max(20, Math.round(micLevel * scale))}%` }}
                      className="w-1 rounded-full bg-emerald-500 transition-all duration-75"
                    />
                  ))}
                </span>
              )}
            </div>
          )}

          {/* Input Row */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!inputText.trim()) return;
              const txt = inputText.trim();
              setInputText("");
              void executeCommand(txt);
            }}
            className="p-2.5 border-t border-slate-200 dark:border-neutral-800 flex items-center gap-1.5 bg-white dark:bg-neutral-900"
          >
            <button
              type="button"
              onClick={handlePushToTalk}
              title={
                recordingAudio
                  ? isBn
                    ? "এখনই Omnichat AI-তে পাঠান"
                    : "Send now to Omnichat AI"
                  : isBn
                    ? "সরাসরি কথা বলুন (Omnichat AI ভয়েস)"
                    : "Speak directly with Omnichat AI"
              }
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 cursor-pointer transition ${
                recordingAudio
                  ? "bg-rose-600 text-white animate-pulse ring-2 ring-rose-400"
                  : listening
                    ? "bg-emerald-600 text-white animate-pulse"
                    : "bg-slate-100 dark:bg-neutral-800 hover:bg-emerald-100 text-slate-700 dark:text-neutral-200"
              }`}
            >
              {recordingAudio ? "⏹" : "🎙️"}
            </button>
            <input
              type="text"
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              placeholder={isBn ? "বলুন বা লিখুন..." : "Speak or type..."}
              className="flex-1 min-w-0 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-950 px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
            <button
              type="submit"
              disabled={busy || !inputText.trim()}
              className="px-3 h-9 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold disabled:opacity-40 cursor-pointer shrink-0"
            >
              →
            </button>
          </form>

          {/* Tiny Footer Links */}
          <div className="px-3 py-1.5 bg-slate-50 dark:bg-neutral-950/60 border-t border-slate-100 dark:border-neutral-800 flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-neutral-400">
            <div className="flex items-center gap-2">
              <Link href="/assistant" className="hover:underline font-medium">
                {isBn ? "ফুল পাতা ↗" : "Full page ↗"}
              </Link>
              <Link href="/settings" className="hover:underline font-medium">
                {isBn ? "API Key ↗" : "API Key ↗"}
              </Link>
              <button
                type="button"
                onClick={() => setWakeOnlyMode((w) => !w)}
                title={isBn ? "সরাসরি কথা vs ওয়েক-ওয়ার্ড মোড" : "Direct talk vs wake-word mode"}
                className="hover:underline font-medium cursor-pointer"
              >
                {wakeOnlyMode ? (isBn ? "ওয়েক-মোড" : "Wake") : isBn ? "সরাসরি কথা" : "Direct"}
              </button>
            </div>
            {messages.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setMessages([]);
                  clearArmedWindow();
                  setStatusNote(isBn ? "কথার মেমোরি পরিষ্কার হয়েছে।" : "Memory cleared.");
                }}
                title={isBn ? "কথার মেমোরি মুছুন" : "Clear conversation memory"}
                className="hover:text-rose-600 dark:hover:text-rose-400 font-medium cursor-pointer"
              >
                {isBn ? `মেমোরি (${messages.length}) ✕` : `Clear (${messages.length})`}
              </button>
            )}
          </div>
        </div>
      )}

      {/* Corner Floating Bubble */}
      <div className="flex items-center gap-1.5">
        {!panelOpen && (
          <button
            type="button"
            onClick={() => setHidden(true)}
            title={isBn ? "স্ক্রিন থেকে লুকান (Alt+A)" : "Hide (Alt+A)"}
            aria-label={isBn ? "স্ক্রিন থেকে লুকান" : "Hide assistant"}
            className="w-7 h-7 rounded-full bg-white/90 dark:bg-neutral-800/90 border border-slate-200 dark:border-neutral-700 text-slate-500 hover:text-slate-900 dark:hover:text-white shadow-sm text-[11px] font-bold flex items-center justify-center cursor-pointer transition"
          >
            ×
          </button>
        )}
        <button
          type="button"
          onClick={() => setPanelOpen((o) => !o)}
          aria-label={isBn ? "ব্যাকগ্রাউন্ড AI সহকারী" : "Corner AI Assistant"}
          className={`relative h-12 rounded-full px-3.5 shadow-xl flex items-center gap-2 text-xs font-bold transition cursor-pointer ${
            speaking
              ? "bg-cyan-600 text-white"
              : handsFree || listening
                ? "bg-emerald-600 text-white ring-4 ring-emerald-500/25"
                : "bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-95"
          }`}
        >
          <span className="text-base leading-none">{speaking ? "🔊" : handsFree ? "🎙️" : "🤖"}</span>
          <span className="hidden sm:inline">
            {speaking
              ? isBn
                ? "বলছি..."
                : "Speaking..."
              : handsFree
                ? isBn
                  ? "শুনছি..."
                  : "Listening..."
                : isBn
                  ? "AI ভাই"
                  : "AI"}
          </span>
          {!voiceReply && (
            <span className="text-[10px] px-1.5 py-0.5 rounded-full bg-amber-400 text-slate-950 font-extrabold">
              🔇
            </span>
          )}
        </button>
      </div>
    </div>,
    document.body
  );
}
