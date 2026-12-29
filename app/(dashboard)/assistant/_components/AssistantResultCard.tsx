"use client";

import { SUB_AGENTS } from "@/lib/ai/hierarchical-agent";
import type { ComposerAttachment } from "@/lib/ai/composer-attachments";
import type { AssistantResponse } from "./types";

interface AssistantResultCardProps {
  result: AssistantResponse;
  sentAttachments: ComposerAttachment[];
  isBn: boolean;
}

export function AssistantResultCard({ result, sentAttachments, isBn }: AssistantResultCardProps) {
  return (
    <div
      className={`rounded-2xl border p-4 space-y-3 ${
        result.error
          ? "border-amber-500/35 bg-amber-50/70 dark:bg-amber-950/25"
          : "border-emerald-500/35 bg-emerald-50/60 dark:bg-emerald-950/25"
      }`}
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold uppercase tracking-wider text-slate-700 dark:text-neutral-200">
          {result.error
            ? isBn ? "অর্কেস্ট্রেশন প্ল্যান (API Key বাকি)" : "Orchestration Plan (API Key Needed)"
            : isBn ? "Super Master উত্তর" : "Super Master Response"}
        </p>
        <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
          {result.requiresApproval && (
            <span className="rounded-full bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/25 px-2.5 py-0.5 font-semibold">
              {isBn ? "অনুমোদন প্রয়োজন" : "Approval Required"}
            </span>
          )}
          {result.routingMeta && (
            <span className="rounded-full bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-700 px-2.5 py-0.5 font-mono text-slate-600 dark:text-neutral-300">
              {result.routingMeta.provider} • {result.routingMeta.tier}
            </span>
          )}
        </div>
      </div>

      {sentAttachments.length > 0 && (
        <div className="flex flex-wrap gap-2 pb-1">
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
                className="inline-flex items-center gap-1.5 rounded-lg bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-700 px-2.5 py-1 text-xs text-slate-700 dark:text-neutral-200"
              >
                📄 {att.name}
              </span>
            )
          )}
        </div>
      )}

      <p className="text-sm whitespace-pre-wrap leading-relaxed text-slate-800 dark:text-neutral-100">
        {result.reply || result.message}
      </p>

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
                className="rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 hover:border-emerald-500/40 p-2.5 text-xs transition block"
              >
                <p className="font-bold text-slate-900 dark:text-white line-clamp-1">{item.title}</p>
                <p className="text-[11px] text-slate-500 dark:text-neutral-400 line-clamp-2 mt-0.5">{item.snippet}</p>
              </a>
            ))}
          </div>
        </div>
      )}

      {result.sandboxFiles && result.sandboxFiles.length > 0 && (
        <div className="pt-2 border-t border-slate-200/70 dark:border-neutral-800/70 space-y-1.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
            {isBn ? "Sandbox প্রজেক্ট ফাইল:" : "Sandbox project files:"}
          </p>
          <div className="flex flex-wrap gap-1.5">
            {result.sandboxFiles.map((f) => (
              <span key={f.path} className="rounded-lg bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 px-2.5 py-1 font-mono text-[11px] text-slate-700 dark:text-neutral-300">
                {f.path}
              </span>
            ))}
          </div>
        </div>
      )}

      {result.delegations.length > 0 && (
        <div className="pt-2 border-t border-slate-200/70 dark:border-neutral-800/70 space-y-1.5">
          <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">
            {isBn ? "নির্বাচিত সাব-এজেন্ট:" : "Assigned sub-agents:"}
          </p>
          <div className="flex flex-wrap gap-2">
            {result.delegations.map((d) => {
              const spec = SUB_AGENTS.find((a) => a.id === d.agentId);
              return (
                <div key={d.agentId} className="rounded-xl bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 px-3 py-1.5 text-xs">
                  <span className="font-bold text-slate-900 dark:text-white">{isBn ? spec?.titleBn : spec?.titleEn}</span>
                  <span className="text-slate-500 dark:text-neutral-400"> — {d.reason}</span>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
