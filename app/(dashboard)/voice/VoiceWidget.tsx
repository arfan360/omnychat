"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useLocale } from "@/app/providers";

/**
 * Browser Voice MVP. Uses only browser-native APIs:
 *   - SpeechRecognition (webkitSpeechRecognition) for STT
 *   - speechSynthesis for TTS
 * No paid STT/TTS/telephony provider is involved — this is the
 * "free-first" phase from the spec, testable with nothing but a
 * Chromium-based browser and a microphone.
 *
 * Known limitation, stated plainly rather than hidden: browser support
 * for SpeechRecognition is inconsistent (solid in Chrome/Edge, absent in
 * Firefox, partial in Safari) — this is a genuine platform constraint,
 * not a bug in this code. The UI detects support and shows an honest
 * "Unsupported" state rather than a broken mic button.
 */

type CallState =
  | "idle" | "connecting" | "connected"
  | "user_speaking" | "ai_thinking" | "ai_speaking"
  | "completed" | "failed" | "unsupported";

interface TranscriptLine {
  speaker: "customer" | "ai";
  text: string;
}

// Minimal typing for the non-standard Web Speech API (not yet in
// TypeScript's lib.dom.d.ts in a stable, cross-browser way).
interface SpeechRecognitionResultLike {
  results: { [index: number]: { [index: number]: { transcript: string } } };
}
interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultLike) => void) | null;
  onerror: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechRecognitionCtorType = new () => SpeechRecognitionLike;

function getSpeechRecognitionCtor(): SpeechRecognitionCtorType | null {
  const w = window as unknown as {
    SpeechRecognition?: SpeechRecognitionCtorType;
    webkitSpeechRecognition?: SpeechRecognitionCtorType;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export default function VoiceWidget() {
  const { t } = useLocale();
  const [state, setState] = useState<CallState>("idle");
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [typedInput, setTypedInput] = useState("");

  const callIdRef = useRef<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const startTimeRef = useRef<number>(0);
  const durationIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    // Feature detection must happen client-side (window is unavailable
    // during server rendering), so this genuinely can't be computed as
    // part of the initial render — an effect is the correct place for
    // it, not a derived-state anti-pattern the lint rule usually catches.
    const supported = !!getSpeechRecognitionCtor() && "speechSynthesis" in window;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- one-time client capability check, see comment above
    setState(supported ? "idle" : "unsupported");
    return () => {
      if (durationIntervalRef.current) clearInterval(durationIntervalRef.current);
      recognitionRef.current?.stop?.();
      window.speechSynthesis?.cancel();
    };
  }, []);

  const speak = useCallback(async (text: string, onDone: () => void) => {
    // 1. Try playing synthesized cloned voice audio from API
    try {
      const res = await fetch("/api/voice/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });

      const contentType = res.headers.get("content-type");
      if (res.ok && contentType && contentType.includes("audio")) {
        const blob = await res.blob();
        const audio = new Audio(URL.createObjectURL(blob));
        audio.onended = () => onDone();
        audio.onerror = () => onDone();
        await audio.play();
        return;
      }
    } catch {
      // Fall through to browser speech synthesis
    }

    // 2. Fallback: Browser Web Speech API
    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel(); // barge-in: clear any AI audio still queued
      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = "bn-BD";
      utterance.onend = () => onDone();
      utterance.onerror = () => onDone();
      window.speechSynthesis.speak(utterance);
    } else {
      onDone();
    }
  }, []);

  const handleTurn = useCallback(async (customerText: string) => {
    setTranscript((t) => [...t, { speaker: "customer", text: customerText }]);
    setState("ai_thinking");

    try {
      const res = await fetch("/api/voice/browser/turn", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ callId: callIdRef.current, transcript: customerText }),
      });
      const data = await res.json();
      const reply = data.reply ?? "Sorry, something went wrong.";
      setTranscript((t) => [...t, { speaker: "ai", text: reply }]);
      setState("ai_speaking");
      speak(reply, () => {
        setState("connected");
        recognitionRef.current?.start?.();
      });
    } catch {
      setErrorMessage("Lost connection to the AI. Try again.");
      setState("failed");
    }
  }, [speak]);

  const startCall = useCallback(async () => {
    setErrorMessage(null);
    setTranscript([]);
    setState("connecting");

    try {
      const res = await fetch("/api/voice/browser/start", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error ?? "Could not start the call.");
        setState("failed");
        return;
      }
      callIdRef.current = data.callId;
      startTimeRef.current = Date.now();
      durationIntervalRef.current = setInterval(() => {
        setDurationSeconds(Math.round((Date.now() - startTimeRef.current) / 1000));
      }, 1000);

      const SpeechRecognitionCtor = getSpeechRecognitionCtor();
      if (!SpeechRecognitionCtor) {
        setErrorMessage("Speech recognition isn't available in this browser.");
        setState("unsupported");
        return;
      }
      const recognition = new SpeechRecognitionCtor();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.onstart = () => setState("user_speaking");
      recognition.onresult = (event: SpeechRecognitionResultLike) => {
        const said = event.results[0][0].transcript;
        handleTurn(said);
      };
      recognition.onerror = () => {
        // Recognition errors (e.g. no speech detected, permission denied)
        // shouldn't kill the whole call — just return to listening.
        setState("connected");
      };
      recognitionRef.current = recognition;

      setState("connected");
      setTranscript([{ speaker: "ai", text: data.greeting }]);
      speak(data.greeting, () => recognition.start());
    } catch {
      setErrorMessage("Microphone or network error.");
      setState("failed");
    }
  }, [handleTurn, speak]);

  const endCall = useCallback(async (finalStatus: "completed" | "failed" = "completed") => {
    recognitionRef.current?.stop?.();
    window.speechSynthesis.cancel();
    if (durationIntervalRef.current) clearInterval(durationIntervalRef.current);

    if (callIdRef.current) {
      await fetch("/api/voice/browser/end", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ callId: callIdRef.current, status: finalStatus }),
      }).catch(() => {});
    }
    callIdRef.current = null;
    setState(finalStatus);
  }, []);

  if (state === "unsupported") {
    return (
      <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300 text-sm px-4 py-3">
        {t("voice_unsupported")}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-3">
        {state === "idle" || state === "completed" || state === "failed" ? (
          <button
            onClick={startCall}
            className="rounded-lg bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-sm font-medium px-4 py-2"
          >
            {t("voice_start")}
          </button>
        ) : (
          <button
            onClick={() => endCall("completed")}
            className="rounded-lg bg-red-600 text-white text-sm font-medium px-4 py-2"
          >
            {t("voice_end")}
          </button>
        )}
        <StateBadge state={state} />
        {(state !== "idle") && (
          <span className="text-xs text-neutral-400 dark:text-neutral-500">{durationSeconds}s</span>
        )}
      </div>

      {errorMessage && <p className="text-sm text-red-600">{errorMessage}</p>}

      <div className="space-y-2 max-h-80 overflow-y-auto">
        {transcript.map((line, i) => (
          <div key={i} className={`text-sm rounded-lg px-3 py-2 max-w-md ${line.speaker === "ai" ? "bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100" : "bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 ml-auto"}`}>
            {line.text}
          </div>
        ))}
      </div>

      {/* Test Speech or Text Input Option */}
      {(state === "connected" || state === "user_speaking" || state === "ai_speaking") && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const val = typedInput.trim();
            if (val) {
              setTypedInput("");
              handleTurn(val);
            }
          }}
          className="flex items-center gap-2 pt-2 border-t border-neutral-100 dark:border-neutral-800"
        >
          <input
            type="text"
            value={typedInput}
            onChange={(e) => setTypedInput(e.target.value)}
            placeholder="মাইকে কথা বলুন অথবা এখানে টাইপ করে টেস্ট করুন..."
            className="flex-1 rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 px-3 py-2 text-xs focus:outline-none focus:ring-2 focus:ring-blue-500/30 text-neutral-900 dark:text-neutral-100"
          />
          <button
            type="submit"
            disabled={!typedInput.trim()}
            className="rounded-xl bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-xs font-semibold px-4 py-2 transition cursor-pointer shrink-0"
          >
            পাঠান
          </button>
        </form>
      )}
    </div>
  );
}

function StateBadge({ state }: { state: CallState }) {
  const labelMap: Record<CallState, string> = {
    idle: "Idle", connecting: "Connecting…", connected: "Listening…",
    user_speaking: "You're speaking", ai_thinking: "AI thinking…", ai_speaking: "AI speaking…",
    completed: "Call ended", failed: "Call failed", unsupported: "Unsupported",
  };
  const colorMap: Partial<Record<CallState, string>> = {
    connected: "bg-emerald-100 text-emerald-700", user_speaking: "bg-blue-100 text-blue-700",
    ai_speaking: "bg-purple-100 text-purple-700", ai_thinking: "bg-amber-100 text-amber-700",
    failed: "bg-red-100 text-red-700",
  };
  return (
    <span className={`text-xs px-2 py-1 rounded-full ${colorMap[state] ?? "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"}`}>
      {labelMap[state]}
    </span>
  );
}
