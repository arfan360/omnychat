"use client";

import { useCallback, useEffect, useRef, useState, useTransition } from "react";
import { useLocale } from "@/app/providers";
import { useRouter } from "next/navigation";

type CallState =
  | "idle"
  | "connecting"
  | "connected"
  | "user_speaking"
  | "ai_thinking"
  | "ai_speaking"
  | "completed"
  | "failed"
  | "unsupported";

interface TranscriptLine {
  speaker: "customer" | "ai";
  text: string;
}

interface DispatcherMatch {
  id: string;
  name: string;
  phoneNumber: string;
  relationship?: string | null;
  preferredCallingMode?: string;
  matchScore: number;
}

interface DispatcherResult {
  status: "scheduled" | "ambiguous" | "not_found" | "unrecognized" | "direct_number";
  message: string;
  targetName?: string;
  phoneNumber?: string;
  contact?: {
    name: string;
    phoneNumber: string;
  };
  schedule?: {
    id: string;
    phoneNumber: string;
    callingMode: string;
  };
  matches?: DispatcherMatch[];
}

interface SpeechRecognitionResultLike {
  results: { [index: number]: { [index: number]: { transcript: string } } };
}

interface SpeechRecognitionLike {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onstart: (() => void) | null;
  onresult: ((event: SpeechRecognitionResultLike) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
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
  const [activeTab, setActiveTab] = useState<"dispatcher" | "browser_test">("dispatcher");
  const router = useRouter();
  const [, startTransition] = useTransition();

  // ─── Dispatcher State ────────────────────────────────────────────────────────
  const [dispatcherInput, setDispatcherInput] = useState("");
  const [isListeningForCommand, setIsListeningForCommand] = useState(false);
  const [isDispatching, setIsDispatching] = useState(false);
  const [dispatcherResult, setDispatcherResult] = useState<DispatcherResult | null>(null);
  const commandRecognitionRef = useRef<SpeechRecognitionLike | null>(null);

  // Quick Add Contact State (when not_found)
  const [quickAddName, setQuickAddName] = useState("");
  const [quickAddPhone, setQuickAddPhone] = useState("");
  const [quickAddRelationship, setQuickAddRelationship] = useState("");
  const [isQuickSaving, setIsQuickSaving] = useState(false);
  const [quickSaveError, setQuickSaveError] = useState<string | null>(null);

  // ─── Browser Call State (Free Browser MVP) ──────────────────────────────────
  const [state, setState] = useState<CallState>(() => {
    if (typeof window === "undefined") return "idle";
    return getSpeechRecognitionCtor() && "speechSynthesis" in window ? "idle" : "unsupported";
  });
  const [transcript, setTranscript] = useState<TranscriptLine[]>([]);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [durationSeconds, setDurationSeconds] = useState(0);
  const [typedInput, setTypedInput] = useState("");

  const callIdRef = useRef<string | null>(null);
  const recognitionRef = useRef<SpeechRecognitionLike | null>(null);
  const activeUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const startTimeRef = useRef<number>(0);
  const durationIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const lastAiSpokenRef = useRef<string>("");

  useEffect(() => {
    return () => {
      if (durationIntervalRef.current) clearInterval(durationIntervalRef.current);
      recognitionRef.current?.stop?.();
      commandRecognitionRef.current?.stop?.();
      window.speechSynthesis?.cancel();
    };
  }, []);

  // Sync quick add name when not_found occurs
  useEffect(() => {
    if (dispatcherResult?.status === "not_found") {
      const timer = window.setTimeout(() => {
        setQuickAddName(dispatcherResult.targetName || "");
        setQuickAddPhone("");
        setQuickAddRelationship("");
        setQuickSaveError(null);
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, [dispatcherResult]);

  // ─── Speech Synthesis Helper ────────────────────────────────────────────────
  const speak = useCallback(async (text: string, onDone?: () => void) => {
    const doneCallback = onDone || (() => {});
    lastAiSpokenRef.current = text;

    // Stop recognition immediately while AI speaks to prevent mic feedback
    try {
      recognitionRef.current?.stop?.();
    } catch {}

    try {
      const res = await fetch("/api/voice/synthesize", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ text }),
      });

      const contentType = res.headers.get("content-type");
      if (res.ok && contentType && contentType.includes("audio")) {
        const blob = await res.blob();
        const url = URL.createObjectURL(blob);
        const audio = new Audio(url);
        audio.onended = () => {
          try { URL.revokeObjectURL(url); } catch {}
          setTimeout(() => doneCallback(), 150);
        };
        audio.onerror = () => {
          try { URL.revokeObjectURL(url); } catch {}
          setTimeout(() => doneCallback(), 100);
        };
        await audio.play();
        return;
      }
    } catch {
      // Fall through to browser speech synthesis
    }

    if (typeof window !== "undefined" && "speechSynthesis" in window) {
      window.speechSynthesis.cancel();
      const utterance = new SpeechSynthesisUtterance(text);
      activeUtteranceRef.current = utterance;
      utterance.lang = "bn-BD";
      utterance.onend = () => {
        activeUtteranceRef.current = null;
        setTimeout(() => doneCallback(), 150);
      };
      utterance.onerror = () => {
        activeUtteranceRef.current = null;
        setTimeout(() => doneCallback(), 100);
      };
      window.speechSynthesis.speak(utterance);
    } else {
      setTimeout(() => doneCallback(), 100);
    }
  }, []);

  // ─── Voice Dispatcher Logic ─────────────────────────────────────────────────
  const handleDispatchCommand = async (commandText: string) => {
    if (!commandText.trim()) return;
    setIsDispatching(true);
    setDispatcherResult(null);

    try {
      const res = await fetch("/api/voice/dispatcher", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          query: commandText.trim(),
          autoExecute: true,
        }),
      });

      const data: DispatcherResult = await res.json();
      setDispatcherResult(data);

      if (data.status === "scheduled") {
        speak(`${data.contact?.name || data.phoneNumber || "নম্বরে"} কল দেওয়া হচ্ছে...`);
        startTransition(() => {
          router.refresh();
        });
      } else if (data.status === "ambiguous") {
        speak(`কোন ${data.targetName || "কাকে"} কল দিতে চান? অনুগ্রহ করে নির্বাচন করুন।`);
      } else if (data.status === "not_found") {
        speak(`${data.targetName || "এই"} কন্টাক্ট খুঁজে পাওয়া যায়নি। নিচে নম্বর যোগ করুন।`);
      }
    } catch {
      setDispatcherResult({
        status: "unrecognized",
        message: "সার্ভারে অনুরোধ পাঠানো যায়নি। অনুগ্রহ করে আবার চেষ্টা করুন।",
      });
    } finally {
      setIsDispatching(false);
    }
  };

  const startVoiceCommandListening = () => {
    const SpeechRecognitionCtor = getSpeechRecognitionCtor();
    if (!SpeechRecognitionCtor) {
      alert("আপনার ব্রাউজারে স্পিচ রিকগনিশন সাপোর্ট নেই। অনুগ্রহ করে নিচে টাইপ করুন।");
      return;
    }

    try {
      const recognition = new SpeechRecognitionCtor();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = "bn-BD"; // Bengali speech recognition

      recognition.onstart = () => {
        setIsListeningForCommand(true);
        setDispatcherResult(null);
      };

      recognition.onresult = (event: SpeechRecognitionResultLike) => {
        const text = event.results[0][0].transcript;
        setDispatcherInput(text);
        handleDispatchCommand(text);
      };

      recognition.onerror = () => {
        setIsListeningForCommand(false);
      };

      recognition.onend = () => {
        setIsListeningForCommand(false);
      };

      commandRecognitionRef.current = recognition;
      recognition.start();
    } catch {
      setIsListeningForCommand(false);
    }
  };

  const stopVoiceCommandListening = () => {
    commandRecognitionRef.current?.stop?.();
    setIsListeningForCommand(false);
  };

  const handleSelectAmbiguousMatch = async (match: DispatcherMatch) => {
    // Directly dispatch call for this specific phone number to avoid any ambiguity
    await handleDispatchCommand(`${match.phoneNumber}`);
    speak(`${match.name}-কে কল দেওয়া হচ্ছে...`);
  };

  // Quick save contact & immediately initiate call
  const handleQuickSaveAndCall = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (!quickAddName.trim()) {
      setQuickSaveError("কন্টাক্টের নাম লিখুন");
      return;
    }
    if (!quickAddPhone.trim()) {
      setQuickSaveError("ফোন নম্বর লিখুন");
      return;
    }

    setIsQuickSaving(true);
    setQuickSaveError(null);

    try {
      const res = await fetch("/api/voice/contacts", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: quickAddName.trim(),
          phoneNumber: quickAddPhone.trim(),
          relationship: quickAddRelationship.trim() || null,
          preferredCallingMode: "android",
        }),
      });

      if (!res.ok) {
        const errData = await res.json();
        throw new Error(errData.error || "কন্টাক্ট সংরক্ষণ করা যায়নি");
      }

      // Notify contacts panel to live refresh
      if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent("voice-contacts-updated"));
      }

      // Trigger immediate call
      await handleDispatchCommand(`${quickAddPhone.trim()}`);
      speak(`${quickAddName.trim()} কন্টাক্ট সেভ করা হয়েছে এবং কল দেওয়া হচ্ছে...`);
      startTransition(() => {
        router.refresh();
      });
    } catch (err: unknown) {
      setQuickSaveError(err instanceof Error ? err.message : "সংরক্ষণ করতে ব্যর্থ হয়েছে");
    } finally {
      setIsQuickSaving(false);
    }
  };

  const handleTurn = useCallback(
    async (customerText: string) => {
      setTranscript((t) => [...t, { speaker: "customer", text: customerText }]);
      setState("ai_thinking");

      try {
        const res = await fetch("/api/voice/browser/turn", {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify({ callId: callIdRef.current, transcript: customerText }),
        });
        const data = await res.json();
        const reply = data.reply ?? "দুঃখিত, কোনো উত্তর পাওয়া যায়নি।";
        setTranscript((t) => [...t, { speaker: "ai", text: reply }]);
        setState("ai_speaking");
        speak(reply, () => {
          setState("connected");
          try {
            recognitionRef.current?.start?.();
          } catch {}
        });
      } catch {
        setErrorMessage("এআই এর সাথে সংযোগ বিচ্ছিন্ন হয়েছে। আবার চেষ্টা করুন।");
        setState("failed");
      }
    },
    [speak]
  );

  const startCall = useCallback(async () => {
    setErrorMessage(null);
    setTranscript([]);
    setState("connecting");

    try {
      const res = await fetch("/api/voice/browser/start", { method: "POST" });
      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data.error ?? "কল শুরু করা যায়নি।");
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
        setErrorMessage("এই ব্রাউজারে স্পিচ রিকগনিশন নেই।");
        setState("unsupported");
        return;
      }
      const recognition = new SpeechRecognitionCtor();
      recognition.continuous = false;
      recognition.interimResults = false;
      recognition.lang = "bn-BD";
      recognition.onstart = () => setState("user_speaking");
      recognition.onresult = (event: SpeechRecognitionResultLike) => {
        const said = event.results[0][0].transcript?.trim();
        if (!said) return;

        // Anti-echo filter: Discard if AI just said this phrase
        if (lastAiSpokenRef.current) {
          const normSaid = said.replace(/[\s\p{P}]/gu, "").toLowerCase();
          const normAi = lastAiSpokenRef.current.replace(/[\s\p{P}]/gu, "").toLowerCase();
          if (normSaid.length > 2 && (normAi.includes(normSaid) || normSaid.includes(normAi))) {
            try {
              recognition.start();
            } catch {}
            return;
          }
        }

        handleTurn(said);
      };
      recognition.onerror = () => {
        setState("connected");
      };
      recognitionRef.current = recognition;

      setState("connected");
      setTranscript([{ speaker: "ai", text: data.greeting }]);
      speak(data.greeting, () => {
        try {
          recognition.start();
        } catch {}
      });
    } catch {
      setErrorMessage("মাইক্রোফোন বা নেটওয়ার্ক সমস্যা।");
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

  return (
    <div className="space-y-4">
      {/* Top Mode Tabs */}
      <div className="flex items-center gap-2 p-1 rounded-xl bg-neutral-100 dark:bg-neutral-800 w-fit">
        <button
          onClick={() => setActiveTab("dispatcher")}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
            activeTab === "dispatcher"
              ? "bg-white dark:bg-neutral-900 text-blue-600 dark:text-blue-400 shadow-xs"
              : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
          }`}
        >
          <span>🎙️</span>
          <span>ভয়েস ডিসপ্যাচার (&ldquo;রাকিব ভাইকে কল দাও&rdquo;)</span>
        </button>

        <button
          onClick={() => setActiveTab("browser_test")}
          className={`flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg transition ${
            activeTab === "browser_test"
              ? "bg-white dark:bg-neutral-900 text-purple-600 dark:text-purple-400 shadow-xs"
              : "text-neutral-600 dark:text-neutral-400 hover:text-neutral-900 dark:hover:text-neutral-100"
          }`}
        >
          <span>🤖</span>
          <span>ব্রাউজার টেস্ট ইউজার (Browser Voice Live)</span>
        </button>
      </div>

      {/* ──────────────── TAB 1: VOICE DISPATCHER ──────────────── */}
      {activeTab === "dispatcher" && (
        <div className="space-y-4 rounded-xl border border-blue-100 dark:border-blue-950/60 bg-blue-50/20 dark:bg-blue-950/10 p-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h4 className="text-xs font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-1.5">
                <span>⚡</span>
                <span>স্বয়ংক্রিয় কল ডিসপ্যাচার (Voice & Text Dispatcher)</span>
              </h4>
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5">
                মাইকে মুখে বলুন বা টাইপ করুন: <strong className="text-blue-600 dark:text-blue-400">&ldquo;রাকিব ভাইকে কল দাও&rdquo;</strong> — এআই সরাসরি কন্টাক্ট থেকে নম্বর বের করে আপনার অ্যান্ড্রয়েড ফোন দিয়ে কল শুরু করবে।
              </p>
            </div>

            {/* Voice Mic Button */}
            <button
              onClick={isListeningForCommand ? stopVoiceCommandListening : startVoiceCommandListening}
              className={`relative inline-flex items-center justify-center gap-2 px-4 py-2 text-xs font-bold rounded-xl transition cursor-pointer shrink-0 shadow-xs ${
                isListeningForCommand
                  ? "bg-red-600 text-white animate-pulse"
                  : "bg-gradient-to-r from-blue-600 to-indigo-600 hover:from-blue-700 hover:to-indigo-700 text-white"
              }`}
            >
              {isListeningForCommand ? (
                <>
                  <span className="w-2.5 h-2.5 rounded-full bg-white animate-ping" />
                  <span>শুনছি... বলুন</span>
                </>
              ) : (
                <>
                  <span>🎙️</span>
                  <span>মাইক্রোফোনে বলুন</span>
                </>
              )}
            </button>
          </div>

          {/* Quick Command Suggestions */}
          <div className="flex items-center gap-1.5 flex-wrap text-[11px]">
            <span className="text-neutral-400">উদাহরণ:</span>
            {[
              "রাকিব ভাইকে কল দাও",
              "মামাকে ফোন করো",
              "Call Rakib",
              "01712345678 এ কল দাও",
            ].map((example, i) => (
              <button
                key={i}
                type="button"
                onClick={() => {
                  setDispatcherInput(example);
                  handleDispatchCommand(example);
                }}
                className="px-2 py-0.5 rounded-md bg-white dark:bg-neutral-800 border border-neutral-200 dark:border-neutral-700 text-neutral-700 dark:text-neutral-300 hover:border-blue-400 hover:text-blue-600 dark:hover:text-blue-400 transition cursor-pointer"
              >
                &ldquo;{example}&rdquo;
              </button>
            ))}
          </div>

          {/* Text Command Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleDispatchCommand(dispatcherInput);
            }}
            className="flex items-center gap-2"
          >
            <input
              type="text"
              value={dispatcherInput}
              onChange={(e) => setDispatcherInput(e.target.value)}
              placeholder='লিখুন: "রাকিব ভাইকে কল দাও" বা "017XXXXXXXX এ কল দাও"...'
              className="flex-1 px-3 py-2 text-xs rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100 placeholder-neutral-400 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
            <button
              type="submit"
              disabled={isDispatching || !dispatcherInput.trim()}
              className="px-4 py-2 text-xs font-semibold rounded-xl bg-neutral-900 dark:bg-neutral-100 hover:bg-neutral-800 dark:hover:bg-neutral-200 disabled:opacity-50 text-white dark:text-neutral-900 transition cursor-pointer shrink-0"
            >
              {isDispatching ? "প্রক্রিয়াকরণ হচ্ছে..." : "কল করুন"}
            </button>
          </form>

          {/* Dispatcher Results & Feedback */}
          {dispatcherResult && (
            <div className="pt-2 animate-in fade-in duration-150">
              {dispatcherResult.status === "scheduled" && (
                <div className="p-3 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 border border-emerald-200 dark:border-emerald-800 text-emerald-900 dark:text-emerald-200 text-xs space-y-2">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold">
                      <span className="text-base">📞</span>
                      <span>কল সফলভাবে ডায়াল করা হয়েছে!</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-100 dark:bg-emerald-900/60 text-emerald-800 dark:text-emerald-300 font-semibold">
                      Android Gateway Active
                    </span>
                  </div>
                  <p>{dispatcherResult.message}</p>
                  {dispatcherResult.contact && (
                    <div className="text-[11px] opacity-90">
                      লক্ষ্য: <strong>{dispatcherResult.contact.name}</strong> ({dispatcherResult.contact.phoneNumber})
                    </div>
                  )}
                </div>
              )}

              {dispatcherResult.status === "ambiguous" && (
                <div className="p-3.5 rounded-xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800 text-amber-900 dark:text-amber-200 text-xs space-y-2.5">
                  <div className="flex items-center gap-2 font-bold">
                    <span className="text-base">❓</span>
                    <span>কোন {dispatcherResult.targetName || "কাকে"} কল দিতে চান?</span>
                  </div>
                  <p className="text-[11px] opacity-90">
                    একাধিক কন্টাক্ট মিলেছে। নির্দিষ্ট কন্টাক্টটিতে ক্লিক করে সরাসরি ডায়াল করুন:
                  </p>
                  <div className="flex items-center gap-2 flex-wrap pt-1">
                    {dispatcherResult.matches?.map((m) => (
                      <button
                        key={m.id}
                        onClick={() => handleSelectAmbiguousMatch(m)}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-xl bg-white dark:bg-neutral-800 border border-amber-300 dark:border-amber-700 text-neutral-900 dark:text-neutral-100 hover:bg-amber-100 dark:hover:bg-amber-900/50 hover:border-amber-400 active:scale-95 text-xs font-bold transition shadow-xs cursor-pointer"
                      >
                        <span className="text-emerald-600">📞</span>
                        <span>{m.name}</span>
                        <span className="font-mono text-neutral-500 dark:text-neutral-400">({m.phoneNumber})</span>
                        {m.relationship && (
                          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-100 dark:bg-amber-900/60 text-amber-800 dark:text-amber-300 font-semibold">
                            {m.relationship}
                          </span>
                        )}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {dispatcherResult.status === "not_found" && (
                <div className="p-3.5 rounded-xl bg-neutral-50 dark:bg-neutral-850 border border-neutral-200 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200 text-xs space-y-3">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2 font-bold text-neutral-900 dark:text-neutral-100">
                      <span className="text-base">🔍</span>
                      <span>কন্টাক্ট খুঁজে পাওয়া যায়নি</span>
                    </div>
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-neutral-200 dark:bg-neutral-700 text-neutral-600 dark:text-neutral-300 font-medium">
                      Quick Add
                    </span>
                  </div>
                  <p className="text-[11px] text-neutral-600 dark:text-neutral-400">
                    &ldquo;{dispatcherResult.targetName}&rdquo; নামে কোনো কন্টাক্ট সেভ করা নেই। আপনি এখনই নিচের বক্সে ফোন নম্বরটি দিয়ে সেভ ও সরাসরি কল করতে পারেন:
                  </p>

                  {/* Inline Quick Add Contact Form */}
                  <form
                    onSubmit={handleQuickSaveAndCall}
                    className="p-3 rounded-xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-700 space-y-2.5 shadow-xs"
                  >
                    <div className="flex items-center gap-1.5 font-bold text-neutral-900 dark:text-neutral-100">
                      <span>⚡</span>
                      <span>দ্রুত নম্বর যোগ করে কল দিন</span>
                    </div>

                    {quickSaveError && (
                      <p className="text-[11px] text-red-600 dark:text-red-400 bg-red-50 dark:bg-red-950/40 p-1.5 rounded-lg border border-red-200 dark:border-red-900">
                        {quickSaveError}
                      </p>
                    )}

                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                      <div>
                        <label className="block text-[10px] font-semibold text-neutral-500 mb-0.5">
                          নাম *
                        </label>
                        <input
                          type="text"
                          required
                          value={quickAddName}
                          onChange={(e) => setQuickAddName(e.target.value)}
                          placeholder="নাম"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-neutral-500 mb-0.5">
                          ফোন নম্বর *
                        </label>
                        <input
                          type="text"
                          required
                          value={quickAddPhone}
                          onChange={(e) => setQuickAddPhone(e.target.value)}
                          placeholder="01XXXXXXXXX"
                          className="w-full px-2.5 py-1.5 text-xs font-mono rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                        />
                      </div>
                      <div>
                        <label className="block text-[10px] font-semibold text-neutral-500 mb-0.5">
                          সম্পর্ক (ঐচ্ছিক)
                        </label>
                        <input
                          type="text"
                          value={quickAddRelationship}
                          onChange={(e) => setQuickAddRelationship(e.target.value)}
                          placeholder="যেমন: ভাই, বন্ধু"
                          className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                        />
                      </div>
                    </div>

                    <div className="flex items-center justify-end gap-2 pt-1">
                      <button
                        type="submit"
                        disabled={isQuickSaving || !quickAddPhone.trim()}
                        className="inline-flex items-center gap-1.5 px-4 py-1.5 text-xs font-bold text-white bg-emerald-600 hover:bg-emerald-700 active:scale-95 disabled:opacity-50 rounded-xl transition cursor-pointer shadow-xs"
                      >
                        {isQuickSaving ? (
                          <>
                            <span className="animate-spin inline-block">⏳</span>
                            <span>সেভ ও কল করা হচ্ছে...</span>
                          </>
                        ) : (
                          <>
                            <span>💾</span>
                            <span>সেভ করে সরাসরি কল দিন</span>
                          </>
                        )}
                      </button>
                    </div>
                  </form>
                </div>
              )}

              {dispatcherResult.status === "unrecognized" && (
                <div className="p-3 rounded-xl bg-red-50 dark:bg-red-950/40 border border-red-200 dark:border-red-800 text-red-800 dark:text-red-300 text-xs">
                  <span>{dispatcherResult.message}</span>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ──────────────── TAB 2: BROWSER VOICE TESTER ──────────────── */}
      {activeTab === "browser_test" && (
        <div className="space-y-4">
          {state === "unsupported" ? (
            <div className="rounded-lg bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-900 text-amber-800 dark:text-amber-300 text-sm px-4 py-3">
              {t("voice_unsupported")}
            </div>
          ) : (
            <>
              <div className="flex items-center gap-3">
                {state === "idle" || state === "completed" || state === "failed" ? (
                  <button
                    onClick={startCall}
                    className="rounded-lg bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 text-sm font-medium px-4 py-2 cursor-pointer"
                  >
                    {t("voice_start")}
                  </button>
                ) : (
                  <button
                    onClick={() => endCall("completed")}
                    className="rounded-lg bg-red-600 text-white text-sm font-medium px-4 py-2 cursor-pointer"
                  >
                    {t("voice_end")}
                  </button>
                )}
                <StateBadge state={state} />
                {state !== "idle" && (
                  <span className="text-xs text-neutral-400 dark:text-neutral-500">
                    {durationSeconds}s
                  </span>
                )}
              </div>

              {errorMessage && <p className="text-sm text-red-600">{errorMessage}</p>}

              <div className="space-y-2 max-h-80 overflow-y-auto">
                {transcript.map((line, i) => (
                  <div
                    key={i}
                    className={`text-sm rounded-lg px-3 py-2 max-w-md ${
                      line.speaker === "ai"
                        ? "bg-neutral-100 dark:bg-neutral-800 text-neutral-900 dark:text-neutral-100"
                        : "bg-neutral-900 dark:bg-neutral-100 text-white dark:text-neutral-900 ml-auto"
                    }`}
                  >
                    {line.text}
                  </div>
                ))}
              </div>

              {/* Test Speech or Text Input Option */}
              {(state === "connected" ||
                state === "user_speaking" ||
                state === "ai_speaking") && (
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
            </>
          )}
        </div>
      )}
    </div>
  );
}

function StateBadge({ state }: { state: CallState }) {
  const labelMap: Record<CallState, string> = {
    idle: "Idle",
    connecting: "Connecting…",
    connected: "Listening…",
    user_speaking: "You're speaking",
    ai_thinking: "AI thinking…",
    ai_speaking: "AI speaking…",
    completed: "Call ended",
    failed: "Call failed",
    unsupported: "Unsupported",
  };
  const colorMap: Partial<Record<CallState, string>> = {
    connected: "bg-emerald-100 text-emerald-700",
    user_speaking: "bg-blue-100 text-blue-700",
    ai_speaking: "bg-purple-100 text-purple-700",
    ai_thinking: "bg-amber-100 text-amber-700",
    failed: "bg-red-100 text-red-700",
  };
  return (
    <span
      className={`text-xs px-2 py-1 rounded-full ${
        colorMap[state] ??
        "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"
      }`}
    >
      {labelMap[state]}
    </span>
  );
}
