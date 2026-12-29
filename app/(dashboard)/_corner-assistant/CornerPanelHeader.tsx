"use client";

import { GeminiLiveOrb, type LiveVoiceState } from "@/app/_components/GeminiLiveOrb";

interface CornerPanelHeaderProps {
  liveState: LiveVoiceState;
  micLevel: number;
  silentMode: boolean;
  fullLabel: string;
  handsFree: boolean;
  wakeOnlyMode: boolean;
  voiceReply: boolean;
  voiceGender: "male" | "female";
  isBn: boolean;
  onSwapSide: () => void;
  onHide: () => void;
  onMinimize: () => void;
  onToggleHandsFree: () => void;
  onToggleVoiceReply: () => void;
  onToggleVoiceGender: () => void;
  onKillSwitch: () => void;
}

export function CornerPanelHeader({
  liveState,
  micLevel,
  silentMode,
  fullLabel,
  handsFree,
  wakeOnlyMode,
  voiceReply,
  voiceGender,
  isBn,
  onSwapSide,
  onHide,
  onMinimize,
  onToggleHandsFree,
  onToggleVoiceReply,
  onToggleVoiceGender,
  onKillSwitch,
}: CornerPanelHeaderProps) {
  return (
    <>
      <div className="px-3.5 py-2.5 bg-slate-900 dark:bg-neutral-950 text-white flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <GeminiLiveOrb state={liveState} micLevel={micLevel} silentMode={silentMode} size="sm" />
          <div className="min-w-0">
            <p className="text-xs font-bold truncate">{isBn ? "AI ভাই • লাইভ" : "AI Live"}</p>
            <p className="text-[10px] text-slate-300 truncate">{fullLabel}</p>
          </div>
        </div>
        <div className="flex items-center gap-1 shrink-0">
          <button type="button" onClick={onSwapSide} title={isBn ? "অন্য কর্নারে নিন" : "Move corner"} className="w-7 h-7 rounded-lg hover:bg-white/15 text-[11px] flex items-center justify-center cursor-pointer">
            ⇄
          </button>
          <button type="button" onClick={onHide} title={isBn ? "স্ক্রিন থেকে লুকান (Alt+A)" : "Hide (Alt+A)"} className="px-2 h-7 rounded-lg hover:bg-white/15 text-[10px] font-semibold cursor-pointer">
            {isBn ? "লুকান" : "Hide"}
          </button>
          <button type="button" onClick={onMinimize} title={isBn ? "ছোট করুন" : "Minimize"} className="w-7 h-7 rounded-lg hover:bg-white/15 text-xs flex items-center justify-center cursor-pointer">
            —
          </button>
        </div>
      </div>

      <div className="px-3 py-2 border-b border-slate-100 dark:border-neutral-800 flex items-center gap-1.5 bg-slate-50 dark:bg-neutral-900">
        <button
          type="button"
          onClick={onToggleHandsFree}
          className={`flex-1 px-2 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
            handsFree
              ? "bg-emerald-600 text-white"
              : "bg-white dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-200 hover:border-emerald-500/50"
          }`}
        >
          {handsFree
            ? wakeOnlyMode ? (isBn ? '🟢 শুনছি ("ভাই শুনছো?")' : "🟢 Wake Mode ON") : isBn ? "🟢 লাইভ চলছে" : "🟢 Live ON"
            : isBn ? "🎙️ হ্যান্ডস-ফ্রি" : "🎙️ Hands-Free"}
        </button>
        <button
          type="button"
          onClick={onToggleVoiceReply}
          title={isBn ? "বন্ধ করলে মুখে উত্তর দেবে না, চুপচাপ শুধু কাজ করবে" : "Mute voice replies and work silently"}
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
          onClick={onToggleVoiceGender}
          title={isBn ? "ছেলে / মেয়ে ভয়েস বদলান" : "Switch Male / Female voice"}
          className="px-2 py-1.5 rounded-lg text-[11px] font-bold bg-white dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 text-slate-700 dark:text-neutral-200 hover:border-indigo-500/50 transition cursor-pointer shrink-0"
        >
          {voiceGender === "male" ? (isBn ? "♂️ ছেলে" : "♂️ Male") : isBn ? "♀️ মেয়ে" : "♀️ Female"}
        </button>
        <button
          type="button"
          onClick={onKillSwitch}
          title={isBn ? "সব কাজ ও কথা বন্ধ" : "Emergency Stop"}
          className="px-2 py-1.5 rounded-lg bg-red-600 hover:bg-red-500 text-white text-[11px] font-bold cursor-pointer"
        >
          STOP
        </button>
      </div>
    </>
  );
}
