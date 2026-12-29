"use client";

export type LiveVoiceState = "idle" | "listening" | "thinking" | "speaking";

export function resolveLiveVoiceState(params: {
  speaking: boolean;
  busy: boolean;
  listening: boolean;
  recordingAudio: boolean;
  handsFree?: boolean;
}): LiveVoiceState {
  if (params.speaking) return "speaking";
  if (params.busy) return "thinking";
  if (params.recordingAudio || params.listening || params.handsFree) return "listening";
  return "idle";
}

export function getLiveStateCopy(
  state: LiveVoiceState,
  silentMode: boolean,
  isBn: boolean
): { shortBadge: string; fullLabel: string; dotClass: string; badgeClass: string } {
  if (silentMode && state === "speaking") {
    return {
      shortBadge: isBn ? "সাইলেন্ট" : "Silent",
      fullLabel: isBn ? "🔇 শুধু কাজ" : "🔇 Work only",
      dotClass: "bg-amber-400",
      badgeClass:
        "bg-amber-100/95 text-amber-900 border-amber-300 dark:bg-amber-950/85 dark:text-amber-200 dark:border-amber-700",
    };
  }

  switch (state) {
    case "listening":
      return {
        shortBadge: isBn ? "শুনছি" : "Listening",
        fullLabel: isBn ? "শুনছি..." : "Listening...",
        dotClass: "bg-emerald-400 animate-pulse",
        badgeClass:
          "bg-emerald-50/95 text-emerald-800 border-emerald-300 dark:bg-emerald-950/85 dark:text-emerald-200 dark:border-emerald-700",
      };
    case "thinking":
      return {
        shortBadge: isBn ? "ভাবছি" : "Thinking",
        fullLabel: isBn ? "ভাবছি..." : "Thinking...",
        dotClass: "bg-amber-400 animate-ping",
        badgeClass:
          "bg-amber-50/95 text-amber-900 border-amber-300 dark:bg-amber-950/85 dark:text-amber-200 dark:border-amber-700",
      };
    case "speaking":
      return {
        shortBadge: isBn ? "বলছি" : "Speaking",
        fullLabel: isBn ? "AI বলছে..." : "AI speaking...",
        dotClass: "bg-violet-400 animate-pulse",
        badgeClass:
          "bg-violet-50/95 text-violet-900 border-violet-300 dark:bg-violet-950/85 dark:text-violet-200 dark:border-violet-700",
      };
    case "idle":
    default:
      return silentMode
        ? {
            shortBadge: isBn ? "সাইলেন্ট" : "Silent",
            fullLabel: isBn ? "বন্ধ আছে • 🔇 শুধু কাজ" : "Off • 🔇 Silent mode",
            dotClass: "bg-amber-400",
            badgeClass:
              "bg-amber-50/95 text-amber-900 border-amber-300 dark:bg-amber-950/85 dark:text-amber-200 dark:border-amber-700",
          }
        : {
            shortBadge: isBn ? "বন্ধ" : "Off",
            fullLabel: isBn ? "বন্ধ আছে • ক্লিক করে বলুন" : "Off • Tap to speak",
            dotClass: "bg-indigo-400/80 dark:bg-indigo-300/80",
            badgeClass:
              "bg-white/95 text-slate-700 border-slate-200 dark:bg-neutral-900/95 dark:text-neutral-200 dark:border-neutral-700",
          };
  }
}

export function LiveStatusBadge({
  state,
  silentMode,
  isBn,
  className = "",
}: {
  state: LiveVoiceState;
  silentMode: boolean;
  isBn: boolean;
  className?: string;
}) {
  const copy = getLiveStateCopy(state, silentMode, isBn);
  return (
    <span
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-bold shadow-sm backdrop-blur-sm ${copy.badgeClass} ${className}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${copy.dotClass}`} aria-hidden="true" />
      <span>{silentMode && state === "idle" ? (isBn ? "সাইলেন্ট" : "Silent") : copy.shortBadge}</span>
    </span>
  );
}

/**
 * Shared 4-state Gemini Live animated orb.
 * - idle: calm soft gray/indigo static orb (no motion)
 * - listening: bright emerald/cyan pulsing ring + live voice-reactive waveform bars
 * - thinking: rotating amber/blue glow ring
 * - speaking: smooth blue-violet sound wave animation (or clear muted badge when silent)
 */
export function GeminiLiveOrb({
  state,
  micLevel = 0,
  silentMode = false,
  size = "md",
  className = "",
}: {
  state: LiveVoiceState;
  micLevel?: number;
  silentMode?: boolean;
  size?: "sm" | "md" | "lg";
  className?: string;
}) {
  const dim = size === "sm" ? "w-7 h-7" : size === "lg" ? "w-16 h-16" : "w-12 h-12";
  const barWidth = size === "sm" ? "w-[2px]" : size === "lg" ? "w-1.5" : "w-1";
  const maxBarPx = size === "sm" ? 13 : size === "lg" ? 30 : 22;
  const minBarPx = size === "sm" ? 3 : size === "lg" ? 6 : 4;
  const scales = [0.55, 0.95, 1.0, 0.78, 0.5];

  const isSilentActive = silentMode && state === "speaking";

  return (
    <span
      className={`relative inline-flex items-center justify-center shrink-0 rounded-full select-none ${dim} ${className}`}
      aria-hidden="true"
    >
      {/* State-specific outer ring */}
      {state === "listening" && (
        <>
          <span className="absolute -inset-1 rounded-full bg-gradient-to-tr from-emerald-400/50 via-cyan-400/50 to-teal-400/40 animate-ping opacity-60" />
          <span className="absolute -inset-0.5 rounded-full ring-2 ring-emerald-400/80 dark:ring-cyan-400/80 shadow-[0_0_16px_rgba(16,185,129,0.55)]" />
        </>
      )}

      {state === "thinking" && (
        <span
          className="absolute -inset-1 rounded-full animate-spin"
          style={{
            background: "conic-gradient(from 0deg, #f59e0b, #3b82f6, #6366f1, transparent 70%, #f59e0b)",
            padding: "2px",
          }}
        >
          <span className="block w-full h-full rounded-full bg-white dark:bg-neutral-900" />
        </span>
      )}

      {state === "speaking" && !isSilentActive && (
        <span className="absolute -inset-1 rounded-full bg-gradient-to-tr from-blue-500/45 via-indigo-500/45 to-violet-500/45 blur-[2px] animate-pulse" />
      )}

      {/* Core Orb */}
      <span
        className={`relative w-full h-full rounded-full flex items-center justify-center transition-all duration-300 ${
          state === "listening"
            ? "bg-gradient-to-br from-emerald-500 via-teal-500 to-cyan-500 text-white shadow-inner"
            : state === "thinking"
              ? "bg-gradient-to-br from-amber-500 via-sky-500 to-blue-600 text-white"
              : state === "speaking" && !isSilentActive
                ? "bg-gradient-to-br from-blue-600 via-indigo-600 to-violet-600 text-white shadow-inner"
                : silentMode
                  ? "bg-gradient-to-br from-amber-200 to-amber-300 dark:from-amber-900/70 dark:to-amber-800/70 text-amber-900 dark:text-amber-100 border border-amber-400/70"
                  : "bg-gradient-to-br from-slate-200 via-indigo-100 to-slate-300 dark:from-neutral-700 dark:via-indigo-950 dark:to-neutral-800 text-slate-700 dark:text-indigo-200 border border-slate-300/80 dark:border-indigo-700/60"
        }`}
      >
        {state === "listening" && (
          <span className="inline-flex items-center justify-center gap-[2px]">
            {scales.map((scale, i) => {
              const hasRealAudio = micLevel > 2;
              const h = hasRealAudio
                ? Math.round(minBarPx + ((maxBarPx - minBarPx) * (Math.min(100, Math.max(8, micLevel)) / 100) * scale))
                : Math.round(minBarPx + (maxBarPx - minBarPx) * scale * 0.75);
              return (
                <span
                  key={i}
                  style={{
                    height: `${h}px`,
                    ...(hasRealAudio ? {} : { animationDelay: `${i * 120}ms` }),
                  }}
                  className={`${barWidth} rounded-full bg-white ${hasRealAudio ? "transition-all duration-75" : "gemini-wave-bar"}`}
                />
              );
            })}
          </span>
        )}

        {state === "thinking" && (
          <span className="inline-flex items-center gap-[3px]">
            {[0, 1, 2].map((i) => (
              <span
                key={i}
                style={{ animationDelay: `${i * 150}ms` }}
                className={`${size === "sm" ? "w-1 h-1" : "w-1.5 h-1.5"} rounded-full bg-white animate-bounce`}
              />
            ))}
          </span>
        )}

        {state === "speaking" && !isSilentActive && (
          <span className="inline-flex items-center justify-center gap-[2px]">
            {[0.4, 0.85, 1.0, 0.7, 0.45].map((scale, i) => (
              <span
                key={i}
                style={{
                  height: `${Math.round(minBarPx + (maxBarPx - minBarPx) * scale)}px`,
                  animationDelay: `${i * 110}ms`,
                }}
                className={`${barWidth} rounded-full bg-white gemini-wave-bar`}
              />
            ))}
          </span>
        )}

        {(state === "idle" || isSilentActive) &&
          (silentMode ? (
            <svg
              className={size === "sm" ? "w-3.5 h-3.5" : size === "lg" ? "w-7 h-7" : "w-5 h-5"}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2.2}
            >
              <path strokeLinecap="round" strokeLinejoin="round" d="M11 5L6 9H2v6h4l5 4V5zM23 9l-6 6M17 9l6 6" />
            </svg>
          ) : (
            <svg
              className={size === "sm" ? "w-3.5 h-3.5" : size === "lg" ? "w-7 h-7" : "w-5 h-5"}
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth={2}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 2a3 3 0 00-3 3v7a3 3 0 006 0V5a3 3 0 00-3-3zM19 10v2a7 7 0 01-14 0v-2M12 19v3M8 22h8"
              />
            </svg>
          ))}
      </span>
    </span>
  );
}
