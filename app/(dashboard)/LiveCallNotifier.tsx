"use client";

import { useState, useEffect, useRef, useCallback } from "react";

type SpeechRecognitionResultEvent = Event & {
  resultIndex: number;
  results: ArrayLike<{ isFinal: boolean; 0?: { transcript?: string } }>;
};
type SpeechRecognitionLike = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  start: () => void;
  stop: () => void;
  onresult: ((event: SpeechRecognitionResultEvent) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};

interface RingingCall {
  id: string;
  startedAt: string;
  status: string;
  source: string;
  transferredTo?: string | null;
}

interface CallMessage {
  id: string;
  speaker: "customer" | "ai" | "human" | "system";
  transcriptText: string;
  createdAt: string;
}

let sharedNotifierAudioCtx: AudioContext | null = null;

function getSharedNotifierAudio(): AudioContext | null {
  try {
    if (!sharedNotifierAudioCtx || sharedNotifierAudioCtx.state === "closed") {
      const AudioContextClass =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      if (AudioContextClass) {
        sharedNotifierAudioCtx = new AudioContextClass();
      }
    }
    if (sharedNotifierAudioCtx && sharedNotifierAudioCtx.state === "suspended") {
      sharedNotifierAudioCtx.resume().catch(() => {});
    }
    return sharedNotifierAudioCtx;
  } catch {
    return null;
  }
}

/**
 * Universal In-Browser Realistic Telephone Sound Generator for Incoming Calls.
 * Uses Web Audio API dual-tone multi-frequency synthesis (Bell Phone Ring: 440Hz + 480Hz).
 * Double pulse: Ring (0.35s) -> Pause (0.15s) -> Ring (0.35s)
 */
function playIncomingRingTone() {
  try {
    const ctx = getSharedNotifierAudio();
    if (!ctx) return;
    if (ctx.state === "suspended") {
      ctx.resume().catch(() => {});
    }

    const now = ctx.currentTime;
    // Burst 1
    playRingBurst(ctx, now);
    // Burst 2
    playRingBurst(ctx, now + 0.45);
  } catch {
    // Graceful fallback
  }
}

function playRingBurst(ctx: AudioContext, startTime: number) {
  try {
    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = "sine";
    osc1.frequency.setValueAtTime(440, startTime); // Standard Phone Bell Tone
    osc2.type = "sine";
    osc2.frequency.setValueAtTime(480, startTime);

    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(0.25, startTime + 0.04);
    gain.gain.exponentialRampToValueAtTime(0.0001, startTime + 0.35);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start(startTime);
    osc2.start(startTime);
    osc1.stop(startTime + 0.35);
    osc2.stop(startTime + 0.35);
  } catch {
    // Ignore error
  }
}

const QUICK_REPLIES = [
  "👋 হ্যালো, জি বলুন",
  "🤝 কীভাবে সহযোগিতা করতে পারি?",
  "⏳ ১ মিনিট অপেক্ষা করুন দয়া করে",
  "✅ জি ভাইয়া, ঠিক আছে",
  "🙏 ধন্যবাদ যোগাযোগের জন্য",
];

export default function LiveCallNotifier() {
  const [ringingCalls, setRingingCalls] = useState<RingingCall[]>([]);
  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [isAnswering, setIsAnswering] = useState(false);
  const [isTalkingWithCustomer, setIsTalkingWithCustomer] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const [conversation, setConversation] = useState<CallMessage[]>([]);
  const [inputText, setTextInput] = useState("");
  const [isMicListening, setIsMicListening] = useState(false);
  const [isSending, setIsSending] = useState(false);
  const [micLevel, setMicLevel] = useState(0);
  const [isSendingVoice, setIsSendingVoice] = useState(false);
  const [isRecordingAudioClip, setIsRecordingAudioClip] = useState(false);
  const [callQuality, setCallQuality] = useState<"connecting" | "live_p2p" | "relay">("connecting");

  const durationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const ringAudioIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const messagesPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);
  const playedCustomerMsgIdsRef = useRef<Set<string>>(new Set());
  const currentCustomerAudioRef = useRef<HTMLAudioElement | null>(null);
  const activeCallIdRef = useRef<string | null>(null);
  const workspaceIdRef = useRef<string | null>(null);
  const isMicListeningRef = useRef(false);

  // Audio / Mic / WebRTC Refs
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animFrameRef = useRef<number | null>(null);
  const speechRecognizerRef = useRef<SpeechRecognitionLike | null>(null);
  const handleEndActiveCallRef = useRef<() => void>(() => undefined);
  const agentAudioQueueRef = useRef<string[]>([]);
  const isAgentPlayingAudioRef = useRef<boolean>(false);
  const peerConnectionRef = useRef<RTCPeerConnection | null>(null);
  const remoteAudioRef = useRef<HTMLAudioElement | null>(null);
  const signalPollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastSignalTimeRef = useRef<number>(0);
  const isWebRtcConnectedRef = useRef(false);
  const audioChunkIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    activeCallIdRef.current = activeCallId;
  }, [activeCallId]);

  useEffect(() => {
    isMicListeningRef.current = isMicListening;
  }, [isMicListening]);

  // Auto-scroll chat to bottom
  useEffect(() => {
    chatScrollRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [conversation]);

  // Ensure AudioContext is unlocked on first user gesture
  useEffect(() => {
    const unlock = () => {
      getSharedNotifierAudio();
    };
    window.addEventListener("pointerdown", unlock, { once: true });
    window.addEventListener("keydown", unlock, { once: true });
    return () => {
      window.removeEventListener("pointerdown", unlock);
      window.removeEventListener("keydown", unlock);
    };
  }, []);

  // Poll for incoming web calls waiting for human agent
  const checkIncomingCalls = useCallback(async () => {
    try {
      const res = await fetch("/api/inbox/live-calls");
      if (!res.ok) return;
      const data = await res.json();
      if (data.workspaceId) {
        workspaceIdRef.current = data.workspaceId;
      }
      const calls: RingingCall[] = data.calls || [];
      setRingingCalls(calls);
    } catch {
      // Ignore network hiccup
    }
  }, []);

  // Real-time SSE push for incoming web calls with automatic polling fallback
  useEffect(() => {
    let fallbackInterval: ReturnType<typeof setInterval> | null = null;
    let es: EventSource | null = null;

    const startFallbackPolling = () => {
      if (fallbackInterval) return;
      void checkIncomingCalls();
      fallbackInterval = setInterval(checkIncomingCalls, 4000);
    };

    if (typeof EventSource !== "undefined") {
      try {
        es = new EventSource("/api/voice/stream");
        es.addEventListener("ringing", (evt) => {
          try {
            const payload = JSON.parse((evt as MessageEvent).data);
            if (payload.workspaceId) workspaceIdRef.current = payload.workspaceId;
            setRingingCalls(Array.isArray(payload.calls) ? payload.calls : []);
          } catch {
            // ignore malformed event
          }
        });
        es.onerror = () => {
          // Gracefully fall back to polling if SSE drops
          startFallbackPolling();
        };
      } catch {
        startFallbackPolling();
      }
    } else {
      startFallbackPolling();
    }

    return () => {
      if (es) es.close();
      if (fallbackInterval) clearInterval(fallbackInterval);
    };
  }, [checkIncomingCalls]);

  // Handle ringing chime
  useEffect(() => {
    if (ringingCalls.length > 0 && !isTalkingWithCustomer) {
      playIncomingRingTone();
      ringAudioIntervalRef.current = setInterval(playIncomingRingTone, 2500);
    } else {
      if (ringAudioIntervalRef.current) {
        clearInterval(ringAudioIntervalRef.current);
        ringAudioIntervalRef.current = null;
      }
    }
    return () => {
      if (ringAudioIntervalRef.current) clearInterval(ringAudioIntervalRef.current);
    };
  }, [ringingCalls.length, isTalkingWithCustomer]);

  // ─── Play Customer Voice to Representative ───────────────────────────────
  const playCustomerSpeechAudio = useCallback(async (text: string) => {
    const cleanText = text.replace(/[*#`_]/g, "").trim();
    if (!cleanText) return;

    try {
      const res = await fetch("/api/voice/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          text: cleanText,
          voiceId: "bn-BD-PradeepNeural",
          workspaceId: workspaceIdRef.current || undefined,
        }),
      });

      const contentType = res.headers.get("content-type");
      if (res.ok && contentType && (contentType.includes("audio") || contentType.includes("mpeg"))) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        currentCustomerAudioRef.current = audio;
        await audio.play();
        return;
      }
    } catch (e) {
      console.warn("TTS synthesis error on dashboard:", e);
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = "bn-BD";
      window.speechSynthesis.speak(utterance);
    }
  }, []);

  // ─── Send Agent Text Speech to Customer ──────────────────────────────────
  const sendAgentSpeech = useCallback(async (text: string) => {
    const currentCallId = activeCallIdRef.current;
    if (!text.trim() || !currentCallId) return;
    setIsSending(true);

    try {
      const res = await fetch("/api/inbox/live-calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callId: currentCallId,
          action: "speak",
          text: text.trim(),
        }),
      });
      if (res.ok) {
        setTextInput("");
        setIsSendingVoice(true);
        setTimeout(() => setIsSendingVoice(false), 2000);
      }
    } catch (e) {
      console.error("Failed to send agent speech:", e);
    } finally {
      setIsSending(false);
    }
  }, []);

  // ─── Direct WebRTC Peer-to-Peer Voice Call (Like WhatsApp / IMO) ─────────
  const initWebRTCAsAgent = useCallback(async (callId: string, localStream: MediaStream) => {
    try {
      if (peerConnectionRef.current) {
        try {
          peerConnectionRef.current.close();
        } catch {}
        peerConnectionRef.current = null;
      }
      if (signalPollRef.current) {
        clearInterval(signalPollRef.current);
        signalPollRef.current = null;
      }

      lastSignalTimeRef.current = Date.now() - 5000;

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
      peerConnectionRef.current = pc;

      // Add local audio tracks from representative's microphone
      localStream.getAudioTracks().forEach((track) => {
        pc.addTrack(track, localStream);
      });

      // When remote customer audio track is received
      pc.ontrack = (event) => {
        console.log("WebRTC (Agent): Customer live audio track received!");
        if (!remoteAudioRef.current) {
          const audio = new Audio();
          audio.autoplay = true;
          remoteAudioRef.current = audio;
        }
        remoteAudioRef.current.srcObject = event.streams[0];
        remoteAudioRef.current.play().catch((err) => console.warn("Agent play remote audio error:", err));
        isWebRtcConnectedRef.current = true;
        setCallQuality("live_p2p");
      };

      pc.onicecandidate = (event) => {
        if (event.candidate) {
          fetch("/api/voice/webrtc/signal", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              callId,
              role: "agent",
              type: "candidate",
              data: event.candidate,
            }),
          }).catch(() => {});
        }
      };

      pc.onconnectionstatechange = () => {
        console.log("WebRTC (Agent) state:", pc.connectionState);
        if (pc.connectionState === "connected") {
          isWebRtcConnectedRef.current = true;
          setCallQuality("live_p2p");
        } else if (pc.connectionState === "disconnected" || pc.connectionState === "failed") {
          isWebRtcConnectedRef.current = false;
        }
      };

      // Create Offer and send to customer via signaling route
      const offer = await pc.createOffer({ offerToReceiveAudio: true });
      await pc.setLocalDescription(offer);

      await fetch("/api/voice/webrtc/signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          callId,
          role: "agent",
          type: "offer",
          data: offer,
        }),
      });

      const pendingCandidates: RTCIceCandidateInit[] = [];
      const processedSignalIds = new Set<string>();

      // Poll for customer's Answer & ICE Candidates
      signalPollRef.current = setInterval(async () => {
        if (!activeCallIdRef.current || pc.connectionState === "closed") {
          if (signalPollRef.current) clearInterval(signalPollRef.current);
          return;
        }

        try {
          const res = await fetch(
            `/api/voice/webrtc/signal?callId=${callId}&role=agent&since=${Date.now() - 60000}`
          );
          if (!res.ok) return;
          const data = await res.json();

          for (const sig of data.signals || []) {
            if (processedSignalIds.has(sig.id)) continue;
            processedSignalIds.add(sig.id);

            if (sig.type === "answer") {
              if (pc.signalingState === "have-local-offer") {
                await pc.setRemoteDescription(new RTCSessionDescription(sig.data));
                // Flush buffered candidates
                for (const cand of pendingCandidates) {
                  try {
                    await pc.addIceCandidate(new RTCIceCandidate(cand));
                  } catch (e) {
                    console.warn("Agent flush candidate error:", e);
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
                  console.warn("Agent addIceCandidate error:", e);
                }
              }
            } else if (sig.type === "leave") {
              handleEndActiveCallRef.current();
            }
          }
        } catch {}
      }, 150);
    } catch (err) {
      console.warn("WebRTC agent init error:", err);
    }
  }, []);

  // ─── Microphone Stream & Visualizer ──────────────────────────────────────
  const startRealVoiceStream = useCallback(async (): Promise<MediaStream | null> => {
    if (typeof window === "undefined" || !navigator.mediaDevices?.getUserMedia) {
      setIsMicListening(false);
      return null;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });
      mediaStreamRef.current = stream;
      setIsMicListening(true);
      isMicListeningRef.current = true;

      // Audio Visualizer Meter
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (AudioCtx) {
          const actx = new AudioCtx();
          audioContextRef.current = actx;
          const source = actx.createMediaStreamSource(stream);
          const analyser = actx.createAnalyser();
          analyser.fftSize = 64;
          source.connect(analyser);
          analyserRef.current = analyser;

          const dataArray = new Uint8Array(analyser.frequencyBinCount);
          const updateMeter = () => {
            if (analyserRef.current) {
              analyserRef.current.getByteFrequencyData(dataArray);
              let sum = 0;
              for (let i = 0; i < dataArray.length; i++) {
                sum += dataArray[i];
              }
              const avg = Math.min(100, Math.round((sum / dataArray.length) * 1.6));
              setMicLevel(avg);
            }
            animFrameRef.current = requestAnimationFrame(updateMeter);
          };
          updateMeter();
        }
      } catch (e) {
        console.warn("Audio meter init error:", e);
      }

      // Live voice is sent directly via WebRTC P2P and ultra-low latency audio chunk relay,
      // NOT converted to text or robot TTS.
      return stream;
    } catch (err: unknown) {
      console.warn("Microphone not available or permission denied:", err);
      setIsMicListening(false);
      isMicListeningRef.current = false;
      return null;
    }
  }, []);

  const stopRealVoiceStream = useCallback(() => {
    isMicListeningRef.current = false;
    setIsMicListening(false);
    setMicLevel(0);

    if (signalPollRef.current) {
      clearInterval(signalPollRef.current);
      signalPollRef.current = null;
    }

    if (audioChunkIntervalRef.current) {
      clearInterval(audioChunkIntervalRef.current);
      audioChunkIntervalRef.current = null;
    }

    if (peerConnectionRef.current) {
      try {
        peerConnectionRef.current.close();
      } catch {}
      peerConnectionRef.current = null;
    }

    if (remoteAudioRef.current) {
      remoteAudioRef.current.pause();
      remoteAudioRef.current.srcObject = null;
      remoteAudioRef.current = null;
    }

    isWebRtcConnectedRef.current = false;
    setCallQuality("connecting");

    if (animFrameRef.current) {
      cancelAnimationFrame(animFrameRef.current);
      animFrameRef.current = null;
    }

    if (speechRecognizerRef.current) {
      try {
        speechRecognizerRef.current.stop();
      } catch {}
      speechRecognizerRef.current = null;
    }

    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
      mediaRecorderRef.current = null;
    }

    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((track) => track.stop());
      mediaStreamRef.current = null;
    }

    if (audioContextRef.current) {
      try {
        audioContextRef.current.close();
      } catch {}
      audioContextRef.current = null;
    }
  }, []);

  // ─── Continuous Mic Audio Chunking → DB → Customer (Relay Fallback) ───────
  // This is the core fix: when WebRTC P2P fails, agent's mic audio is chunked
  // every 1.5 seconds, sent to DB, and customer polls and plays it in real-time.
  const startContinuousAudioChunking = useCallback(() => {
    if (audioChunkIntervalRef.current) {
      clearInterval(audioChunkIntervalRef.current);
      audioChunkIntervalRef.current = null;
    }

    let mimeType = "audio/webm";
    if (typeof MediaRecorder !== "undefined") {
      if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
        mimeType = "audio/webm;codecs=opus";
      } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
        mimeType = "audio/mp4";
      }
    }

    const recordAndSendChunk = () => {
      // Skip sending if WebRTC P2P already connected — no need for relay
      if (isWebRtcConnectedRef.current) return;
      if (!activeCallIdRef.current) return;

      const localStream = mediaStreamRef.current;
      if (!localStream || !localStream.active) return;

      try {
        const recorder = new MediaRecorder(localStream, mimeType ? { mimeType } : undefined);
        const chunks: Blob[] = [];

        recorder.ondataavailable = (e) => {
          if (e.data && e.data.size > 0) chunks.push(e.data);
        };

        recorder.onstop = async () => {
          // Double-check: skip if WebRTC is now connected
          if (isWebRtcConnectedRef.current) return;
          if (!activeCallIdRef.current) return;

          const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
          if (blob.size < 300) return; // Skip tiny/silent chunks

          const reader = new FileReader();
          reader.onloadend = async () => {
            const base64Audio = reader.result as string;
            if (!base64Audio || !activeCallIdRef.current) return;
            try {
              await fetch("/api/inbox/live-calls", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  callId: activeCallIdRef.current,
                  action: "speak_audio",
                  audioBase64: base64Audio,
                }),
              });
            } catch {
              // Silently ignore network errors
            }
          };
          reader.readAsDataURL(blob);
        };

        recorder.start();
        // Ultra-low latency chunking: 500ms record for instant real-time feel
        setTimeout(() => {
          if (recorder.state === "recording") {
            try { recorder.stop(); } catch {}
          }
        }, 500);
      } catch (e) {
        console.warn("Audio chunk record error:", e);
      }
    };

    // Start first chunk immediately, then repeat every 650ms
    recordAndSendChunk();
    audioChunkIntervalRef.current = setInterval(recordAndSendChunk, 650);
  }, []);


  const startRecordingAudioClip = async () => {
    const currentCallId = activeCallIdRef.current;
    if (!currentCallId) return;

    try {
      let stream = mediaStreamRef.current;
      if (!stream || !stream.active) {
        stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        mediaStreamRef.current = stream;
      }

      let mimeType = "audio/webm";
      if (typeof MediaRecorder !== "undefined") {
        if (MediaRecorder.isTypeSupported("audio/webm;codecs=opus")) {
          mimeType = "audio/webm;codecs=opus";
        } else if (MediaRecorder.isTypeSupported("audio/mp4")) {
          mimeType = "audio/mp4";
        }
      }

      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      mediaRecorderRef.current = recorder;
      const audioChunks: Blob[] = [];

      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) {
          audioChunks.push(e.data);
        }
      };

      recorder.onstop = async () => {
        const fullBlob = new Blob(audioChunks, { type: recorder.mimeType || "audio/webm" });
        if (fullBlob.size > 500) {
          const reader = new FileReader();
          reader.onloadend = async () => {
            const base64Audio = reader.result as string;
            if (base64Audio) {
              setIsSendingVoice(true);
              try {
                await fetch("/api/inbox/live-calls", {
                  method: "POST",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({
                    callId: currentCallId,
                    action: "speak_audio",
                    audioBase64: base64Audio,
                  }),
                });
              } catch {}
              setTimeout(() => setIsSendingVoice(false), 1200);
            }
          };
          reader.readAsDataURL(fullBlob);
        }
      };

      recorder.start();
      setIsRecordingAudioClip(true);
    } catch (e) {
      console.warn("Failed to record audio clip:", e);
    }
  };

  const stopRecordingAudioClip = () => {
    setIsRecordingAudioClip(false);
    if (mediaRecorderRef.current && mediaRecorderRef.current.state === "recording") {
      try {
        mediaRecorderRef.current.stop();
      } catch {}
    }
  };

  // Agent-side audio playback: plays newest live customer chunk immediately without queue lag
  const playLiveCustomerAudioChunk = useCallback((audioUri: string) => {
    // If call ended or WebRTC live P2P connected, do not play chunk
    if (!activeCallIdRef.current || isWebRtcConnectedRef.current) return;

    // Purge any stale backlog so customer voice is never delayed by 2-5 seconds
    agentAudioQueueRef.current = [];

    // Stop previous chunk immediately to switch to freshest live voice
    if (currentCustomerAudioRef.current) {
      try {
        currentCustomerAudioRef.current.pause();
        currentCustomerAudioRef.current.currentTime = 0;
      } catch {}
      currentCustomerAudioRef.current = null;
    }

    const audio = new Audio(audioUri);
    currentCustomerAudioRef.current = audio;
    isAgentPlayingAudioRef.current = true;

    const onDone = () => {
      isAgentPlayingAudioRef.current = false;
      if (currentCustomerAudioRef.current === audio) {
        currentCustomerAudioRef.current = null;
      }
    };
    audio.onended = onDone;
    audio.onerror = onDone;
    audio.play().catch(() => { isAgentPlayingAudioRef.current = false; });
  }, []);

  // ─── Poll Live Messages During Call ──────────────────────────────────────
  const pollMessages = useCallback(
    async (callId: string) => {
      try {
        const res = await fetch(`/api/inbox/live-calls?callId=${callId}`);
        if (!res.ok) return;
        const data = await res.json();
        if (data.workspaceId) {
          workspaceIdRef.current = data.workspaceId;
        }
        if (data.messages) {
          setConversation(data.messages);

          // Play any new customer audio/speech on dashboard
          for (const m of data.messages) {
            if (m.speaker === "customer" && !playedCustomerMsgIdsRef.current.has(m.id)) {
              playedCustomerMsgIdsRef.current.add(m.id);

              if (!isWebRtcConnectedRef.current) {
                const isCustomerAudio = m.transcriptText.startsWith("CUSTOMER_AUDIO_BASE64:");
                if (isCustomerAudio) {
                  // Play actual customer voice chunk immediately
                  const audioUri = m.transcriptText.slice("CUSTOMER_AUDIO_BASE64:".length);
                  playLiveCustomerAudioChunk(audioUri);
                } else if (m.transcriptText && !m.transcriptText.startsWith("AUDIO_BASE64:")) {
                  // Fallback: only synthesize if real text
                  playCustomerSpeechAudio(m.transcriptText);
                }
              }
            }
          }
        }
        if (data.status === "completed" || data.status === "failed") {
          handleEndActiveCallRef.current();
        }
      } catch {}
    },
    [playCustomerSpeechAudio, playLiveCustomerAudioChunk]
  );

  // Answer call
  const handleAnswerCall = async (callId: string) => {
    setIsAnswering(true);
    try {
      const res = await fetch("/api/inbox/live-calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId, action: "accept" }),
      });
      const data = await res.json();

      if (data.workspaceId) {
        workspaceIdRef.current = data.workspaceId;
      }

      if (data.accepted) {
        setActiveCallId(callId);
        activeCallIdRef.current = callId;
        setIsTalkingWithCustomer(true);
        setCallDuration(0);
        setRingingCalls((prev) => prev.filter((c) => c.id !== callId));

        durationTimerRef.current = setInterval(() => {
          setCallDuration((d) => d + 1);
        }, 1000);

        // Pre-populate already existing customer messages so past messages aren't spoken on connect
        playedCustomerMsgIdsRef.current.clear();
        try {
          const initRes = await fetch(`/api/inbox/live-calls?callId=${callId}`);
          if (initRes.ok) {
            const initData = await initRes.json();
            if (initData.workspaceId) {
              workspaceIdRef.current = initData.workspaceId;
            }
            if (initData.messages) {
              for (const m of initData.messages) {
                playedCustomerMsgIdsRef.current.add(m.id);
              }
            }
          }
        } catch {}

        // Start message polling at 350ms for near-instant customer audio relay
        agentAudioQueueRef.current = [];
        isAgentPlayingAudioRef.current = false;
        pollMessages(callId);
        messagesPollRef.current = setInterval(() => pollMessages(callId), 350);

        // Start microphone capturing and WebRTC peer connection (WhatsApp/IMO style)
        const stream = await startRealVoiceStream();
        if (stream) {
          initWebRTCAsAgent(callId, stream);
          // Also start audio relay chunking as fallback (active when WebRTC P2P not connected)
          startContinuousAudioChunking();
        }
      } else {
        alert(data.message || "অন্য একজন প্রতিনিধি ইতিমধ্যে কলটি রিসিভ করেছেন।");
        setRingingCalls((prev) => prev.filter((c) => c.id !== callId));
      }
    } catch {
      alert("কল রিসিভ করতে সমস্যা হয়েছে। আবার চেষ্টা করুন।");
    } finally {
      setIsAnswering(false);
    }
  };

  // Decline call
  const handleDeclineCall = async (callId: string) => {
    try {
      await fetch("/api/inbox/live-calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId, action: "decline" }),
      });
      setRingingCalls((prev) => prev.filter((c) => c.id !== callId));
    } catch {
      // Ignore
    }
  };

  // End active call
  // This handler intentionally captures the current call cleanup dependencies.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  async function handleEndActiveCall() {
    const callIdToEnd = activeCallIdRef.current;
    if (callIdToEnd) {
      fetch("/api/inbox/live-calls", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId: callIdToEnd, action: "end" }),
      }).catch(() => {});

      fetch("/api/voice/webrtc/signal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ callId: callIdToEnd, role: "agent", type: "leave" }),
      }).catch(() => {});
    }

    if (durationTimerRef.current) clearInterval(durationTimerRef.current);
    if (messagesPollRef.current) clearInterval(messagesPollRef.current);
    
    // IMMEDIATELY KILL ALL AUDIO AND CLEAR ALL QUEUES
    agentAudioQueueRef.current = [];
    isAgentPlayingAudioRef.current = false;

    if (currentCustomerAudioRef.current) {
      try {
        currentCustomerAudioRef.current.pause();
        currentCustomerAudioRef.current.currentTime = 0;
        currentCustomerAudioRef.current.src = "";
      } catch {}
      currentCustomerAudioRef.current = null;
    }
    if (remoteAudioRef.current) {
      try {
        remoteAudioRef.current.pause();
        remoteAudioRef.current.srcObject = null;
      } catch {}
      remoteAudioRef.current = null;
    }
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
    }
    stopRealVoiceStream();
    setIsTalkingWithCustomer(false);
    setActiveCallId(null);
    activeCallIdRef.current = null;
    setConversation([]);
    playedCustomerMsgIdsRef.current.clear();
  }
  useEffect(() => {
    handleEndActiveCallRef.current = handleEndActiveCall;
  }, [handleEndActiveCall]);

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <>
      {/* 1. Ringing Notification Cards */}
      {ringingCalls.length > 0 && !isTalkingWithCustomer && (
        <div className="fixed top-5 right-5 z-50 flex flex-col gap-3 max-w-sm w-full animate-bounce-short">
          {ringingCalls.map((call) => (
            <div
              key={call.id}
              className="bg-neutral-900 border-2 border-emerald-500 text-white rounded-2xl p-4 shadow-2xl backdrop-blur-md flex items-center justify-between gap-3 animate-pulse"
            >
              <div className="flex items-center gap-3">
                <div className="w-12 h-12 rounded-full bg-emerald-600 flex items-center justify-center text-xl shadow-lg relative">
                  📞
                  <span className="absolute -top-1 -right-1 w-3.5 h-3.5 bg-emerald-400 rounded-full border-2 border-neutral-900 animate-ping"></span>
                </div>
                <div>
                  <h4 className="text-sm font-bold text-emerald-400 flex items-center gap-1.5">
                    লাইভ কাস্টমার কল
                    <span className="text-[10px] bg-emerald-950 text-emerald-300 px-1.5 py-0.5 rounded-full border border-emerald-700/50">
                      ওয়েবসাইট
                    </span>
                  </h4>
                  <p className="text-xs text-neutral-300 mt-0.5">গ্রাহক কথা বলতে চাচ্ছেন...</p>
                  <span className="text-[10px] text-neutral-400">ID: {call.id.slice(0, 8)}</span>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => handleAnswerCall(call.id)}
                  disabled={isAnswering}
                  className="px-3 py-2 bg-emerald-600 hover:bg-emerald-500 active:scale-95 text-white text-xs font-bold rounded-xl shadow-md transition flex items-center gap-1 cursor-pointer disabled:opacity-50"
                  title="কল রিসিভ করুন"
                >
                  ✓ রিসিভ
                </button>
                <button
                  type="button"
                  onClick={() => handleDeclineCall(call.id)}
                  className="p-2 bg-neutral-800 hover:bg-red-900/60 active:scale-95 text-neutral-400 hover:text-red-300 rounded-xl transition cursor-pointer"
                  title="কেটে দিন"
                >
                  ✕
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      {/* 2. Interactive Human-Agent Live Call Intercom Modal */}
      {isTalkingWithCustomer && (
        <div className="fixed inset-x-3 bottom-3 sm:inset-x-auto sm:right-5 sm:bottom-5 sm:max-w-md w-auto sm:w-full z-50 bg-neutral-900/98 border-2 border-emerald-500 rounded-3xl p-4 shadow-2xl backdrop-blur-md text-white flex flex-col max-h-[88vh]">
          {/* Header */}
          <div className="flex items-center justify-between pb-3 border-b border-neutral-800">
            <div className="flex items-center gap-2">
              <span className={`w-3 h-3 rounded-full ${callQuality === "live_p2p" ? "bg-emerald-400 animate-ping" : "bg-emerald-400 animate-pulse"}`}></span>
              <div>
                <span className="text-xs font-bold text-emerald-400 block">
                  {callQuality === "live_p2p" ? "🟢 সরাসরি লাইভ ভয়েস (WhatsApp/IMO মোড)" : "লাইভ কল সক্রিয় — আপনি কথা বলছেন"}
                </span>
                <span className="text-[10px] text-neutral-400">
                  {callQuality === "live_p2p" ? "গ্রাহক সরাসরি আপনার আসল কণ্ঠ শুনছেন" : "ওয়েবসাইট গ্রাহকের সাথে সরাসরি যুক্ত"}
                </span>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-xs font-mono font-bold text-emerald-300 bg-neutral-800 border border-neutral-700 px-2.5 py-1 rounded-lg">
                {formatTimer(callDuration)}
              </span>
              <button
                type="button"
                onClick={handleEndActiveCall}
                className="p-1.5 bg-red-600/90 hover:bg-red-600 active:scale-95 text-white text-xs font-bold rounded-lg transition cursor-pointer"
                title="কল শেষ করুন"
              >
                ✕
              </button>
            </div>
          </div>

          {/* Live Transcript / Messages Display */}
          <div className="flex-1 overflow-y-auto py-2.5 space-y-2.5 my-2 max-h-56 pr-1 text-xs">
            {conversation.length === 0 ? (
              <div className="text-center py-6 text-neutral-400 text-xs">
                <p>গ্রাহক লাইনে যুক্ত আছেন। আপনি মুখে কথা বলুন।</p>
                <p className="text-[11px] text-emerald-400 mt-1">
                  কাস্টমার সরাসরি আপনার কথা শুনবেন এবং কাস্টমার কিছু বললে আপনি শুনতে পাবেন।
                </p>
              </div>
            ) : (
              conversation.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${
                    msg.speaker === "human"
                      ? "items-end"
                      : msg.speaker === "customer"
                      ? "items-start"
                      : "items-center"
                  }`}
                >
                  {msg.speaker === "system" ? (
                    <span className="text-[10px] bg-neutral-800 text-neutral-400 px-2 py-0.5 rounded-full">
                      {msg.transcriptText}
                    </span>
                  ) : (
                    <div
                      className={`max-w-[85%] rounded-2xl px-3 py-2 text-xs leading-relaxed ${
                        msg.speaker === "human"
                          ? "bg-emerald-600 text-white rounded-br-none shadow-md"
                          : msg.speaker === "customer"
                          ? "bg-neutral-800 text-neutral-100 rounded-bl-none border border-neutral-700"
                          : "bg-neutral-800/60 text-neutral-300 border border-neutral-700/50"
                      }`}
                    >
                      <div className="text-[9px] font-bold opacity-75 mb-0.5">
                        {msg.speaker === "human"
                          ? "👨‍💼 আপনি (প্রতিনিধি)"
                          : msg.speaker === "customer"
                          ? "👤 গ্রাহক"
                          : "🤖 এআই সহকারী"}
                      </div>
                      {msg.transcriptText.startsWith("AUDIO_BASE64:")
                        ? "🎙️ (আপনার ভয়েস অডিও কাস্টমারকে শোনানো হয়েছে)"
                        : msg.transcriptText.startsWith("CUSTOMER_AUDIO_BASE64:")
                        ? "🎙️ (গ্রাহকের ভয়েস অডিও শোনানো হচ্ছে)"
                        : msg.transcriptText}
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={chatScrollRef} />
          </div>

          {/* Quick Voice Replies (1-Tap to Speak) */}
          <div className="py-1.5 border-t border-neutral-800">
            <span className="text-[10px] text-neutral-400 block mb-1">দ্রুত উত্তর (কাস্টমার সরাসরি শুনবে):</span>
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
              {QUICK_REPLIES.map((replyText, idx) => (
                <button
                  key={idx}
                  type="button"
                  onClick={() => sendAgentSpeech(replyText)}
                  disabled={isSending}
                  className="shrink-0 px-2.5 py-1 bg-neutral-800 hover:bg-emerald-800/80 active:scale-95 border border-neutral-700 hover:border-emerald-600 rounded-full text-[10.5px] text-neutral-200 hover:text-white transition cursor-pointer"
                >
                  {replyText}
                </button>
              ))}
            </div>
          </div>

          {/* Live Audio Visualizer & Mic Controls */}
          <div className="pt-2 border-t border-neutral-800 space-y-2">
            <div className="p-2 bg-neutral-800/90 rounded-2xl border border-neutral-700/80 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <span
                  className={`w-3 h-3 rounded-full shrink-0 ${
                    isMicListening ? "bg-emerald-400 animate-ping" : "bg-neutral-500"
                  }`}
                />
                <div className="truncate">
                  <span className="text-xs font-bold text-white block truncate">
                    {isMicListening ? "🎙️ মাইক সক্রিয় (কথা বলুন)" : "🔇 মাইক বন্ধ"}
                  </span>
                  <span className="text-[10px] text-emerald-300 block truncate">
                    {isSendingVoice
                      ? "🔊 আপনার কণ্ঠ কাস্টমার সরাসরি শুনছেন..."
                      : "মুখে কথা বললে বা লিখলে কাস্টমার সরাসরি শুনতে পাবে"}
                  </span>
                </div>
              </div>

              {/* Live Audio Waveform Bars */}
              {isMicListening && (
                <div className="flex items-end gap-1 shrink-0 h-5 px-1.5 py-0.5 bg-black/40 rounded-lg">
                  {[0.3, 0.6, 1.0, 0.7, 0.4].map((mult, idx) => (
                    <div
                      key={idx}
                      className="w-1 bg-emerald-400 rounded-full transition-all duration-75"
                      style={{
                        height: `${Math.max(3, Math.min(18, (micLevel / 100) * 18 * mult + 3))}px`,
                      }}
                    />
                  ))}
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={isMicListening ? stopRealVoiceStream : startRealVoiceStream}
                className={`flex-1 py-2 px-2.5 rounded-xl text-xs font-bold transition flex items-center justify-center gap-1.5 cursor-pointer ${
                  isMicListening
                    ? "bg-emerald-700 hover:bg-emerald-600 text-white"
                    : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                }`}
              >
                {isMicListening ? "🎙️ মাইক বন্ধ করুন" : "🎙️ মাইক অন করুন"}
              </button>

              <button
                type="button"
                onMouseDown={startRecordingAudioClip}
                onMouseUp={stopRecordingAudioClip}
                onTouchStart={startRecordingAudioClip}
                onTouchEnd={stopRecordingAudioClip}
                className={`px-3 py-2 rounded-xl text-xs font-bold transition flex items-center gap-1 cursor-pointer select-none ${
                  isRecordingAudioClip
                    ? "bg-red-600 text-white animate-pulse"
                    : "bg-neutral-800 text-neutral-300 hover:bg-neutral-700"
                }`}
                title="চেপে ধরে কথা বলুন এবং ছেড়ে দিন"
              >
                {isRecordingAudioClip ? "🔴 রেকর্ড হচ্ছে..." : "🎤 ভয়েস পুশ"}
              </button>

              <button
                type="button"
                onClick={handleEndActiveCall}
                className="py-2 px-3 bg-red-600 hover:bg-red-700 active:scale-95 text-white text-xs font-bold rounded-xl transition flex items-center gap-1 cursor-pointer shrink-0"
                title="কল শেষ করুন"
              >
                📞 কল শেষ
              </button>
            </div>

            {/* Quick Text Input */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                sendAgentSpeech(inputText);
              }}
              className="flex items-center gap-2"
            >
              <input
                type="text"
                value={inputText}
                onChange={(e) => setTextInput(e.target.value)}
                placeholder="এখানে লিখলে কাস্টমার সরাসরি শুনতে পাবে..."
                className="flex-1 bg-neutral-800 border border-neutral-700 rounded-xl px-3 py-2 text-xs text-white placeholder-neutral-400 focus:outline-none focus:border-emerald-500"
              />
              <button
                type="submit"
                disabled={!inputText.trim() || isSending}
                className="px-3.5 py-2 bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-bold rounded-xl transition cursor-pointer"
              >
                পাঠান
              </button>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
