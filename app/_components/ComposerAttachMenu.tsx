"use client";

import { useEffect, useId, useRef, useState } from "react";
import { MAX_COMPOSER_ATTACHMENTS } from "@/lib/ai/composer-attachments";

interface ComposerAttachMenuProps {
  disabled: boolean;
  attachmentCount: number;
  isBn: boolean;
  onSelectFiles: (files: File[]) => void;
  onPasteClipboard: () => void;
  onMenuOpened?: () => void;
}

/**
 * Native `<label>` + `<input className="sr-only">` attachment popover
 * so Desktop, Chrome, Android WebView & iOS Safari never drop the file-picker gesture.
 */
export function ComposerAttachMenu({
  disabled,
  attachmentCount,
  isBn,
  onSelectFiles,
  onPasteClipboard,
  onMenuOpened,
}: ComposerAttachMenuProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const menuWrapRef = useRef<HTMLDivElement | null>(null);
  const uid = useId();
  const imageInputId = `omnichat-img-${uid}`;
  const fileInputId = `omnichat-file-${uid}`;

  useEffect(() => {
    if (!menuOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (menuWrapRef.current && !menuWrapRef.current.contains(e.target as Node)) {
        setMenuOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setMenuOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen]);

  return (
    <div ref={menuWrapRef} className="relative shrink-0 z-20">
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          onMenuOpened?.();
          setMenuOpen((o) => !o);
        }}
        disabled={disabled || attachmentCount >= MAX_COMPOSER_ATTACHMENTS}
        title={
          isBn
            ? "ছবি, স্ক্রিনশট বা ফাইল দেখান (Ctrl+V পেস্টও চলবে)"
            : "Attach image, screenshot, or file (Ctrl+V also works)"
        }
        aria-label={isBn ? "ছবি বা ফাইল সংযুক্ত করুন" : "Attach image or file"}
        aria-expanded={menuOpen}
        className={`relative z-10 w-9 h-9 rounded-full flex items-center justify-center transition active:scale-95 select-none touch-manipulation cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
          menuOpen
            ? "bg-slate-900 text-white dark:bg-white dark:text-slate-900 rotate-45 shadow-md"
            : "bg-slate-100/80 dark:bg-neutral-800/80 text-slate-700 dark:text-neutral-200 hover:bg-slate-200 dark:hover:bg-neutral-700"
        }`}
      >
        <svg className="w-[19px] h-[19px] pointer-events-none" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.3} aria-hidden="true">
          <path strokeLinecap="round" strokeLinejoin="round" d="M12 5v14M5 12h14" />
        </svg>
      </button>

      {menuOpen && (
        <div
          role="menu"
          className="absolute bottom-11 left-0 z-50 w-60 max-w-[calc(100vw-48px)] rounded-2xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-900 shadow-2xl p-1.5 space-y-0.5"
        >
          <label
            htmlFor={imageInputId}
            role="menuitem"
            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-slate-800 dark:text-neutral-100 hover:bg-slate-100 dark:hover:bg-neutral-800 active:bg-slate-200 dark:active:bg-neutral-700 cursor-pointer transition touch-manipulation select-none"
          >
            <span className="text-base leading-none pointer-events-none">🖼️</span>
            <span className="pointer-events-none">{isBn ? "ছবি / স্ক্রিনশট আপলোড" : "Upload image / screenshot"}</span>
            <input
              id={imageInputId}
              type="file"
              accept="image/*"
              multiple
              className="sr-only"
              onChange={(e) => {
                const list = e.target.files ? Array.from(e.target.files) : [];
                e.target.value = "";
                setMenuOpen(false);
                onSelectFiles(list);
              }}
            />
          </label>

          <label
            htmlFor={fileInputId}
            role="menuitem"
            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-slate-800 dark:text-neutral-100 hover:bg-slate-100 dark:hover:bg-neutral-800 active:bg-slate-200 dark:active:bg-neutral-700 cursor-pointer transition touch-manipulation select-none"
          >
            <span className="text-base leading-none pointer-events-none">📄</span>
            <span className="pointer-events-none">{isBn ? "ফাইল / কোড সংযুক্ত করুন" : "Attach text / code file"}</span>
            <input
              id={fileInputId}
              type="file"
              accept=".txt,.md,.json,.csv,.js,.mjs,.ts,.tsx,.jsx,.py,.html,.css,.sql,.log,.xml,.yaml,.yml"
              multiple
              className="sr-only"
              onChange={(e) => {
                const list = e.target.files ? Array.from(e.target.files) : [];
                e.target.value = "";
                setMenuOpen(false);
                onSelectFiles(list);
              }}
            />
          </label>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setMenuOpen(false);
              onPasteClipboard();
            }}
            className="w-full flex items-center gap-2.5 rounded-xl px-3 py-2.5 text-left text-xs font-medium text-slate-800 dark:text-neutral-100 hover:bg-slate-100 dark:hover:bg-neutral-800 active:bg-slate-200 dark:active:bg-neutral-700 cursor-pointer transition touch-manipulation select-none"
          >
            <span className="text-base leading-none pointer-events-none">📋</span>
            <span className="pointer-events-none">{isBn ? "ক্লিপবোর্ড পেস্ট (Ctrl+V)" : "Paste from clipboard"}</span>
          </button>
        </div>
      )}
    </div>
  );
}
