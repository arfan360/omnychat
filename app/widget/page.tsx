"use client";

import { useState, useRef, useEffect, useCallback, use } from "react";

interface Message {
  id: string;
  sender: "customer" | "ai" | "human";
  text: string;
  imageUrl?: string;
  timestamp: string;
}

interface SpeechRecognitionResultItem {
  transcript: string;
}

interface SpeechRecognitionResultList {
  [index: number]: {
    [index: number]: SpeechRecognitionResultItem;
  };
}

interface SpeechRecognitionEventLike {
  results: SpeechRecognitionResultList;
}

interface SpeechRecognitionLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onend: (() => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onresult: ((e: SpeechRecognitionEventLike) => void) | null;
  start: () => void;
  stop: () => void;
  abort?: () => void;
}

interface WindowWithSpeech {
  SpeechRecognition?: new () => SpeechRecognitionLike;
  webkitSpeechRecognition?: new () => SpeechRecognitionLike;
}

/**
 * Melodious Telecom Hold Chime Synthesizer (বাজনা)
 * Plays a pleasant, calming waiting chime tune using browser Web Audio API.
 * Never fails with 404 or network errors.
 */
class HoldTunePlayer {
  private ctx: AudioContext | null = null;
  private isPlaying = false;
  private timer: NodeJS.Timeout | null = null;

  start() {
    if (this.isPlaying) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.isPlaying = true;
      this.playCycle();
    } catch (e) {
      console.warn("Could not start hold tune audio context:", e);
    }
  }

  private playCycle() {
    if (!this.isPlaying || !this.ctx) return;
    if (this.ctx.state === "suspended") {
      this.ctx.resume();
    }

    // Peaceful, pleasant telecom hold melody chords (E4, G4, A4, B4, C5)
    const melody = [
      { note: 329.63, dur: 0.5, pause: 0.15 }, // E4
      { note: 392.00, dur: 0.5, pause: 0.15 }, // G4
      { note: 440.00, dur: 0.7, pause: 0.30 }, // A4
      { note: 493.88, dur: 0.5, pause: 0.15 }, // B4
      { note: 440.00, dur: 0.5, pause: 0.15 }, // A4
      { note: 392.00, dur: 0.8, pause: 0.40 }, // G4
      { note: 349.23, dur: 0.5, pause: 0.15 }, // F4
      { note: 392.00, dur: 0.5, pause: 0.15 }, // G4
      { note: 523.25, dur: 1.1, pause: 0.70 }, // C5
    ];

    let offset = 0;
    const now = this.ctx.currentTime;
    melody.forEach((item) => {
      if (!this.ctx) return;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();

      osc.type = "sine";
      osc.frequency.setValueAtTime(item.note, now + offset);

      gain.gain.setValueAtTime(0.0001, now + offset);
      gain.gain.exponentialRampToValueAtTime(0.12, now + offset + 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + offset + item.dur);

      osc.connect(gain);
      gain.connect(this.ctx.destination);

      osc.start(now + offset);
      osc.stop(now + offset + item.dur);

      offset += item.dur + item.pause;
    });

    this.timer = setTimeout(() => {
      if (this.isPlaying) {
        this.playCycle();
      }
    }, offset * 1000);
  }

  stop() {
    this.isPlaying = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.ctx) {
      try {
        this.ctx.close();
      } catch {}
      this.ctx = null;
    }
  }
}

/**
 * Outgoing Dial/Ringing Tone Synthesizer for Widget Call Connecting ("তু... তু...").
 * Standard realistic dual-tone phone ring (440Hz + 480Hz, 1.2s pulse, 2s pause).
 */
class OutgoingRingtonePlayer {
  private ctx: AudioContext | null = null;
  private isPlaying = false;
  private timer: NodeJS.Timeout | null = null;

  start() {
    if (this.isPlaying) return;
    try {
      const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      this.ctx = new AudioCtx();
      this.isPlaying = true;
      this.ringCycle();
    } catch (e) {
      console.warn("Could not start outgoing ringtone:", e);
    }
  }

  private ringCycle() {
    if (!this.isPlaying || !this.ctx) return;
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }

    const now = this.ctx.currentTime;
    const osc1 = this.ctx.createOscillator();
    const osc2 = this.ctx.createOscillator();
    const gain = this.ctx.createGain();

    osc1.type = "sine";
    osc1.frequency.setValueAtTime(440, now);
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(480, now);

    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(0.15, now + 0.05);
    gain.gain.setValueAtTime(0.15, now + 1.15);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + 1.2);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(this.ctx.destination);

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + 1.2);
    osc2.stop(now + 1.2);

    this.timer = setTimeout(() => {
      if (this.isPlaying) {
        this.ringCycle();
      }
    }, 3200);
  }

  stop() {
    this.isPlaying = false;
    if (this.timer) {
      clearTimeout(this.timer);
      this.timer = null;
    }
    if (this.ctx) {
      try {
        this.ctx.close();
      } catch {}
      this.ctx = null;
    }
  }
}

export default function WidgetPage({
  searchParams,
}: {
  searchParams: Promise<{ workspaceId?: string }>;
}) {
  const resolvedParams = use(searchParams);
  const workspaceId = resolvedParams.workspaceId;

  // ─── Chat State ──────────────────────────────────────────────────────────
  const [messages, setMessages] = useState<Message[]>([
    {
      id: "init",
      sender: "ai",
      text: "আসসালামু আলাইকুম! আমাদের শপে স্বাগতম। আপনি কোন পণ্য বা সেবা সম্পর্কে জানতে চাচ্ছেন?",
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    },
  ]);
  const [inputText, setInputText] = useState("");
  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const [isListeningMic, setIsListeningMic] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  // ─── Live Web Call State (WhatsApp Style In-Browser Call) ─────────────────
  const [isCallActive, setIsCallActive] = useState(false);
  const [callStatus, setCallStatus] = useState<"connecting" | "active" | "transferring" | "agent_connected" | "ended">("connecting");
  const [callId, setCallId] = useState<string | null>(null);
  const [, setAgentName] = useState<string>("AI Assistant");
  const [businessName, setBusinessName] = useState<string>("Omnichat Store");
  const [callDuration, setCallDuration] = useState(0);
  const [isMuted, setIsMuted] = useState(false);
  const [isAiSpeaking, setIsAiSpeaking] = useState(false);
  const [isCustomerSpeaking, setIsCustomerSpeaking] = useState(false);
  const [callTranscript, setCallTranscript] = useState<{ speaker: string; text: string }[]>([]);
  const [transferMessage, setTransferMessage] = useState<string | null>(null);

  // Active Refs to prevent stale closure bugs in continuous voice turn-taking loop
  const isCallActiveRef = useRef<boolean>(false);
  const callIdRef = useRef<string | null>(null);
  const callStatusRef = useRef<string>("connecting");
  const isAiSpeakingRef = useRef<boolean>(false);
  const isCustomerSpeakingRef = useRef<boolean>(false);
  const transferReminderTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const callDurationRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const callStatusPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const speechRecognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const currentAudioRef = useRef<HTMLAudioElement | null>(null);
  const holdTuneRef = useRef<HoldTunePlayer | null>(null);
  const outgoingRingtoneRef = useRef<OutgoingRingtonePlayer | null>(null);
  const transferLoopTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const handleTransferToHumanRef = useRef<(() => void) | null>(null);
  const agentStreamPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const playedHumanMsgIdsRef = useRef<Set<string>>(new Set());
  const listenNextTurnRef = useRef<() => void>(() => {});
  const runTransferHoldCycleRef = useRef<() => void>(() => {});
  const handleEndCallRef = useRef<() => void>(() => {});
  const lastAiSpokenTextRef = useRef<string>("");
  // Mutex: prevent multiple simultaneous listenNextTurn() invocations that cause rapid looping
  const isListeningRef = useRef<boolean>(false);
  // Re-entrancy guard so a double-tap on the call button cannot create two call sessions
  const isStartingCallRef = useRef<boolean>(false);
  // Turn in-flight guard: prevents onend from restarting recognizer while AI response is being fetched
  const isTurnInFlightRef = useRef<boolean>(false);
  // Persistent reference for SpeechSynthesisUtterance to prevent Chromium V8 garbage collection mid-speech
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  // Fresh call duration (state can be stale inside event-handler closures)
  const callDurationValueRef = useRef<number>(0);

  // WebRTC Customer P2P Call Refs
  const webrtcPcRef = useRef<RTCPeerConnection | null>(null);
  const remoteAgentAudioRef = useRef<HTMLAudioElement | null>(null);
  const customerMediaStreamRef = useRef<MediaStream | null>(null);
  const webrtcSignalPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastCustomerSignalTimeRef = useRef<number>(0);
  const isWebRtcConnectedRef = useRef<boolean>(false);
  const [isWebRtcConnected, setIsWebRtcConnected] = useState<boolean>(false);
  // Audio chunk queue — prevents agent relay audio chunks from overlapping
  const audioQueueRef = useRef<string[]>([]);
  const isPlayingAudioRef = useRef<boolean>(false);
  // Customer mic audio chunking ref (for relay to agent when WebRTC not connected)
  const customerAudioChunkIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  // Human agent voice playback — completely separate from AI isAiSpeaking state
  const humanVoiceAudioRef = useRef<HTMLAudioElement | null>(null);
  const isHumanVoicePlayingRef = useRef<boolean>(false);

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  };

  useEffect(() => {
    scrollToBottom();
  }, [messages, callTranscript]);

  // Sync state to refs
  useEffect(() => {
    isCallActiveRef.current = isCallActive;
  }, [isCallActive]);

  useEffect(() => {
    callIdRef.current = callId;
  }, [callId]);

  useEffect(() => {
    callStatusRef.current = callStatus;
  }, [callStatus]);

  // Poll GET /api/widget/chat every 4s for live human moderator replies
  useEffect(() => {
    if (!workspaceId || !conversationId) return;
    let cancelled = false;
    let lastSeenIso = new Date(Date.now() - 5000).toISOString();
    const seenIds = new Set<string>();

    const poll = async () => {
      try {
        const res = await fetch(
          `/api/widget/chat?workspaceId=${encodeURIComponent(workspaceId)}&conversationId=${encodeURIComponent(conversationId)}&after=${encodeURIComponent(lastSeenIso)}`
        );
        if (!res.ok || cancelled) return;
        const data = await res.json();
        const incoming = Array.isArray(data.messages) ? data.messages : [];
        const humanReplies: Message[] = [];
        for (const m of incoming) {
          if (m.createdAt && m.createdAt > lastSeenIso) lastSeenIso = m.createdAt;
          if (m.senderType !== "human" && m.senderType !== "system") continue;
          if (seenIds.has(m.id)) continue;
          seenIds.add(m.id);
          humanReplies.push({
            id: `srv-${m.id}`,
            sender: "human",
            text: m.content,
            timestamp: new Date(m.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
          });
        }
        if (humanReplies.length > 0 && !cancelled) {
          setMessages((prev) => [...prev, ...humanReplies]);
        }
      } catch {
        // Silent retry on next interval
      }
    };

    const id = window.setInterval(poll, 4000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, [workspaceId, conversationId]);

  // ─── Text Chat Message Sending ───────────────────────────────────────────
  const handleSend = async (textToSend?: string, imageToSend?: string | null) => {
    const text = textToSend !== undefined ? textToSend : inputText;
    const img = imageToSend !== undefined ? imageToSend : selectedImage;
    if ((!text.trim() && !img) || !workspaceId) return;

    const attachments = img ? [{ type: "image" as const, url: img }] : [];

    const userMsg: Message = {
      id: String(Date.now()),
      sender: "customer",
      text: text.trim() || (img ? "পণ্যের ছবি পাঠানো হয়েছে" : ""),
      imageUrl: img || undefined,
      timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    };

    setMessages((prev) => [...prev, userMsg]);
    setInputText("");
    setSelectedImage(null);
    setSending(true);

    try {
      const res = await fetch("/api/widget/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          workspaceId,
          message: userMsg.text,
          attachments,
          conversationId: conversationId || undefined,
        }),
      });

      const data = await res.json();
      if (res.ok && data.conversationId) {
        setConversationId(data.conversationId);
      }
      if (res.ok && data.isHuman && !data.reply) {
        // Human moderator mode is active — do NOT show an AI error bubble
        return;
      }
      if (res.ok && data.reply) {
        const aiMsg: Message = {
          id: String(Date.now() + 1),
          sender: data.isHuman ? "human" : "ai",
          text: data.reply,
          imageUrl: data.imageUrl || undefined,
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        setMessages((prev) => [...prev, aiMsg]);
      } else {
        const errorMsg: Message = {
          id: String(Date.now() + 1),
          sender: "ai",
          text: data.error || "দুঃখিত, উত্তর দিতে সাময়িক সমস্যা হচ্ছে। অনুগ্রহ করে একটু পর চেষ্টা করুন।",
          timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
        };
        setMessages((prev) => [...prev, errorMsg]);
      }
    } catch {
      const netErrorMsg: Message = {
        id: String(Date.now() + 1),
        sender: "ai",
        text: "ইন্টারনেট সংযোগে সমস্যা হয়েছে। আবার চেষ্টা করুন।",
        timestamp: new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
      };
      setMessages((prev) => [...prev, netErrorMsg]);
    } finally {
      setSending(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        if (event.target?.result) {
          setSelectedImage(event.target.result as string);
        }
      };
      reader.readAsDataURL(file);
    }
  };

  // ─── Voice Speech Synthesis Playback ─────────────────────────────────────
  /**
   * Immediately silence any AI audio (server TTS <audio> or browser speechSynthesis).
   * Used when a human representative takes over and whenever the call ends, so the
   * AI can never keep talking over a live human session.
   */
  const stopAiAudio = useCallback(() => {
    if (currentAudioRef.current) {
      try {
        currentAudioRef.current.pause();
        currentAudioRef.current.currentTime = 0;
        currentAudioRef.current.src = "";
      } catch {}
      currentAudioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      try {
        window.speechSynthesis.cancel();
      } catch {}
    }
    setIsAiSpeaking(false);
    isAiSpeakingRef.current = false;
    lastAiSpokenTextRef.current = "";
  }, []);

  const playSpeechAudio = useCallback(async (text: string, onEnd?: () => void) => {
    const cleanText = text.replace(/[*#`_]/g, "").trim();
    if (!cleanText) {
      onEnd?.();
      return;
    }

    // AI must never speak once a human representative is on the line, nor after
    // the call ended. (Transferring is allowed — the hold notice is AI speech.)
    if (callStatusRef.current === "agent_connected" || callStatusRef.current === "ended") {
      onEnd?.();
      return;
    }

    // Silences the previous turn first so two AI utterances can never overlap
    // (e.g. greeting still playing when the customer taps "talk to a person").
    if (currentAudioRef.current) {
      try {
        currentAudioRef.current.pause();
        currentAudioRef.current.src = "";
      } catch {}
      currentAudioRef.current = null;
    }

    lastAiSpokenTextRef.current = cleanText;

    // 1. Immediately abort speech recognition to prevent phone microphone from hearing the speaker
    try {
      speechRecognitionRef.current?.abort?.();
      speechRecognitionRef.current = null;
      // The aborted recognizer's own onend would normally release this mutex,
      // but we just dropped the reference to it — release it here or the mic
      // can never be re-armed after this turn.
      isListeningRef.current = false;
    } catch {}

    setIsAiSpeaking(true);
    isAiSpeakingRef.current = true;
    setIsCustomerSpeaking(false);
    isCustomerSpeakingRef.current = false;

    // ── Completion watchdog ────────────────────────────────────────────────
    // Every completion signal below (audio.onended, audio.onerror,
    // utterance.onend, utterance.onerror) is delivered purely by the browser.
    // If one is never delivered — a dropped blob, a stalled TTS response, a
    // speechSynthesis engine that never calls back — isAiSpeakingRef stays
    // true forever and listenNextTurn() refuses to listen again, so the
    // customer hears permanent silence for the rest of the call.
    // This watchdog is the single guaranteed path back to a live microphone.
    let finished = false;
    const estimatedPlaybackMs = Math.min(45000, 4000 + cleanText.length * 75);
    const finish = (delay: number) => {
      if (finished) return;
      finished = true;
      setTimeout(() => {
        setIsAiSpeaking(false);
        isAiSpeakingRef.current = false;
        setTimeout(() => {
          lastAiSpokenTextRef.current = "";
        }, 3000);
        onEnd?.();
      }, delay);
    };
    setTimeout(() => {
      if (finished) return;
      console.warn("playSpeechAudio watchdog fired — forcing mic re-arm");
      try {
        currentAudioRef.current?.pause();
        currentAudioRef.current = null;
        window.speechSynthesis?.cancel?.();
      } catch {}
      finish(0);
    }, 10000 + estimatedPlaybackMs);

    try {
      const res = await fetch("/api/voice/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text: cleanText, workspaceId }),
        // The server enforces its own 10s deadline; this is the belt-and-braces
        // copy for the case where the socket itself never returns.
        signal: AbortSignal.timeout(15000),
      });

      const contentType = res.headers.get("content-type");
      if (res.ok && contentType && (contentType.includes("audio") || contentType.includes("mpeg"))) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        currentAudioRef.current = audio;

        audio.onended = () => {
          try { URL.revokeObjectURL(url); } catch {}
          // Ultra-fast acoustic grace period (150ms) for instant mic activation
          finish(150);
        };
        audio.onerror = () => {
          try { URL.revokeObjectURL(url); } catch {}
          finish(100);
        };

        await audio.play();
        return;
      }
    } catch (e) {
      console.warn("Server TTS fallback to browser TTS:", e);
    }

    // Fallback to browser Web Speech API
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      activeUtteranceRef.current = utterance;
      utterance.lang = "bn-BD";
      utterance.onend = () => {
        activeUtteranceRef.current = null;
        finish(150);
      };
      utterance.onerror = () => {
        activeUtteranceRef.current = null;
        finish(100);
      };
      window.speechSynthesis.speak(utterance);
    } else {
      finish(150);
    }
  }, [workspaceId]);

  // ─── Continuous Multi-Turn Speech Recognition Loop ───────────────────────
  // Instantiates a fresh SpeechRecognition on EVERY turn so Android Chrome never fails with InvalidStateError
  const listenNextTurn = useCallback(() => {
    if (!isCallActiveRef.current) return;
    // Human representative or transfer mode uses direct live WebRTC/audio streams, NEVER SpeechRecognition
    if (callStatusRef.current !== "active") return;
    // ANTI-ECHO GUARD: Never listen while AI is actively speaking
    if (isAiSpeakingRef.current) return;
    if (currentAudioRef.current && !currentAudioRef.current.paused) return;
    // MUTEX: If already listening, don't start another instance (prevents rapid looping)
    if (isListeningRef.current) return;
    if (typeof window === "undefined") return;

    const win = window as unknown as WindowWithSpeech;
    const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      console.warn("SpeechRecognition not supported in this browser.");
      return;
    }

    // Mark as listening BEFORE creating recognizer to prevent re-entry
    isListeningRef.current = true;

    // Clean up any stale previous recognizer instance. Detach the reference
    // first: otherwise its onend can fire after the new instance is installed
    // and release the mutex we just took, or fire before installation and
    // release it anyway — either way two recognizers end up running at once.
    const staleRecognizer = speechRecognitionRef.current;
    speechRecognitionRef.current = null;
    try {
      staleRecognizer?.stop();
    } catch {}

    try {
      const recognizer = new SpeechRecognition();
      recognizer.lang = "bn-BD";
      recognizer.continuous = false;
      recognizer.interimResults = false;

      // A fresh recognizer is created every turn, so a *previous* instance can
      // still be draining its async callbacks. Those callbacks must never
      // release the mutex or re-arm the loop owned by the current instance —
      // doing so starts a second recognizer (or kills the active one), which
      // is what produced duplicate/lost turns.
      const isCurrentInstance = () => speechRecognitionRef.current === recognizer;

      recognizer.onstart = () => {
        if (!isCurrentInstance()) {
          try { recognizer.abort?.(); } catch {}
          return;
        }
        if (!isCallActiveRef.current || callStatusRef.current !== "active") {
          isListeningRef.current = false;
          try { recognizer.abort?.(); } catch {}
          return;
        }
        if (isAiSpeakingRef.current || (currentAudioRef.current && !currentAudioRef.current.paused)) {
          isListeningRef.current = false;
          try {
            recognizer.abort?.();
          } catch {}
          return;
        }
        setIsCustomerSpeaking(true);
        isCustomerSpeakingRef.current = true;
      };

      recognizer.onend = () => {
        if (!isCurrentInstance()) return;
        isListeningRef.current = false;  // Release mutex so next turn can start
        setIsCustomerSpeaking(false);
        isCustomerSpeakingRef.current = false;
        if (
          isCallActiveRef.current &&
          callStatusRef.current === "active" &&
          !isAiSpeakingRef.current &&
          !isTurnInFlightRef.current
        ) {
          setTimeout(() => {
            listenNextTurnRef.current();
          }, 200);  // Slightly longer to prevent rapid flicker
        }
      };

      recognizer.onerror = (evt: { error: string }) => {
        if (!isCurrentInstance()) return;
        isListeningRef.current = false;  // Release mutex
        setIsCustomerSpeaking(false);
        isCustomerSpeakingRef.current = false;
        // For "aborted" errors, don't restart — it was aborted intentionally
        if (evt?.error === "aborted") return;

        // Permission / hardware problems never fix themselves — retrying every
        // 500ms would spin forever while the customer hears nothing.
        const fatalErrors = ["not-allowed", "service-not-allowed", "security-error", "language-not-supported"];
        if (fatalErrors.includes(evt?.error)) {
          setTransferMessage(
            evt.error === "language-not-supported"
              ? "এই ব্রাউজারে বাংলা ভয়েস সাপোর্ট নেই। কথা বলার পরিবর্টে লিখে পাঠান।"
              : "মাইক্রোফোনের অনুমতি পাওয়া যায়নি। ব্রাউজার সেটিংস থেকে মাইক অনুমতি দিন।"
          );
          return;
        }

        // For no-speech / network errors, retry with longer delay to avoid rapid loop
        if (
          isCallActiveRef.current &&
          callStatusRef.current === "active" &&
          !isAiSpeakingRef.current
        ) {
          setTimeout(() => {
            listenNextTurnRef.current();
          }, 500);  // Longer delay to break potential tight loops
        }
      };

      recognizer.onresult = async (e: SpeechRecognitionEventLike) => {
        if (!isCurrentInstance()) return;
        // If call has transitioned away from AI mode, discard immediately
        if (!isCallActiveRef.current || callStatusRef.current !== "active") {
          isListeningRef.current = false;
          return;
        }

        // ANTI-ECHO GUARD LAYER 1: If AI is speaking or audio is still playing, DISCARD immediately!
        // onend re-arms the loop once the AI finishes (or playSpeechAudio's
        // watchdog does), so no re-arm is needed here.
        if (isAiSpeakingRef.current || (currentAudioRef.current && !currentAudioRef.current.paused)) {
          isListeningRef.current = false;
          return;
        }

        const transcript = e.results[0]?.[0]?.transcript?.trim();
        if (!transcript) {
          isListeningRef.current = false;
          if (
            isCallActiveRef.current &&
            callStatusRef.current === "active" &&
            !isAiSpeakingRef.current
          ) {
            setTimeout(() => listenNextTurnRef.current(), 500);
          }
          return;
        }

        // ANTI-ECHO GUARD LAYER 2: Only block if very close match and text is still recent
        if (lastAiSpokenTextRef.current) {
          const normInput = transcript.replace(/[\s\p{P}]/gu, "").toLowerCase();
          const normAi = lastAiSpokenTextRef.current.replace(/[\s\p{P}]/gu, "").toLowerCase();
          // Only discard if input is very short AND nearly identical to what AI said
          if (normInput.length > 2 && normInput.length < 15 && normAi.includes(normInput)) {
            isListeningRef.current = false;
            setTimeout(() => {
              if (isCallActiveRef.current && callStatusRef.current === "active" && !isAiSpeakingRef.current) {
                listenNextTurnRef.current();
              }
            }, 400);
            return;
          }
        }

        setIsCustomerSpeaking(false);
        isCustomerSpeakingRef.current = false;
        isListeningRef.current = false;  // Release mutex — we have a result, backend call will manage next turn
        setCallTranscript((prev) => [...prev, { speaker: "customer", text: transcript }]);
        isTurnInFlightRef.current = true;

        const activeCallId = callIdRef.current;
        if (!activeCallId) {
          isTurnInFlightRef.current = false;
          // The very first utterance can land before the create-call request
          // finishes (callIdRef is only assigned then). Returning here used to
          // leave isListeningRef=false with nobody re-arming it, so the AI
          // never answered the opening line. Re-arm and let the next utterance
          // go through once the call id exists.
          setTimeout(() => {
            if (isCallActiveRef.current && callStatusRef.current === "active") {
              listenNextTurnRef.current();
            }
          }, 700);
          return;
        }

        // Send turn to backend
        try {
          const res = await fetch("/api/widget/call/turn", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              callId: activeCallId,
              workspaceId,
              transcript,
            }),
          });

          const data = await res.json();
          if (data.reply) {
            setCallTranscript((prev) => [...prev, { speaker: "ai", text: data.reply }]);

            // If backend flagged human transfer requested by caller, speak reply and transfer automatically
            if (data.isHumanTransfer) {
              playSpeechAudio(data.reply, () => {
                isTurnInFlightRef.current = false;
                handleTransferToHumanRef.current?.();
              });
              return;
            }

            // Play AI response and IMMEDIATELY trigger next turn listening when finished
            playSpeechAudio(data.reply, () => {
              isTurnInFlightRef.current = false;
              setTimeout(() => {
                if (isCallActiveRef.current && callStatusRef.current === "active") {
                  listenNextTurnRef.current();
                }
              }, 400);
            });
          } else {
            isTurnInFlightRef.current = false;
            // Re-arm listening if no reply
            setTimeout(() => {
              if (isCallActiveRef.current && callStatusRef.current === "active") {
                listenNextTurnRef.current();
              }
            }, 500);
          }
        } catch (err) {
          isTurnInFlightRef.current = false;
          console.error("Turn processing error:", err);
          setTimeout(() => {
            if (isCallActiveRef.current && callStatusRef.current === "active") {
              listenNextTurnRef.current();
            }
          }, 1000);
        }
      };

      speechRecognitionRef.current = recognizer;
      recognizer.start();
    } catch (e) {
      console.warn("Failed to start recognizer:", e);
      isListeningRef.current = false;  // Release mutex on failure
      setTimeout(() => {
        if (isCallActiveRef.current && callStatusRef.current === "active") {
          listenNextTurnRef.current();
        }
      }, 1000);
    }
  }, [workspaceId, playSpeechAudio]);

  // ─── Start Call (WhatsApp Style Call Button) ─────────────────────────────
  const handleStartCall = async () => {
    if (!workspaceId) return;
    // Re-entrancy guard: a double-tap (or a tap while a call is already live)
    // must never create a second ai_calls row and a second polling loop.
    if (isCallActiveRef.current || isStartingCallRef.current) return;
    isStartingCallRef.current = true;

    setIsCallActive(true);
    isCallActiveRef.current = true;
    setCallStatus("connecting");
    callStatusRef.current = "connecting";
    setCallDuration(0);
    callDurationValueRef.current = 0;
    setCallTranscript([]);
    setTransferMessage(null);

    // Play realistic outgoing ringing tone ("তু... তু...")
    try {
      outgoingRingtoneRef.current?.stop();
      const ringtone = new OutgoingRingtonePlayer();
      outgoingRingtoneRef.current = ringtone;
      ringtone.start();
    } catch {}

    try {
      const res = await fetch("/api/widget/call", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ workspaceId }),
      });

      const data = await res.json();
      if (res.ok && data.callId) {
        outgoingRingtoneRef.current?.stop();
        outgoingRingtoneRef.current = null;

        setCallId(data.callId);
        callIdRef.current = data.callId;
        setAgentName(data.agentName || "AI Assistant");
        setBusinessName(data.businessName || "রহমানিয়া ইনস্টিটিউট");
        setCallStatus("active");
        callStatusRef.current = "active";

        // Start Call Timer
        if (callDurationRef.current) clearInterval(callDurationRef.current);
        callDurationRef.current = setInterval(() => {
          callDurationValueRef.current += 1;
          setCallDuration(callDurationValueRef.current);
        }, 1000);

        // Speak initial greeting and start multi-turn listening loop
        const greeting = data.greeting || "আসসালামু আলাইকুম! রহমানিয়া ইনস্টিটিউটে আপনাকে স্বাগতম। কীভাবে সহযোগিতা করতে পারি?";
        setCallTranscript([{ speaker: "ai", text: greeting }]);
        playSpeechAudio(greeting, () => {
          listenNextTurn();
        });
      } else {
        outgoingRingtoneRef.current?.stop();
        outgoingRingtoneRef.current = null;
        alert(data.error || "কল শুরু করা যায়নি। আবার চেষ্টা করুন।");
        setIsCallActive(false);
        isCallActiveRef.current = false;
        setCallStatus("ended");
        callStatusRef.current = "ended";
      }
    } catch {
      outgoingRingtoneRef.current?.stop();
      outgoingRingtoneRef.current = null;
      alert("কল কানেক্ট করতে সমস্যা হয়েছে।");
      setIsCallActive(false);
      isCallActiveRef.current = false;
      setCallStatus("ended");
      callStatusRef.current = "ended";
    } finally {
      isStartingCallRef.current = false;
    }
  };

  // ─── Hold Tune & 10-Second Periodic Reminder Loop ────────────────────────
  const stopTransferHoldAndMusic = useCallback(() => {
    if (transferLoopTimeoutRef.current) {
      clearTimeout(transferLoopTimeoutRef.current);
      transferLoopTimeoutRef.current = null;
    }
    if (transferReminderTimerRef.current) {
      clearInterval(transferReminderTimerRef.current);
      transferReminderTimerRef.current = null;
    }
    if (holdTuneRef.current) {
      holdTuneRef.current.stop();
      holdTuneRef.current = null;
    }
  }, []);

  /**
   * Hands the call back to the AI: stops hold music, tears down every human-mode
   * stream/poller, silences any leftover AI audio and re-arms the speech loop.
   * Used when the representative declines, when nobody picks up in time, and
   * when the transfer request itself fails.
   */
  const resumeAiAfterTransfer = useCallback(
    (notice?: string) => {
      stopTransferHoldAndMusic();
      if (callStatusPollRef.current) {
        clearInterval(callStatusPollRef.current);
        callStatusPollRef.current = null;
      }
      if (agentStreamPollRef.current) {
        clearInterval(agentStreamPollRef.current);
        agentStreamPollRef.current = null;
      }
      if (customerAudioChunkIntervalRef.current) {
        clearInterval(customerAudioChunkIntervalRef.current);
        customerAudioChunkIntervalRef.current = null;
      }
      playedHumanMsgIdsRef.current.clear();
      stopAiAudio();

      setCallStatus("active");
      callStatusRef.current = "active";
      if (notice) setTransferMessage(notice);

      setTimeout(() => {
        if (isCallActiveRef.current && callStatusRef.current === "active") {
          listenNextTurnRef.current();
        }
      }, 300);
    },
    [stopAiAudio, stopTransferHoldAndMusic]
  );

  const runTransferHoldCycle = useCallback(() => {
    if (callStatusRef.current !== "transferring" || !isCallActiveRef.current) {
      stopTransferHoldAndMusic();
      return;
    }

    // 1. Play pleasant hold music / chime melody (বাজনা বাজবে)
    if (!holdTuneRef.current) {
      holdTuneRef.current = new HoldTunePlayer();
    }
    holdTuneRef.current.start();

    // 2. Play the tune for exactly 10 SECONDS
    transferLoopTimeoutRef.current = setTimeout(() => {
      if (callStatusRef.current !== "transferring" || !isCallActiveRef.current) {
        stopTransferHoldAndMusic();
        return;
      }

      // 3. Stop hold tune before speaking voice announcement
      if (holdTuneRef.current) {
        holdTuneRef.current.stop();
        holdTuneRef.current = null;
      }

      // 4. Speak transfer reminder once
      const transferNotice = "আপনার কলটি আমাদের একজন প্রতিনিধির কাছে ট্রান্সফার করা হচ্ছে, অনুগ্রহ করে একটু লাইনে থাকুন...";
      playSpeechAudio(transferNotice, () => {
        // 5. When speech finishes, repeat cycle (10s tune -> announce -> 10s tune)
        if (callStatusRef.current === "transferring" && isCallActiveRef.current) {
          runTransferHoldCycleRef.current();
        }
      });
    }, 10000); // 10 seconds of hold tune
  }, [playSpeechAudio, stopTransferHoldAndMusic]);

  // ─── Direct WebRTC Peer-to-Peer Voice Call (Customer Side - Like WhatsApp / IMO) ───
  const initWebRTCAsCustomer = useCallback(async (callId: string) => {
    try {
      if (webrtcPcRef.current) {
        try {
          webrtcPcRef.current.close();
        } catch {}
        webrtcPcRef.current = null;
      }
      if (webrtcSignalPollRef.current) {
        clearInterval(webrtcSignalPollRef.current);
        webrtcSignalPollRef.current = null;
      }

      lastCustomerSignalTimeRef.current = Date.now() - 5000;

      // Access customer microphone
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      customerMediaStreamRef.current = stream;

      // Fetch dynamic ICE/TURN servers (Metered / Custom TURN / Public STUN fallback)
      let iceServers: RTCIceServer[] = [
        { urls: "stun:stun.l.google.com:19302" },
        { urls: "stun:stun1.l.google.com:19302" },
      ];
      try {
        const iceRes = await fetch("/api/voice/webrtc/ice-config", { cache: "no-store" });
        if (iceRes.ok) {
          const iceData = await iceRes.json();
          if (Array.isArray(iceData.iceServers) && iceData.iceServers.length > 0) {
            iceServers = iceData.iceServers;
          }
        }
      } catch {
        // Use STUN fallback
      }

      const pc = new RTCPeerConnection({
        iceServers,
        iceTransportPolicy: "all",
      });
      webrtcPcRef.current = pc;

      // Add local customer audio tracks
      stream.getAudioTracks().forEach((track) => {
        pc.addTrack(track, stream);
      });

      // Handle receiving representative's live audio track
      pc.ontrack = (event) => {
        console.log("WebRTC (Customer): Agent live voice track received!");
        let audio = remoteAgentAudioRef.current;
        if (!audio) {
          audio = new Audio();
          audio.autoplay = true;
          remoteAgentAudioRef.current = audio;
        }
        audio.srcObject = event.streams[0];
        audio.play().catch((err) => console.warn("Customer play remote audio error:", err));
        isWebRtcConnectedRef.current = true;
        setIsWebRtcConnected(true);
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          fetch("/api/voice/webrtc/signal", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              callId,
              role: "customer",
              type: "candidate",
              data: event.candidate,
            }),
          }).catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        console.log("WebRTC (Customer) state:", pc.connectionState);
        if (pc.connectionState === "connected") {
          isWebRtcConnectedRef.current = true;
          setIsWebRtcConnected(true);
        } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
          isWebRtcConnectedRef.current = false;
          setIsWebRtcConnected(false);
        }
      };

      const pendingCandidates: RTCIceCandidateInit[] = [];
      const processedSignalIds = new Set<string>();

      // Poll for Agent's Offer and ICE Candidates
      webrtcSignalPollRef.current = setInterval(async () => {
        if (!isCallActiveRef.current || callStatusRef.current !== "agent_connected" || pc.connectionState === "closed") {
          if (webrtcSignalPollRef.current) clearInterval(webrtcSignalPollRef.current);
          return;
        }

        try {
          const res = await fetch(
            `/api/voice/webrtc/signal?callId=${callId}&role=customer&since=${Date.now() - 60000}`
          );
          if (!res.ok) return;
          const data = await res.json();

          for (const sig of data.signals || []) {
            if (processedSignalIds.has(sig.id)) continue;
            processedSignalIds.add(sig.id);

            if (sig.type === "offer") {
              if (pc.signalingState === "stable") {
                await pc.setRemoteDescription(new RTCSessionDescription(sig.data));
                const answer = await pc.createAnswer();
                await pc.setLocalDescription(answer);

                await fetch("/api/voice/webrtc/signal", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    callId,
                    role: "customer",
                    type: "answer",
                    data: answer,
                  }),
                });

                // Flush buffered ICE candidates
                for (const cand of pendingCandidates) {
                  try {
                    await pc.addIceCandidate(new RTCIceCandidate(cand));
                  } catch (e) {
                    console.warn("Customer flush ICE candidate error:", e);
                  }
                }
                pendingCandidates.length = 0;
              }
            } else if (sig.type === "candidate") {
              if (!pc.remoteDescription) {
                pendingCandidates.push(sig.data);
              } else {
                try {
                  await pc.addIceCandidate(new RTCIceCandidate(sig.data));
                } catch (e) {
                  console.warn("Customer addIceCandidate error:", e);
                }
              }
            } else if (sig.type === "leave") {
              handleEndCallRef.current();
            }
          }
        } catch {}
      }, 150);
    } catch (err) {
      console.warn("WebRTC customer init error:", err);
      // Silently swallowing this leaves the agent connected but unable to hear
      // anything — surface it instead of showing a permanent "connecting".
      setTransferMessage("মাইক্রোফোন অনুমতি পাওয়া যায়নি — প্রতিনিধি আপনার কণ্ঠ শুনতে পারবেন না।");
    }
  }, []);

  // ─── Transfer to Human Agent (10s Melody Tune -> Announcement -> Repeat) ──
  const handleTransferToHuman = async () => {
    const activeCallId = callIdRef.current;
    if (!activeCallId || !workspaceId) return;

    // GUARD: If already connected to human agent or already transferring, do not re-transfer!
    if (callStatusRef.current === "agent_connected" || callStatusRef.current === "transferring") {
      return;
    }

    setCallStatus("transferring");
    callStatusRef.current = "transferring";
    const transferNotice = "আপনার কলটি আমাদের একজন প্রতিনিধির কাছে ট্রান্সফার করা হচ্ছে, অনুগ্রহ করে একটু লাইনে থাকুন...";
    setTransferMessage(transferNotice);

    // Stop current speech recognition while transferring
    try {
      speechRecognitionRef.current?.stop();
    } catch {}

    stopTransferHoldAndMusic();

    try {
      const res = await fetch("/api/widget/call/transfer", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId: activeCallId, workspaceId }),
      });

      const data = await res.json();
      if (data.success) {
        // 1. Initial voice notice
        playSpeechAudio(transferNotice, () => {
          // 2. Start the 10-second hold melody (বাজনা) loop
          runTransferHoldCycleRef.current();
        });

        // 3. Poll call status every 1.5s to detect when agent answers on dashboard
        if (callStatusPollRef.current) clearInterval(callStatusPollRef.current);

        callStatusPollRef.current = setInterval(async () => {
          try {
            const statusRes = await fetch(
              `/api/widget/call/status?callId=${activeCallId}&workspaceId=${workspaceId}`
            );
            if (statusRes.ok) {
              const statusData = await statusRes.json();
              if (statusData.isAnsweredByAgent) {
                // STOP THE TUNE AND LOOP IMMEDIATELY
                stopTransferHoldAndMusic();
                if (callStatusPollRef.current) {
                  clearInterval(callStatusPollRef.current);
                  callStatusPollRef.current = null;
                }

                setCallStatus("agent_connected");
                callStatusRef.current = "agent_connected";
                // A human is on the line now — cut the AI audio path immediately so an
                // in-flight server-TTS turn cannot leak into the human session.
                stopAiAudio();
                const agentNameStr = statusData.transferredTo || "প্রতিনিধি";
                setTransferMessage(`✅ প্রতিনিধি (${agentNameStr}) যুক্ত হয়েছেন! সরাসরি কথা বলুন`);

                // Mark any messages sent before this moment as already seen
                try {
                  const initMsgRes = await fetch(
                    `/api/widget/call/messages?callId=${activeCallId}&workspaceId=${workspaceId}`
                  );
                  if (initMsgRes.ok) {
                    const initData = await initMsgRes.json();
                    if (initData.messages) {
                      for (const m of initData.messages) {
                        playedHumanMsgIdsRef.current.add(m.id);
                      }
                    }
                  }
                } catch {}

                // CRITICAL: Stop speech recognition completely in human-to-human call (IMO/WhatsApp mode)
                // In human mode, there is ZERO speech recognition — only live direct voice streaming
                try {
                  speechRecognitionRef.current?.abort?.();
                  speechRecognitionRef.current = null;
                } catch {}
                // Also cancel any AI state flags — human mode is completely separate
                setIsAiSpeaking(false);
                isAiSpeakingRef.current = false;
                setIsCustomerSpeaking(false);
                isCustomerSpeakingRef.current = false;

                // Brief connection announcement using browser TTS (won't block mic or mess up states)
                if (typeof window !== "undefined" && "speechSynthesis" in window) {
                  try {
                    window.speechSynthesis.cancel();
                    const ann = new SpeechSynthesisUtterance(`প্রতিনিধি যুক্ত হয়েছেন। সরাসরি কথা বলুন।`);
                    ann.lang = "bn-BD";
                    ann.volume = 0.8;
                    window.speechSynthesis.speak(ann);
                  } catch {}
                }

                // Connect direct peer-to-peer audio (WhatsApp/IMO style)
                initWebRTCAsCustomer(activeCallId);

                // ─── Start Customer Mic → DB Audio Relay (Fallback if P2P blocked) ───
                if (customerAudioChunkIntervalRef.current) {
                  clearInterval(customerAudioChunkIntervalRef.current);
                  customerAudioChunkIntervalRef.current = null;
                }

                let custMimeType = "audio/webm";
                try {
                  if (typeof MediaRecorder !== "undefined") {
                    if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) custMimeType = "audio/webm;codecs=opus";
                    else if (MediaRecorder.isTypeSupported("audio/mp4")) custMimeType = "audio/mp4";
                  }
                  if (!customerMediaStreamRef.current || !customerMediaStreamRef.current.active) {
                    customerMediaStreamRef.current = await navigator.mediaDevices.getUserMedia({
                      audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
                    });
                  }
                } catch {
                  // Mic access denied — the agent would hear nothing, so say so.
                  setTransferMessage("মাইক্রোফোন অনুমতি পাওয়া যায়নি — প্রতিনিধি আপনার কণ্ঠ শুনতে পারবেন না।");
                }

                const sendCustomerChunk = () => {
                  if (isWebRtcConnectedRef.current) return; // WebRTC handles it in real-time — skip relay
                  if (!isCallActiveRef.current || callStatusRef.current !== "agent_connected") return;
                  const stream = customerMediaStreamRef.current;
                  if (!stream || !stream.active) return;

                  try {
                    const recorder = new MediaRecorder(stream, custMimeType ? { mimeType: custMimeType } : undefined);
                    const chunks: Blob[] = [];
                    recorder.ondataavailable = (e) => { if (e.data && e.data.size > 0) chunks.push(e.data); };
                    recorder.onstop = async () => {
                      if (isWebRtcConnectedRef.current) return;
                      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
                      if (blob.size < 300) return; // Skip silent chunks
                      const reader = new FileReader();
                      reader.onloadend = async () => {
                        const b64 = reader.result as string;
                        if (!b64 || !callIdRef.current || !isCallActiveRef.current) return;
                        try {
                          await fetch("/api/widget/call/audio", {
                            method: "POST",
                            headers: { "Content-Type": "application/json" },
                            body: JSON.stringify({
                              callId: callIdRef.current,
                              workspaceId,
                              audioBase64: b64,
                            }),
                          });
                        } catch {}
                      };
                      reader.readAsDataURL(blob);
                    };
                    recorder.start();
                    setTimeout(() => { if (recorder.state === "recording") { try { recorder.stop(); } catch {} } }, 500);
                  } catch {}
                };

                if (customerMediaStreamRef.current) {
                  sendCustomerChunk();
                  customerAudioChunkIntervalRef.current = setInterval(sendCustomerChunk, 650);
                }
                // ─────────────────────────────────────────────────────────────

                // Helper: play incoming representative REAL LIVE voice immediately.
                // This is COMPLETELY SEPARATE from the AI speaking state — it NEVER touches
                // isAiSpeaking or speechRecognition (human mode has no recognition).
                const playLiveAgentAudioChunk = (audioUri: string) => {
                  if (!isCallActiveRef.current || callStatusRef.current !== "agent_connected") return;
                  if (isWebRtcConnectedRef.current) return;

                  // Purge any stale backlog so representative voice never delays by 2-5 seconds
                  audioQueueRef.current = [];

                  // Immediately cut off previous human voice chunk to jump to freshest live speech
                  if (humanVoiceAudioRef.current) {
                    try {
                      humanVoiceAudioRef.current.pause();
                      humanVoiceAudioRef.current.currentTime = 0;
                    } catch {}
                    humanVoiceAudioRef.current = null;
                  }

                  const audio = new Audio(audioUri);
                  humanVoiceAudioRef.current = audio;
                  isHumanVoicePlayingRef.current = true;

                  const onDone = () => {
                    isHumanVoicePlayingRef.current = false;
                    if (humanVoiceAudioRef.current === audio) {
                      humanVoiceAudioRef.current = null;
                    }
                  };
                  audio.onended = onDone;
                  audio.onerror = onDone;
                  audio.play().catch(() => {
                    isHumanVoicePlayingRef.current = false;
                  });
                };

                // Start polling for human agent messages and voice
                // Poll at 350ms for near-instant relay feel
                if (agentStreamPollRef.current) clearInterval(agentStreamPollRef.current);
                agentStreamPollRef.current = setInterval(async () => {
                  if (!isCallActiveRef.current || callStatusRef.current !== "agent_connected") {
                    return;
                  }

                  try {
                    const msgRes = await fetch(
                      `/api/widget/call/messages?callId=${activeCallId}&workspaceId=${workspaceId}`
                    );
                    if (!msgRes.ok) return;
                    const msgData = await msgRes.json();

                    if (msgData.callStatus === "completed" || msgData.callStatus === "failed") {
                      handleEndCallRef.current();
                      return;
                    }

                    const messages = msgData.messages || [];
                    for (const m of messages) {
                      if (m.speaker === "human" && !playedHumanMsgIdsRef.current.has(m.id)) {
                        playedHumanMsgIdsRef.current.add(m.id);

                        const isDirectAudio = m.transcriptText.startsWith("AUDIO_BASE64:");

                        if (isDirectAudio) {
                          // Only relay audio when WebRTC P2P is NOT connected
                          if (!isWebRtcConnectedRef.current) {
                            const audioUri = m.transcriptText.slice("AUDIO_BASE64:".length);
                            playLiveAgentAudioChunk(audioUri);
                          }
                        } else if (m.transcriptText && !m.transcriptText.startsWith("CUSTOMER_AUDIO_BASE64:")) {
                          // Plain text from representative — show in transcript
                          setCallTranscript((prev) => [
                            ...prev,
                            { speaker: "ai", text: `👨‍💼 প্রতিনিধি: ${m.transcriptText}` },
                          ]);
                          // NOTE: No TTS playback in human mode — agent's real voice comes via audio chunks
                          // If somehow there is no audio chunk, show text but do NOT synthesize
                        }
                        // Process all new messages in this poll (not just break after first)
                      }
                    }
                  } catch {}
                }, 350);
              } else if (statusData.isEnded) {
                // Representative (or system) hung up while we were still ringing.
                stopTransferHoldAndMusic();
                if (callStatusPollRef.current) {
                  clearInterval(callStatusPollRef.current);
                  callStatusPollRef.current = null;
                }
                handleEndCallRef.current();
              } else if (statusData.status === "active") {
                // Nobody picked up — declined, or the transfer timed out server-side.
                // Hand the call back to the AI instead of looping hold music forever.
                resumeAiAfterTransfer("প্রতিনিধি এখন লাইনে নেই, এআই সহকারী আবার সাহায্য করছে।");
              }
            }
          } catch {}
        }, 1500);
      } else if (data.status === "completed" || data.status === "failed" || data.status === "missed") {
        // Server says the call already ended — do not leave the UI "transferring".
        stopTransferHoldAndMusic();
        handleEndCallRef.current();
      } else {
        // Guard rejected the transition (already accepted elsewhere / not active).
        resumeAiAfterTransfer("কলটি ট্রান্সফার করা যায়নি। AI সহকারী আবার সাহায্য করছে।");
      }
    } catch {
      resumeAiAfterTransfer("ট্রান্সফারে সাময়িক সমস্যা। AI পুনরায় সাহায্য করছে।");
    }
  };

  useEffect(() => {
    handleTransferToHumanRef.current = handleTransferToHuman;
    listenNextTurnRef.current = listenNextTurn;
    runTransferHoldCycleRef.current = runTransferHoldCycle;
    handleEndCallRef.current = handleEndCall;
  });

  // ─── End Call ────────────────────────────────────────────────────────────
  async function handleEndCall() {
    stopTransferHoldAndMusic();
    if (outgoingRingtoneRef.current) {
      outgoingRingtoneRef.current.stop();
      outgoingRingtoneRef.current = null;
    }
    if (callDurationRef.current) clearInterval(callDurationRef.current);
    if (callStatusPollRef.current) clearInterval(callStatusPollRef.current);
    if (transferReminderTimerRef.current) {
      clearInterval(transferReminderTimerRef.current);
      transferReminderTimerRef.current = null;
    }
    if (agentStreamPollRef.current) {
      clearInterval(agentStreamPollRef.current);
      agentStreamPollRef.current = null;
    }
    playedHumanMsgIdsRef.current.clear();

    // Stop customer mic audio chunking relay
    if (customerAudioChunkIntervalRef.current) {
      clearInterval(customerAudioChunkIntervalRef.current);
      customerAudioChunkIntervalRef.current = null;
    }
    // Clean up WebRTC peer connection & media
    if (webrtcSignalPollRef.current) {
      clearInterval(webrtcSignalPollRef.current);
      webrtcSignalPollRef.current = null;
    }
    const currentActiveCallId = callIdRef.current;
    if (webrtcPcRef.current) {
      if (currentActiveCallId) {
        fetch("/api/voice/webrtc/signal", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            callId: currentActiveCallId,
            role: "customer",
            type: "leave",
          }),
        }).catch(() => {});
      }
      try {
        webrtcPcRef.current.close();
      } catch {}
      webrtcPcRef.current = null;
    }
    if (remoteAgentAudioRef.current) {
      remoteAgentAudioRef.current.pause();
      remoteAgentAudioRef.current.srcObject = null;
      remoteAgentAudioRef.current = null;
    }
    if (customerMediaStreamRef.current) {
      customerMediaStreamRef.current.getTracks().forEach((track) => track.stop());
      customerMediaStreamRef.current = null;
    }
    isWebRtcConnectedRef.current = false;
    setIsWebRtcConnected(false);

    // IMMEDIATELY KILL ALL AUDIO AND CLEAR ALL QUEUES
    audioQueueRef.current = [];
    isPlayingAudioRef.current = false;
    isTurnInFlightRef.current = false;
    activeUtteranceRef.current = null;
    setIsAiSpeaking(false);
    isAiSpeakingRef.current = false;

    if (currentAudioRef.current) {
      try {
        currentAudioRef.current.pause();
        currentAudioRef.current.currentTime = 0;
        currentAudioRef.current.src = "";
      } catch {}
      currentAudioRef.current = null;
    }
    // Also kill human voice audio (agent's live voice relay)
    if (humanVoiceAudioRef.current) {
      try {
        humanVoiceAudioRef.current.pause();
        humanVoiceAudioRef.current.currentTime = 0;
        humanVoiceAudioRef.current.src = "";
      } catch {}
      humanVoiceAudioRef.current = null;
    }
    isHumanVoicePlayingRef.current = false;
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    try {
      speechRecognitionRef.current?.abort?.();
      speechRecognitionRef.current = null;
    } catch {}

    const activeCallId = callIdRef.current;
    if (activeCallId && workspaceId) {
      fetch("/api/widget/call/status", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId: activeCallId, workspaceId, durationSeconds: callDurationValueRef.current }),
      }).catch(() => {});
    }

    setIsCallActive(false);
    isCallActiveRef.current = false;
    setCallStatus("ended");
    callStatusRef.current = "ended";
    setCallId(null);
    callIdRef.current = null;
    callDurationValueRef.current = 0;
  }

  /**
   * Closing the tab / navigating away must not leave the ai_calls row stuck in
   * 'active' or 'transferring' forever (no other client would ever clean it up).
   * sendBeacon survives page unload, unlike fetch().
   */
  useEffect(() => {
    if (typeof window === "undefined") return;

    const onPageHide = () => {
      if (!isCallActiveRef.current || !callIdRef.current || !workspaceId) return;
      try {
        const payload = JSON.stringify({
          callId: callIdRef.current,
          workspaceId,
          durationSeconds: callDurationValueRef.current,
        });
        navigator.sendBeacon("/api/widget/call/status", new Blob([payload], { type: "application/json" }));
      } catch {}
    };

    window.addEventListener("pagehide", onPageHide);
    return () => window.removeEventListener("pagehide", onPageHide);
  }, [workspaceId]);

  // Toggle voice typing in chat
  const toggleChatMic = () => {
    if (typeof window === "undefined") return;
    const win = window as unknown as WindowWithSpeech;
    const SpeechRecognition = win.SpeechRecognition || win.webkitSpeechRecognition;

    if (!SpeechRecognition) {
      alert("আপনার ব্রাউজারে স্পিচ রিকগনিশন সাপোর্ট নেই।");
      return;
    }

    if (isListeningMic) {
      setIsListeningMic(false);
      return;
    }

    try {
      const rec = new SpeechRecognition();
      rec.lang = "bn-BD";
      rec.continuous = false;
      rec.interimResults = false;

      rec.onstart = () => setIsListeningMic(true);
      rec.onend = () => setIsListeningMic(false);
      rec.onerror = () => setIsListeningMic(false);
      rec.onresult = (e: SpeechRecognitionEventLike) => {
        const transcript = e.results[0]?.[0]?.transcript;
        if (transcript) {
          handleSend(transcript);
        }
      };

      rec.start();
    } catch {
      setIsListeningMic(false);
    }
  };

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  if (!workspaceId) {
    return (
      <div className="flex h-screen items-center justify-center p-4 bg-neutral-900 text-neutral-400 text-xs text-center font-sans">
        Workspace ID প্রদান করা হয়নি।
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen bg-[#efeae2] dark:bg-[#0b141a] font-sans overflow-hidden select-none relative w-full">
      
      {/* ──────────────────────────────────────────────────────────────────────────
          1. WHATSAPP EMERALD HEADER
      ────────────────────────────────────────────────────────────────────────── */}
      <div className="px-3.5 py-2.5 bg-[#075E54] dark:bg-[#202c33] text-white flex items-center justify-between shadow-md z-10 w-full">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="relative shrink-0">
            <div className="w-10 h-10 rounded-full bg-[#128C7E] flex items-center justify-center text-lg font-bold border border-white/20 shadow-inner">
              🛍️
            </div>
            <span className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#25D366] border-2 border-[#075E54]"></span>
          </div>

          <div className="min-w-0">
            <h3 className="text-sm font-bold leading-tight flex items-center gap-1.5 truncate">
              <span className="truncate">{businessName}</span>
              <span className="text-[10px] bg-[#25D366]/20 text-[#25D366] px-1.5 py-0.2 rounded-full font-medium shrink-0">
                Verified
              </span>
            </h3>
            <span className="text-[11px] text-emerald-100/90 flex items-center gap-1 truncate">
              AI & লাইভ সাপোর্ট অনলাইন
            </span>
          </div>
        </div>

        {/* Header Action: WhatsApp Audio Call Button */}
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={handleStartCall}
            className="p-2.5 rounded-full bg-[#25D366] hover:bg-[#20ba5a] active:scale-95 text-white shadow-md transition flex items-center gap-1.5 cursor-pointer font-bold text-xs shrink-0"
            title="লাইভ অডিও কল করুন"
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
              <path d="M20.01 15.38c-1.23 0-2.42-.2-3.53-.56a.977.977 0 0 0-1.01.24l-1.57 1.97c-2.83-1.35-5.43-3.9-6.84-6.84l1.97-1.57a.99.99 0 0 0 .24-1.01c-.37-1.11-.56-2.3-.56-3.53 0-.54-.45-.99-.99-.99H4.19c-.54 0-.99.45-.99.99 0 9.38 7.63 17.01 17.01 17.01.54 0 .99-.45.99-.99v-3.53c0-.54-.45-.99-.99-.99z" />
            </svg>
            <span className="hidden sm:inline">কল করুন</span>
          </button>
        </div>
      </div>

      {/* ──────────────────────────────────────────────────────────────────────────
          2. WHATSAPP CHAT MESSAGES
      ────────────────────────────────────────────────────────────────────────── */}
      <div
        className="flex-1 overflow-y-auto p-3 space-y-2.5 bg-[#efeae2] dark:bg-[#0b141a]"
        style={{
          backgroundImage: "radial-gradient(#075e54 0.5px, transparent 0.5px)",
          backgroundSize: "24px 24px",
        }}
      >
        <div className="text-center my-1.5">
          <span className="text-[10px] bg-[#d1d7db]/70 dark:bg-[#182229] text-neutral-600 dark:text-neutral-400 px-3 py-1 rounded-lg uppercase tracking-wide font-medium shadow-2xs">
            আজকের কথোপকথন
          </span>
        </div>

        {messages.map((msg) => (
          <div
            key={msg.id}
            className={`flex ${msg.sender === "customer" ? "justify-end" : "justify-start"}`}
          >
            <div
              className={`max-w-[85%] px-3.5 py-2 rounded-2xl text-[12.5px] leading-relaxed shadow-xs relative ${
                msg.sender === "customer"
                  ? "bg-[#d9fdd3] dark:bg-[#005c4b] text-[#111b21] dark:text-[#e9edef] rounded-tr-none"
                  : "bg-white dark:bg-[#202c33] text-[#111b21] dark:text-[#e9edef] rounded-tl-none border border-neutral-200/50 dark:border-neutral-700/40"
              }`}
            >
              {msg.sender !== "customer" && (
                <span className="text-[10px] font-bold text-[#128c7e] dark:text-[#25d366] block mb-0.5">
                  {msg.sender === "human" ? "👤 সাপোর্ট প্রতিনিধি" : "🤖 এআই অ্যাসিস্ট্যান্ট"}
                </span>
              )}

              {msg.imageUrl && (
                <div className="mb-1.5 overflow-hidden rounded-xl border border-black/10 dark:border-white/10 max-h-52">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={msg.imageUrl}
                    alt="পণ্যের ছবি"
                    className="w-full h-auto object-cover max-h-52"
                  />
                </div>
              )}

              <p className="whitespace-pre-wrap">{msg.text}</p>

              <div className="flex items-center justify-end gap-1 mt-1 text-[9px] text-neutral-500 dark:text-neutral-400">
                <span>{msg.timestamp}</span>
                {msg.sender === "customer" && (
                  <span className="text-[#53bdeb] font-bold">✓✓</span>
                )}
              </div>
            </div>
          </div>
        ))}

        {sending && (
          <div className="flex justify-start">
            <div className="px-3.5 py-2 rounded-2xl bg-white dark:bg-[#202c33] text-xs text-neutral-400 shadow-xs flex items-center gap-1.5">
              <span className="w-1.5 h-1.5 bg-[#25D366] rounded-full animate-bounce"></span>
              <span className="w-1.5 h-1.5 bg-[#25D366] rounded-full animate-bounce delay-100"></span>
              <span className="w-1.5 h-1.5 bg-[#25D366] rounded-full animate-bounce delay-200"></span>
              <span className="ml-1 text-[11px]">টাইপ করছে...</span>
            </div>
          </div>
        )}

        <div ref={messagesEndRef} />
      </div>

      {/* Selected Image Preview */}
      {selectedImage && (
        <div className="px-3 py-2 bg-[#f0f2f5] dark:bg-[#202c33] border-t border-neutral-200 dark:border-neutral-700 flex items-center justify-between">
          <div className="flex items-center gap-2">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={selectedImage} alt="Preview" className="w-10 h-10 rounded-lg object-cover border" />
            <span className="text-xs text-neutral-700 dark:text-neutral-300 font-medium">
              পণ্যের ছবি যুক্ত হয়েছে
            </span>
          </div>
          <button
            type="button"
            onClick={() => setSelectedImage(null)}
            className="text-neutral-400 hover:text-red-500 text-sm p-1 cursor-pointer"
          >
            ✕
          </button>
        </div>
      )}

      {/* ──────────────────────────────────────────────────────────────────────────
          3. WHATSAPP INPUT BAR (Mobile-Optimized & Impossible to Overflow)
      ────────────────────────────────────────────────────────────────────────── */}
      <div className="p-2 bg-[#f0f2f5] dark:bg-[#202c33] border-t border-neutral-200 dark:border-neutral-700 w-full">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            handleSend();
          }}
          className="flex items-center gap-1.5 w-full"
        >
          <input
            type="file"
            accept="image/*"
            ref={fileInputRef}
            onChange={handleFileChange}
            className="hidden"
          />

          {/* White Rounded Input Pill Container */}
          <div className="flex-1 min-w-0 flex items-center bg-white dark:bg-[#2a3942] rounded-full px-2.5 py-1.5 shadow-2xs gap-1 border border-black/5 dark:border-white/5">
            {/* Camera / Image Attachment */}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="p-1 rounded-full text-neutral-500 hover:text-neutral-700 dark:text-neutral-400 dark:hover:text-neutral-200 transition cursor-pointer text-base shrink-0"
              title="পণ্যের ছবি পাঠান"
            >
              📷
            </button>

            {/* Message Text Input */}
            <input
              type="text"
              placeholder="একটি মেসেজ লিখুন..."
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              className="flex-1 min-w-0 bg-transparent border-none text-[13px] text-[#111b21] dark:text-[#e9edef] focus:outline-none placeholder:text-neutral-400"
            />

            {/* In-pill voice typing mic icon if user has typed something */}
            {inputText.trim() && (
              <button
                type="button"
                onClick={toggleChatMic}
                className={`p-1 text-sm rounded-full transition cursor-pointer shrink-0 ${
                  isListeningMic
                    ? "text-red-500 animate-pulse font-bold"
                    : "text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-300"
                }`}
                title="মুখে বলে লিখুন"
              >
                🎙️
              </button>
            )}
          </div>

          {/* Action Button: Send if has text/image, otherwise Mic (Authentic WhatsApp UX) */}
          {inputText.trim() || selectedImage ? (
            <button
              type="submit"
              disabled={sending}
              className="w-10 h-10 shrink-0 rounded-full bg-[#25D366] hover:bg-[#20ba5a] active:scale-95 text-white flex items-center justify-center cursor-pointer shadow-md transition disabled:opacity-50"
              title="পাঠান"
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="currentColor">
                <path d="M2.01 21L23 12 2.01 3 2 10l15 2-15 2z" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              onClick={toggleChatMic}
              className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center cursor-pointer shadow-md transition active:scale-95 text-base ${
                isListeningMic
                  ? "bg-red-500 text-white animate-pulse"
                  : "bg-[#25D366] hover:bg-[#20ba5a] text-white"
              }`}
              title="মুখে বলে লিখুন"
            >
              🎙️
            </button>
          )}
        </form>
      </div>

      {/* ──────────────────────────────────────────────────────────────────────────
          4. WHATSAPP LIVE IN-BROWSER AUDIO CALL OVERLAY
      ────────────────────────────────────────────────────────────────────────── */}
      {isCallActive && (
        <div className="absolute inset-0 bg-[#075E54] dark:bg-[#111b21] text-white z-50 flex flex-col justify-between p-5 animate-fade-in w-full">
          {/* Call Header */}
          <div className="text-center pt-3">
            <span className="text-[11px] font-mono tracking-widest text-[#25D366] bg-black/20 px-3 py-1 rounded-full border border-white/10 uppercase">
              ইন-ব্রাউজার লাইভ কল
            </span>
            <h2 className="text-lg font-bold mt-2">{businessName}</h2>
            <p className="text-xs text-emerald-100 font-mono mt-0.5">
              {callStatus === "connecting"
                ? "কানেক্ট হচ্ছে..."
                : callStatus === "transferring"
                ? "🔔 প্রতিনিধির জন্য রিং হচ্ছে..."
                : callStatus === "agent_connected"
                ? `প্রতিনিধি লাইনে আছেন • ${formatTimer(callDuration)}`
                : `কল চলছে • ${formatTimer(callDuration)}`}
            </p>
          </div>

          {/* Pulsing Avatar */}
          <div className="my-auto text-center flex flex-col items-center">
            <div className="relative">
              {(isAiSpeaking || isCustomerSpeaking || callStatus === "connecting" || callStatus === "transferring") && (
                <div className="absolute inset-0 rounded-full bg-[#25D366]/30 animate-ping"></div>
              )}
              <div className="w-24 h-24 rounded-full bg-[#128C7E] border-4 border-white/20 flex items-center justify-center text-4xl shadow-2xl relative z-10">
                {callStatus === "agent_connected" ? "👤" : "🤖"}
              </div>
            </div>

            <p className="text-sm font-semibold mt-4 text-emerald-200">
              {callStatus === "agent_connected"
                ? isWebRtcConnected
                  ? "🟢 সরাসরি লাইভ ভয়েস (WhatsApp/IMO কল) — কথা বলুন"
                  : "👨‍💼 প্রতিনিধি যুক্ত হয়েছেন (ভয়েস সংযুক্ত হচ্ছে...)"
                : callStatus === "transferring"
                ? "ড্যাশবোর্ডে রিং হচ্ছে... প্রতিনিধি যুক্ত হওয়ার অপেক্ষা"
                : isAiSpeaking
                ? "🤖 এআই কথা বলছে..."
                : isCustomerSpeaking
                ? "👂 আপনার কথা শুনছি (কথা বলুন)..."
                : "কথা বলুন..."}
            </p>

            {transferMessage && (
              <div className="mt-3 px-3.5 py-2 bg-black/35 border border-emerald-400/50 rounded-xl text-xs text-emerald-200 animate-pulse max-w-xs text-center leading-relaxed">
                {transferMessage}
              </div>
            )}

            {/* Live Transcript Snippet */}
            <div className="mt-4 max-h-28 overflow-y-auto px-4 py-2 bg-black/25 rounded-xl w-full text-left text-[11.5px] text-white/90 space-y-1.5">
              {callTranscript.slice(-3).map((item, idx) => {
                let displayText = item.text;
                if (displayText.startsWith("CUSTOMER_AUDIO_BASE64:") || displayText.startsWith("AUDIO_BASE64:")) {
                  displayText = "🎙️ (লাইভ ভয়েস অডিও কথা বলছেন...)";
                }
                return (
                  <p key={idx}>
                    <strong className="text-[#25D366]">
                      {item.speaker === "customer"
                        ? "আপনি: "
                        : item.text.startsWith("👨‍💼")
                        ? ""
                        : "এআই: "}
                    </strong>
                    {displayText}
                  </p>
                );
              })}
            </div>
          </div>

          {/* Call Controls */}
          <div className="flex flex-col gap-3 pb-2 w-full">
            {callStatus === "active" && (
              <button
                type="button"
                onClick={handleTransferToHuman}
                className="w-full py-2.5 px-4 bg-emerald-700/80 hover:bg-emerald-600 active:scale-98 rounded-xl text-xs font-bold text-white border border-emerald-400/40 shadow-md flex items-center justify-center gap-2 cursor-pointer transition"
              >
                <span>👤</span>
                <span>মানুষের (প্রতিনিধি) সাথে কথা বলুন</span>
              </button>
            )}

            <div className="flex items-center justify-center gap-6">
              {/* Mute Button */}
              <button
                type="button"
                onClick={() => {
                  const next = !isMuted;
                  setIsMuted(next);
                  if (customerMediaStreamRef.current) {
                    customerMediaStreamRef.current.getAudioTracks().forEach((track) => {
                      track.enabled = !next;
                    });
                  }
                }}
                className={`p-3.5 rounded-full transition cursor-pointer shrink-0 ${
                  isMuted
                    ? "bg-red-500 text-white"
                    : "bg-white/10 hover:bg-white/20 text-white"
                }`}
                title={isMuted ? "আনমিউট করুন" : "মিউট করুন"}
              >
                {isMuted ? "🔇" : "🎙️"}
              </button>

              {/* End Call Button */}
              <button
                type="button"
                onClick={handleEndCall}
                className="p-4 rounded-full bg-red-600 hover:bg-red-700 active:scale-90 text-white shadow-2xl transition cursor-pointer shrink-0"
                title="কল শেষ করুন"
              >
                <svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor">
                  <path d="M12 9c-1.6 0-3.15.25-4.6.72v3.1c0 .39-.23.74-.56.9-.98.49-1.87 1.12-2.66 1.85-.18.18-.43.28-.7.28-.28 0-.53-.11-.71-.29L.29 13.08a.996.996 0 0 1 0-1.41C3.28 8.77 7.42 7 12 7s8.72 1.77 11.71 4.67c.39.39.39 1.02 0 1.41l-2.48 2.48c-.18.18-.43.29-.71.29s-.52-.11-.7-.28c-.79-.74-1.69-1.36-2.67-1.85-.33-.16-.56-.5-.56-.9v-3.1C15.15 9.25 13.6 9 12 9z" />
                </svg>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
