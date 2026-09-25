"use client";

import { useState, useEffect, useRef, useCallback } from "react";

interface RingingCall {
  id: string;
  startedAt: string;
  status: string;
  source: string;
  transferredTo?: string | null;
}

/**
 * Universal In-Browser Sound Generator for Incoming Calls.
 * Uses Web Audio API oscillator synthesis so it works 100% offline and never fails.
 */
function playIncomingRingTone() {
  try {
    const AudioContextClass = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioContextClass) return;
    const ctx = new AudioContextClass();

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();
    const gain = ctx.createGain();

    osc1.type = "sine";
    osc1.frequency.setValueAtTime(440, ctx.currentTime); // A4
    osc1.frequency.setValueAtTime(480, ctx.currentTime + 0.1);

    osc2.type = "sine";
    osc2.frequency.setValueAtTime(520, ctx.currentTime);
    osc2.frequency.setValueAtTime(560, ctx.currentTime + 0.1);

    gain.gain.setValueAtTime(0.2, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.8);

    osc1.connect(gain);
    osc2.connect(gain);
    gain.connect(ctx.destination);

    osc1.start();
    osc2.start();
    osc1.stop(ctx.currentTime + 0.8);
    osc2.stop(ctx.currentTime + 0.8);
  } catch {
    // Audio context may require initial user gesture
  }
}

export default function LiveCallNotifier() {
  const [ringingCalls, setRingingCalls] = useState<RingingCall[]>([]);
  const [activeCallId, setActiveCallId] = useState<string | null>(null);
  const [isAnswering, setIsAnswering] = useState(false);
  const [isTalkingWithCustomer, setIsTalkingWithCustomer] = useState(false);
  const [callDuration, setCallDuration] = useState(0);
  const durationTimerRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const ringAudioIntervalRef = useRef<ReturnType<typeof setInterval> | null>(null);

  // Poll for incoming web calls waiting for human agent
  const checkIncomingCalls = useCallback(async () => {
    try {
      const res = await fetch("/api/inbox/live-calls");
      if (!res.ok) return;
      const data = await res.json();
      const calls: RingingCall[] = data.calls || [];
      setRingingCalls(calls);
    } catch {
      // Ignore network hiccup
    }
  }, []);

  useEffect(() => {
    const interval = setInterval(checkIncomingCalls, 3000);
    checkIncomingCalls();
    return () => clearInterval(interval);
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

      if (data.accepted) {
        setActiveCallId(callId);
        setIsTalkingWithCustomer(true);
        setCallDuration(0);
        setRingingCalls((prev) => prev.filter((c) => c.id !== callId));

        durationTimerRef.current = setInterval(() => {
          setCallDuration((d) => d + 1);
        }, 1000);
      } else {
        alert(data.message || "অন্য একজন প্রতিনিধি কলটি রিসিভ করেছেন।");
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
  const handleEndActiveCall = async () => {
    if (durationTimerRef.current) clearInterval(durationTimerRef.current);
    setIsTalkingWithCustomer(false);
    setActiveCallId(null);
  };

  const formatTimer = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins.toString().padStart(2, "0")}:${secs.toString().padStart(2, "0")}`;
  };

  return (
    <>
      {/* 1. Ringing Notification Cards (WhatsApp Call Alert) */}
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

      {/* 2. In-Call Live Human Bridge Modal */}
      {isTalkingWithCustomer && (
        <div className="fixed bottom-5 right-5 z-50 bg-neutral-900/95 border-2 border-emerald-500 rounded-2xl p-4 shadow-2xl backdrop-blur-md max-w-sm w-full text-white">
          <div className="flex items-center justify-between mb-3 border-b border-neutral-800 pb-2">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse"></span>
              <span className="text-xs font-bold text-emerald-400">লাইভ কাস্টমার কল সক্রিয়</span>
            </div>
            <span className="text-xs font-mono text-neutral-300 bg-neutral-800 px-2 py-0.5 rounded-md">
              {formatTimer(callDuration)}
            </span>
          </div>

          <div className="text-center py-3">
            <div className="w-16 h-16 rounded-full bg-emerald-900/50 border border-emerald-500 mx-auto flex items-center justify-center text-2xl mb-2 shadow-inner">
              👤
            </div>
            <p className="text-xs font-semibold text-neutral-100">ওয়েবসাইট ভিজিটর</p>
            <p className="text-[11px] text-neutral-400 mt-0.5">
              আপনি সরাসরি ব্রাউজার মাইক ও স্পিকার দিয়ে কথা বলছেন
            </p>
          </div>

          <div className="flex items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={handleEndActiveCall}
              className="px-4 py-2 bg-red-600 hover:bg-red-700 active:scale-95 text-white text-xs font-bold rounded-xl shadow-lg transition flex items-center gap-1.5 cursor-pointer"
            >
              📞 কল শেষ করুন
            </button>
          </div>
        </div>
      )}
    </>
  );
}
