"use client";

import type { ComposerAttachment } from "@/lib/ai/composer-attachments";

interface ComposerAttachmentStripProps {
  attachments: ComposerAttachment[];
  onRemove?: (id: string) => void;
  isBn: boolean;
}

export function ComposerAttachmentStrip({
  attachments,
  onRemove,
  isBn,
}: ComposerAttachmentStripProps) {
  if (attachments.length === 0) return null;

  return (
    <div className="mb-2 flex flex-wrap gap-2">
      {attachments.map((att) => (
        <div
          key={att.id}
          className="relative group inline-flex items-center gap-2 rounded-xl border border-slate-200 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 p-1.5 pr-7 max-w-[200px]"
        >
          {att.kind === "image" && att.dataUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={att.dataUrl}
              alt={att.name}
              className="w-10 h-10 rounded-lg object-cover border border-slate-200 dark:border-neutral-700 shrink-0"
            />
          ) : (
            <span className="w-8 h-8 rounded-lg bg-blue-500/15 text-blue-700 dark:text-blue-300 flex items-center justify-center text-sm shrink-0">
              📄
            </span>
          )}
          <div className="min-w-0">
            <p className="text-[11px] font-semibold text-slate-800 dark:text-neutral-100 truncate">
              {att.name}
            </p>
            {att.sizeLabel && (
              <p className="text-[10px] text-slate-500 dark:text-neutral-400">{att.sizeLabel}</p>
            )}
          </div>
          {onRemove && (
            <button
              type="button"
              onClick={() => onRemove(att.id)}
              aria-label={isBn ? "বাদ দিন" : "Remove"}
              className="absolute top-1 right-1 w-5 h-5 rounded-full bg-slate-800/80 hover:bg-rose-600 text-white text-[11px] leading-none flex items-center justify-center cursor-pointer transition touch-manipulation"
            >
              ×
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
