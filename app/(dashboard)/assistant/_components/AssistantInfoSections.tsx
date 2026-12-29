"use client";

import Link from "next/link";
import { SUB_AGENTS, type SubAgentId } from "@/lib/ai/hierarchical-agent";
import { FALLBACK_CHAIN } from "@/lib/notifications/fallback-chain";

interface AssistantInfoSectionsProps {
  activeAgentIds: Set<SubAgentId>;
  configuredProviderCount: number;
  isBn: boolean;
}

export function AssistantInfoSections({
  activeAgentIds,
  configuredProviderCount,
  isBn,
}: AssistantInfoSectionsProps) {
  return (
    <>
      <section className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-base font-bold text-slate-900 dark:text-white">
            {isBn ? "৫টি স্পেশালাইজড সাব-এজেন্ট (সিঙ্গেল API শেয়ার্ড)" : "5 Specialized Sub-Agents (Single Shared API Key)"}
          </h2>
          <span className="text-xs text-slate-500 dark:text-neutral-400">
            {isBn ? `সক্রিয় BYOK Key: ${configuredProviderCount}` : `Configured BYOK Keys: ${configuredProviderCount}`}
          </span>
        </div>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3.5">
          {SUB_AGENTS.map((agent) => (
            <div
              key={agent.id}
              className={`rounded-2xl border p-4 transition ${
                activeAgentIds.has(agent.id)
                  ? "border-emerald-500 bg-emerald-50/70 dark:bg-emerald-950/30 shadow-sm"
                  : "border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900"
              }`}
            >
              <div className="flex items-center justify-between gap-2 mb-2">
                <span className="text-sm font-bold text-slate-900 dark:text-white">{isBn ? agent.titleBn : agent.titleEn}</span>
                <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-neutral-800 text-slate-600 dark:text-neutral-300">
                  {isBn ? agent.phaseBn : agent.phaseEn}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-neutral-400 leading-relaxed">{isBn ? agent.descBn : agent.descEn}</p>
              <div className="mt-3 flex items-center gap-2 text-[10px] font-semibold">
                <span className="rounded-md bg-cyan-500/10 text-cyan-700 dark:text-cyan-300 px-2 py-0.5">tier: {agent.complexity}</span>
                {agent.requiresApprovalForActions && (
                  <span className="rounded-md bg-amber-500/10 text-amber-800 dark:text-amber-300 px-2 py-0.5">
                    {isBn ? "অনুমোদন গেট" : "Approval gate"}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-base font-bold text-slate-900 dark:text-white">
          {isBn ? "৪-ধাপের স্মার্ট কল ও নোটিফিকেশন ফলব্যাক" : "4-Step Smart Call & Notification Fallback Chain"}
        </h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
          {FALLBACK_CHAIN.map((step) => (
            <div key={step.id} className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-lg bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold">{step.order}</span>
                <span className={`text-[10px] font-semibold px-2 py-0.5 rounded-full ${step.defaultEnabled ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-300" : "bg-slate-200 dark:bg-neutral-800 text-slate-600 dark:text-neutral-400"}`}>
                  {isBn ? step.costLabelBn : step.costLabelEn}
                </span>
              </div>
              <p className="text-xs font-bold text-slate-900 dark:text-white pt-1">{isBn ? step.titleBn : step.titleEn}</p>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 leading-relaxed">{isBn ? step.statusNoteBn : step.statusNoteEn}</p>
            </div>
          ))}
        </div>
      </section>
    </>
  );
}

interface AssistantTopBannersProps {
  hasWorkspaceApiKey: boolean;
  initialAllowAdminApi: boolean;
  initialUsedToday: number;
  initialDailyQuota: number;
  hasSystemEnvKey: boolean;
  installedHint: string | null;
  notifStatus: NotificationPermission | "unsupported";
  isBn: boolean;
  onInstallApp: () => void;
  onEnableNotifications: () => void;
}

export function AssistantTopBanners({
  hasWorkspaceApiKey,
  initialAllowAdminApi,
  initialUsedToday,
  initialDailyQuota,
  hasSystemEnvKey,
  installedHint,
  notifStatus,
  isBn,
  onInstallApp,
  onEnableNotifications,
}: AssistantTopBannersProps) {
  return (
    <>
      {!hasWorkspaceApiKey && !initialAllowAdminApi && (
        <div className="rounded-2xl border border-amber-500/35 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="text-sm text-amber-900 dark:text-amber-200 leading-relaxed">
            <p className="font-bold">{isBn ? "নিজস্ব API Key সেট করা নেই (allowAdminApi = OFF)" : "No personal API Key configured (allowAdminApi = OFF)"}</p>
            <p className="text-xs mt-0.5 text-amber-800 dark:text-amber-300">
              {isBn ? "Settings থেকে একটি API Key যোগ করুন — অথবা অ্যাডমিন প্যানেল থেকে allowAdminApi ON করুন।" : "Add a key under Settings or enable allowAdminApi in Admin Console."}
            </p>
          </div>
          <Link href="/settings" className="inline-flex items-center justify-center whitespace-nowrap rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold px-4 py-2.5 shadow-xs transition shrink-0">
            {isBn ? "API Key যোগ করুন" : "Add API Key"}
          </Link>
        </div>
      )}

      {!hasWorkspaceApiKey && initialAllowAdminApi && (
        <div className="rounded-2xl border border-emerald-500/30 bg-emerald-50/70 dark:bg-emerald-950/25 p-4 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900 dark:text-emerald-200">
          <span className="font-semibold">
            {isBn ? `✅ অ্যাডমিন API অনুমোদিত • আজকের ব্যবহার: ${initialUsedToday}/${initialDailyQuota}` : `✅ Admin API enabled • Used today: ${initialUsedToday}/${initialDailyQuota}`}
          </span>
          {!hasSystemEnvKey && <span className="text-amber-700 dark:text-amber-300 font-medium">{isBn ? "নোট: সার্ভারে System API Key সেট নেই" : "Note: No server system API key set"}</span>}
        </div>
      )}

      <div className="grid sm:grid-cols-2 gap-4">
        <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white">{isBn ? "মোবাইল অ্যাপ (PWA)" : "Install Mobile App (PWA)"}</p>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">{installedHint ?? (isBn ? "Android হোম স্ক্রিনে ইনস্টল করুন" : "Install on Android home screen")}</p>
          </div>
          <button type="button" onClick={onInstallApp} className="rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold px-3.5 py-2 whitespace-nowrap shrink-0 cursor-pointer transition">
            {isBn ? "ইনস্টল করুন" : "Install"}
          </button>
        </div>
        <div className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="text-sm font-bold text-slate-900 dark:text-white">{isBn ? "পুশ নোটিফিকেশন" : "Push Notifications"}</p>
            <p className="text-xs text-slate-500 dark:text-neutral-400 mt-0.5">
              {notifStatus === "granted" ? (isBn ? "চালু আছে" : "Enabled") : notifStatus === "denied" ? (isBn ? "ব্রাউজারে ব্লক করা" : "Blocked") : notifStatus === "unsupported" ? (isBn ? "সাপোর্টেড নয়" : "Unsupported") : isBn ? "অনুমোদন অ্যালার্টের জন্য চালু করুন" : "Enable for approval alerts"}
            </p>
          </div>
          <button type="button" onClick={onEnableNotifications} disabled={notifStatus === "granted" || notifStatus === "unsupported"} className="rounded-xl border border-slate-300 dark:border-neutral-700 bg-slate-50 dark:bg-neutral-800 disabled:opacity-50 text-slate-800 dark:text-neutral-100 text-xs font-semibold px-3.5 py-2 whitespace-nowrap shrink-0 cursor-pointer transition">
            {notifStatus === "granted" ? (isBn ? "চালু ✓" : "On ✓") : isBn ? "চালু করুন" : "Enable"}
          </button>
        </div>
      </div>
    </>
  );
}
