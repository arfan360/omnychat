"use client";

import { useEffect, useRef, useState } from "react";
import {
  GeminiLiveOrb,
  LiveStatusBadge,
  type LiveVoiceState,
} from "@/app/_components/GeminiLiveOrb";
import { ComposerAttachMenu } from "@/app/_components/ComposerAttachMenu";
import { ComposerAttachmentStrip } from "@/app/_components/ComposerAttachmentStrip";
import {
  extractFilesFromDataTransfer,
  processComposerFiles,
  readClipboardAttachments,
  type ComposerAttachment,
} from "@/lib/ai/composer-attachments";

interface UnifiedVoiceComposerProps {
  value: string;
  onChange: (next: string) => void;
  onSubmit: () => void;
  isDictating: boolean;
  onToggleDictation: () => void;
  isLiveActive: boolean;
  onToggleLiveVoice: () => void;
  liveState: LiveVoiceState;
  micLevel?: number;
  silentMode: boolean;
  disabled?: boolean;
  liveDisabled?: boolean;
  placeholder: string;
  isBn: boolean;
  compact?: boolean;
  leftExtra?: React.ReactNode;
  attachments?: ComposerAttachment[];
  onAddAttachments?: (items: ComposerAttachment[]) => void;
  onRemoveAttachment?: (id: string) => void;
  onAttachmentError?: (msg: string | null) => void;
}

export function UnifiedVoiceComposer({
  value,
  onChange,
  onSubmit,
  isDictating,
  onToggleDictation,
  isLiveActive,
  onToggleLiveVoice,
  liveState,
  micLevel = 0,
  silentMode,
  disabled = false,
  liveDisabled = false,
  placeholder,
  isBn,
  compact = false,
  leftExtra,
  attachments = [],
  onAddAttachments,
  onRemoveAttachment,
  onAttachmentError,
}: UnifiedVoiceComposerProps) {
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const [dragging, setDragging] = useState(false);
  const [localError, setLocalError] = useState<string | null>(null);
  const [localHint, setLocalHint] = useState<string | null>(null);

  const hasText = value.trim().length > 0;
  const hasAttachments = attachments.length > 0;
  const showSendArrow = hasText || hasAttachments || isDictating;
  const canAttach = Boolean(onAddAttachments);

  const reportError = (msg: string | null) => {
    setLocalError(msg);
    if (msg) setLocalHint(null);
    onAttachmentError?.(msg);
  };

  useEffect(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, compact ? 96 : 160)}px`;
  }, [value, compact]);

  const handleIncomingFiles = async (files: File[]) => {
    if (!onAddAttachments || files.length === 0) return;
    reportError(null);
    setLocalHint(null);
    const res = await processComposerFiles(files, isBn, attachments.length);
    if (res.attachments.length > 0) onAddAttachments(res.attachments);
    if (res.error) reportError(res.error);
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLElement>) => {
    if (!canAttach) return;
    const files = extractFilesFromDataTransfer(e.clipboardData);
    if (files.length > 0) {
      e.preventDefault();
      void handleIncomingFiles(files);
    }
  };

  const handleClipboardButton = async () => {
    if (!onAddAttachments) return;
    reportError(null);
    setLocalHint(null);
    const res = await readClipboardAttachments(isBn, attachments.length);
    if (res.attachments.length > 0) onAddAttachments(res.attachments);
    if (res.pastedText) {
      onChange(value.trim() ? `${value}\n${res.pastedText}` : res.pastedText);
      textareaRef.current?.focus();
    }
    if (res.error) {
      textareaRef.current?.focus();
      setLocalHint(res.error);
    }
  };

  const borderCls = dragging
    ? "border-blue-500 ring-2 ring-blue-500/30 bg-blue-50/40 dark:bg-blue-950/20"
    : isDictating
      ? "border-rose-400 ring-2 ring-rose-500/20"
      : isLiveActive
        ? liveState === "thinking"
          ? "border-amber-400 ring-2 ring-amber-500/20"
          : liveState === "speaking" && !silentMode
            ? "border-violet-400 ring-2 ring-violet-500/20"
            : "border-emerald-400 ring-2 ring-emerald-500/20"
        : "border-slate-300 dark:border-neutral-700 focus-within:border-blue-500 focus-within:ring-2 focus-within:ring-blue-500/20";

  return (
    <div
      onPaste={handlePaste}
      onDragOver={(e) => {
        if (!canAttach) return;
        e.preventDefault();
        if (!dragging) setDragging(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node)) setDragging(false);
      }}
      onDrop={(e) => {
        if (!canAttach) return;
        e.preventDefault();
        setDragging(false);
        const files = extractFilesFromDataTransfer(e.dataTransfer);
        if (files.length > 0) void handleIncomingFiles(files);
      }}
      className={`relative rounded-2xl border bg-white dark:bg-neutral-900 shadow-sm transition-all ${borderCls} ${compact ? "px-3 py-2" : "px-4 py-3"}`}
    >
      <ComposerAttachmentStrip attachments={attachments} onRemove={onRemoveAttachment} isBn={isBn} />

      <textarea
        ref={textareaRef}
        rows={compact ? 1 : 2}
        value={value}
        onChange={(e) => {
          if (localError) reportError(null);
          if (localHint) setLocalHint(null);
          onChange(e.target.value);
        }}
        onPaste={handlePaste}
        onKeyDown={(e) => {
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            if (showSendArrow && !disabled) onSubmit();
          }
        }}
        placeholder={
          dragging
            ? isBn ? "ছবি বা ফাইলটি এখানে ছাড়ুন..." : "Drop image or file here..."
            : isDictating
              ? isBn ? "বলুন — আপনার কথা এখানে লেখা উঠছে..." : "Speak — transcribing into this box..."
              : hasAttachments
                ? isBn ? "এই ছবি/ফাইল নিয়ে কী জানতে চান লিখুন (অথবা সরাসরি → চাপুন)..." : "Ask about this attachment (or tap → directly)..."
                : placeholder
        }
        className={`w-full resize-none bg-transparent text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-neutral-500 focus:outline-none leading-relaxed ${
          compact ? "text-xs min-h-[26px] max-h-[96px]" : "text-sm min-h-[48px] max-h-[160px]"
        }`}
      />

      {localError && <p className="mt-1 text-[11px] font-medium text-rose-600 dark:text-rose-400">{localError}</p>}
      {localHint && !localError && <p className="mt-1 text-[11px] font-medium text-blue-600 dark:text-blue-400">{localHint}</p>}

      <div className="mt-1.5 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {canAttach && (
            <ComposerAttachMenu
              disabled={false}
              attachmentCount={attachments.length}
              isBn={isBn}
              onSelectFiles={(files) => void handleIncomingFiles(files)}
              onPasteClipboard={() => void handleClipboardButton()}
              onMenuOpened={() => setLocalHint(null)}
            />
          )}
          {leftExtra}
          {isLiveActive ? (
            <button
              type="button"
              onClick={onToggleLiveVoice}
              title={isBn ? "লাইভ বন্ধ করতে ক্লিক করুন" : "Click to stop live voice"}
              className="inline-flex items-center gap-1.5 cursor-pointer touch-manipulation"
            >
              <GeminiLiveOrb state={liveState} micLevel={micLevel} silentMode={silentMode} size="sm" />
              <LiveStatusBadge state={liveState} silentMode={silentMode} isBn={isBn} />
            </button>
          ) : (
            <LiveStatusBadge state={isDictating ? "listening" : liveState} silentMode={silentMode} isBn={isBn} />
          )}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 relative z-10">
          <button
            type="button"
            onClick={(e) => { e.stopPropagation(); onToggleDictation(); }}
            disabled={liveDisabled}
            title={isDictating ? (isBn ? "ডিক্টেশন বন্ধ করুন" : "Stop dictation") : (isBn ? "মুখে বলুন → লেখা উঠবে এই ঘরে" : "Dictate text into this box")}
            aria-label={isDictating ? (isBn ? "ডিক্টেশন বন্ধ করুন" : "Stop dictation") : (isBn ? "ভয়েস টাইপিং" : "Voice typing")}
            className={`w-10 h-10 rounded-full flex items-center justify-center transition active:scale-95 select-none touch-manipulation cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
              isDictating
                ? "bg-rose-500 hover:bg-rose-600 text-white shadow-md shadow-rose-500/30"
                : "text-slate-600 dark:text-neutral-300 hover:bg-slate-100 dark:hover:bg-neutral-800 hover:text-slate-900 dark:hover:text-white"
            }`}
          >
            {isDictating ? (
              <span className="inline-flex items-center gap-[2.5px] h-4 pointer-events-none" aria-hidden="true">
                {[0.55, 1.0, 0.7].map((s, i) => (
                  <span key={i} style={{ height: `${Math.round(14 * s)}px`, animationDelay: `${i * 120}ms` }} className="w-[2.5px] rounded-full bg-white gemini-wave-bar" />
                ))}
              </span>
            ) : (
              <svg className="w-[19px] h-[19px] pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 2a3 3 0 00-3 3v7a3 3 0 006 0V5a3 3 0 00-3-3zM19 10v2a7 7 0 01-14 0v-2M12 19v3M8 22h8" />
              </svg>
            )}
          </button>

          {showSendArrow ? (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onSubmit(); }}
              disabled={disabled || (!hasText && !hasAttachments && !isDictating)}
              title={isBn ? "মেসেজ পাঠান" : "Send message"}
              aria-label={isBn ? "মেসেজ পাঠান" : "Send message"}
              className="w-10 h-10 rounded-full bg-blue-600 hover:bg-blue-500 active:scale-95 disabled:opacity-45 text-white flex items-center justify-center shadow-md shadow-blue-600/25 transition select-none touch-manipulation cursor-pointer"
            >
              <svg className="w-[19px] h-[19px] pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.4} aria-hidden="true">
                <path strokeLinecap="round" strokeLinejoin="round" d="M5 12h14M13 6l6 6-6 6" />
              </svg>
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => { e.stopPropagation(); onToggleLiveVoice(); }}
              disabled={liveDisabled}
              title={isLiveActive ? (isBn ? "লাইভ কথোপকথন বন্ধ করুন" : "Stop live voice conversation") : (isBn ? "সরাসরি লাইভ ভয়েস কথোপকথন শুরু করুন" : "Start live voice conversation")}
              aria-label={isLiveActive ? (isBn ? "লাইভ বন্ধ করুন" : "Stop live voice") : (isBn ? "লাইভ কথা বলুন" : "Start live voice")}
              className={`w-10 h-10 rounded-full flex items-center justify-center transition active:scale-95 select-none touch-manipulation cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                isLiveActive
                  ? liveState === "thinking"
                    ? "bg-amber-500 hover:bg-amber-600 text-white shadow-md shadow-amber-500/30"
                    : liveState === "speaking" && !silentMode
                      ? "bg-violet-600 hover:bg-violet-500 text-white shadow-md shadow-violet-600/30"
                      : "bg-emerald-600 hover:bg-emerald-500 text-white shadow-md shadow-emerald-600/30"
                  : "bg-slate-100/80 dark:bg-neutral-800/80 text-slate-800 dark:text-neutral-100 hover:bg-slate-200 dark:hover:bg-neutral-700"
              }`}
            >
              {isLiveActive ? (
                <span className="w-3.5 h-3.5 rounded-xs bg-white pointer-events-none" aria-hidden="true" />
              ) : (
                <svg className="w-[21px] h-[21px] pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9} aria-hidden="true">
                  <path strokeLinecap="round" strokeLinejoin="round" d="M4 19c1.5-2.5 2.5-4.3 2.5-6.5V10a5.2 5.2 0 019.6-2.7l1.3 2.2c.3.5 0 1.2-.6 1.3l-.8.2v1.6c0 1.3-.9 2.3-2.2 2.4l-1.5.1v3.9" />
                  <path strokeLinecap="round" d="M18.2 9.4a3.2 3.2 0 010 4.6" />
                  <path strokeLinecap="round" d="M20.6 7.4a6.2 6.2 0 010 8.6" />
                </svg>
              )}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
