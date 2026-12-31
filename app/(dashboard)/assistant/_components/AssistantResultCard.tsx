"use client";

import { SUB_AGENTS } from "@/lib/ai/hierarchical-agent";
import type { ComposerAttachment } from "@/lib/ai/composer-attachments";
import type { AssistantResponse } from "./types";

interface AssistantResultCardProps {
  result: AssistantResponse;
  sentAttachments: ComposerAttachment[];
  isBn: boolean;
}

/**
 * Antigravity-style Mission Timeline Card
 * Displays the structured plan -> delegated sub-agents -> tool outputs -> final reply
 * cleanly without clutter.
 */
export function AssistantResultCard({ result, sentAttachments, isBn }: AssistantResultCardProps) {
  const isError = Boolean(result.error);
  const steps: Array<{ label: string; detail: string; state: "done" | "warn" | "info" }> = [];

  for (const d of result.delegations) {
    const spec = SUB_AGENTS.find((a) => a.id === d.agentId);
    steps.push({
      label: (isBn ? spec?.titleBn : spec?.titleEn) || d.agentId,
      detail: d.reason,
      state: d.requiresApproval ? "warn" : "done",
    });
  }
  if (result.webSearch && result.webSearch.results.length > 0) {
    steps.push({
      label: isBn ? "লাইভ ওয়েব সার্চ" : "Live Web Search",
      detail: isBn
        ? `${result.webSearch.provider} থেকে ${result.webSearch.results.length}টি সোর্স পাওয়া গেছে`
        : `${result.webSearch.results.length} sources from ${result.webSearch.provider}`,
      state: "done",
    });
  }
  if (result.sandboxFiles && result.sandboxFiles.length > 0) {
    steps.push({
      label: isBn ? "Sandbox ফাইল চেক" : "Sandbox Inspection",
      detail: `${result.sandboxFiles.length} file(s)`,
      state: "done",
    });
  }

  return (
    <div
      className={`rounded-2xl border overflow-hidden ${
        isError
          ? "border-amber-500/35 bg-white dark:bg-neutral-900"
          : "border-emerald-500/35 bg-white dark:bg-neutral-900"
      }`}
    >
      {/* Mission Header Bar */}
      <div
        className={`px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 border-b ${
          isError
            ? "bg-amber-50/80 dark:bg-amber-950/35 border-amber-500/20"
            : "bg-slate-900 dark:bg-neutral-950 border-slate-800 text-white"
        }`}
      >
        <div className="flex items-center gap-2">
          <span
            className={`h-2 w-2 rounded-full ${
              result.requiresApproval
                ? "bg-amber-400 animate-pulse"
                : isError
                  ? "bg-amber-500"
                  : "bg-emerald-400"
            }`}
          />
          <p
            className={`text-xs font-bold tracking-wide ${
              isError ? "text-amber-900 dark:text-amber-200" : "text-white"
            }`}
          >
            {isError
              ? isBn ? "মিশন প্ল্যান (API Key প্রয়োজন)" : "Mission Plan (API Key Needed)"
              : isBn ? "Super Master মিশন রিপোর্ট" : "Super Master Mission Report"}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 text-[10px] font-semibold">
          {result.requiresApproval && (
            <span className="rounded-full bg-rose-500/20 text-rose-200 border border-rose-400/40 px-2.5 py-0.5">
              {isBn ? "অনুমোদন প্রয়োজন" : "Approval Required"}
            </span>
          )}
          {result.complexity && (
            <span className={`rounded-full px-2 py-0.5 border ${isError ? "border-amber-400/40 text-amber-800 dark:text-amber-200" : "border-white/20 text-slate-200"}`}>
              {result.complexity.toUpperCase()}
            </span>
          )}
          {result.routingMeta && (
            <span className="rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 font-mono text-emerald-300">
              {result.routingMeta.provider} • {result.routingMeta.tier}
            </span>
          )}
        </div>
      </div>

      <div className="p-4 space-y-4">
        {/* Attached Context Preview */}
        {sentAttachments.length > 0 && (
          <div className="flex flex-wrap gap-2">
            {sentAttachments.map((att) =>
              att.kind === "image" && att.dataUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  key={att.id}
                  src={att.dataUrl}
                  alt={att.name}
                  className="max-h-36 w-auto rounded-xl border border-slate-200 dark:border-neutral-700 object-cover"
                />
              ) : (
                <span
                  key={att.id}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 dark:bg-neutral-800 border border-slate-200 dark:border-neutral-700 px-2.5 py-1 text-xs text-slate-700 dark:text-neutral-200"
                >
                  {att.name}
                </span>
              )
            )}
          </div>
        )}

        {/* Antigravity-style Vertical Execution Steps Timeline */}
        {steps.length > 0 && (
          <div className="rounded-xl bg-slate-50 dark:bg-neutral-950/60 border border-slate-200/80 dark:border-neutral-800 p-3 space-y-2">
            <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-neutral-400">
              {isBn ? "কাজের ধাপ (Execution Timeline)" : "Execution Timeline"}
            </p>
            <ol className="space-y-2">
              {steps.map((s, idx) => (
                <li key={`${s.label}-${idx}`} className="flex items-start gap-2.5 text-xs">
                  <span
                    className={`mt-0.5 h-5 w-5 rounded-full flex items-center justify-center text-[10px] font-bold shrink-0 ${
                      s.state === "warn"
                        ? "bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/40"
                        : "bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40"
                    }`}
                  >
                    {idx + 1}
                  </span>
                  <div className="min-w-0">
                    <span className="font-bold text-slate-900 dark:text-white">{s.label}</span>
                    <span className="text-slate-500 dark:text-neutral-400"> — {s.detail}</span>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        )}

        {/* Final Reply Body */}
        <p className="text-sm whitespace-pre-wrap leading-relaxed text-slate-800 dark:text-neutral-100">
          {result.reply || result.message}
        </p>

        {/* Live Web Search Source Cards */}
        {result.webSearch && result.webSearch.results.length > 0 && (
          <div className="pt-2 border-t border-slate-200/70 dark:border-neutral-800/70 space-y-2">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
              {isBn ? `লাইভ ওয়েব সার্চ সোর্স (${result.webSearch.provider}):` : `Live web search sources (${result.webSearch.provider}):`}
            </p>
            <div className="grid sm:grid-cols-2 gap-2">
              {result.webSearch.results.map((item) => (
                <a
                  key={item.url}
                  href={item.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="rounded-xl bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 hover:border-emerald-500/40 p-2.5 text-xs transition block"
                >
                  <p className="font-bold text-slate-900 dark:text-white line-clamp-1">{item.title}</p>
                  <p className="text-[11px] text-slate-500 dark:text-neutral-400 line-clamp-2 mt-0.5">{item.snippet}</p>
                </a>
              ))}
            </div>
          </div>
        )}

        {/* Sandbox Files */}
        {result.sandboxFiles && result.sandboxFiles.length > 0 && (
          <div className="pt-2 border-t border-slate-200/70 dark:border-neutral-800/70 space-y-1.5">
            <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
              {isBn ? "Sandbox প্রজেক্ট ফাইল:" : "Sandbox project files:"}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {result.sandboxFiles.map((f) => (
                <span key={f.path} className="rounded-lg bg-slate-50 dark:bg-neutral-950 border border-slate-200 dark:border-neutral-800 px-2.5 py-1 font-mono text-[11px] text-slate-700 dark:text-neutral-300">
                  {f.path}
                </span>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
