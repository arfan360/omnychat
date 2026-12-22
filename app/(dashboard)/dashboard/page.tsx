import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { conversations, channels } from "@/db/schema.channels";
import { aiCalls } from "@/db/schema.voice";
import { knowledgeItems } from "@/db/schema.ai";
import { broadcastCampaigns } from "@/db/schema.broadcast";
import { aiProviderKeys } from "@/db/schema.ai";
import { getWorkspaceMeteringSummary } from "@/lib/billing/metering";
import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { WidgetCopyCard } from "./WidgetCopyCard";

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const workspace = context.activeWorkspace;

  // Counts & live token/key status
  const [convs, callList, kItems, campaigns, channelList, activeKeys, metering] = await Promise.all([
    db.select({ id: conversations.id }).from(conversations).where(eq(conversations.workspaceId, workspace.id)),
    db.select({ id: aiCalls.id }).from(aiCalls).where(eq(aiCalls.workspaceId, workspace.id)),
    db.select({ id: knowledgeItems.id }).from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspace.id)),
    db.select({ id: broadcastCampaigns.id }).from(broadcastCampaigns).where(eq(broadcastCampaigns.workspaceId, workspace.id)),
    db.select({ id: channels.id, channelType: channels.channelType, displayName: channels.displayName, status: channels.status }).from(channels).where(eq(channels.workspaceId, workspace.id)),
    db.select({ id: aiProviderKeys.id }).from(aiProviderKeys).where(and(eq(aiProviderKeys.workspaceId, workspace.id), eq(aiProviderKeys.isActive, true))),
    getWorkspaceMeteringSummary(workspace.id),
  ]);

  const tokenOn = Boolean(metering.wallet.effectiveTokenEnabled ?? metering.config.tokenSystemEnabled);
  const tokenCost = Math.max(1, metering.wallet.effectiveTokensPerMessage ?? metering.config.tokensPerMessage ?? 1);
  const tokenBalance = metering.wallet.tokenBalance ?? 0;
  const tokenExhausted = tokenOn && (Boolean(metering.wallet.tokenPaused) || tokenBalance < tokenCost);
  const tokenLow = tokenOn && !tokenExhausted && tokenBalance < tokenCost * 10;

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6">
      {/* Welcome Banner */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-gradient-to-br from-white via-neutral-50 to-blue-50/40 dark:from-neutral-900 dark:via-neutral-900 dark:to-blue-950/20 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-neutral-800 text-slate-700 dark:text-neutral-200 flex items-center justify-center shrink-0">
              <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4" /></svg>
            </div>
            <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-neutral-100 tracking-tight">
              {workspace.name}
            </h1>
            <span className="px-2.5 py-0.5 rounded-full text-[11px] font-semibold bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300 capitalize">
              {workspace.role}
            </span>
          </div>
          <p className="text-xs md:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
            সেন্ট্রাল অমনিচ্যাট এআই প্ল্যাটফর্ম — গ্রাহক যোগাযোগ, ভয়েস কল ও বাল্ক মেসেজ হাব।
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Link
            href="/automatic"
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white shadow-xs transition inline-flex items-center gap-1.5"
          >
            <span>⚡ অটোমেটিক</span>
          </Link>
          <Link
            href="/command-agent"
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 shadow-xs transition inline-flex items-center gap-1.5"
          >
            <span>🤖 কমান্ড এজেন্ট</span>
          </Link>
          <Link
            href="/permissions"
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-slate-50 dark:hover:bg-neutral-700 text-slate-800 dark:text-neutral-200 transition inline-flex items-center gap-1.5"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z" /></svg>
            <span>প্ল্যাটফর্ম অনুমতি</span>
          </Link>
          <Link
            href="/voice"
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition inline-flex items-center gap-1.5"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M19 11a7 7 0 01-7 7m0 0a7 7 0 01-7-7m7 7v4m0 0H8m4 0h4m-4-8a3 3 0 01-3-3V5a3 3 0 116 0v6a3 3 0 01-3 3z" /></svg>
            <span>টেস্ট AI কল</span>
          </Link>
          <Link
            href="/broadcast"
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-slate-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-slate-50 dark:hover:bg-neutral-700 text-slate-800 dark:text-neutral-200 transition inline-flex items-center gap-1.5"
          >
            <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" /></svg>
            <span>বাল্ক মেসেজ</span>
          </Link>
        </div>
      </div>

      {/* Live Self-Service API Key Prompt (No Vercel needed!) */}
      {activeKeys.length === 0 && (
        <div className="rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30 p-4 flex flex-wrap items-center justify-between gap-3">
          <div className="text-xs text-amber-900 dark:text-amber-200">
            <p className="font-bold">🔑 আপনার নিজের AI API Key এখনো যুক্ত করা হয়নি</p>
            <p className="mt-0.5 opacity-90">
              Vercel বা সার্ভারে যাওয়ার কোনো দরকার নেই — সরাসরি Settings পাতা থেকেই Gemini, OpenAI, Groq বা OpenRouter কী ১ বক্সে পেস্ট করলেই অটোমেটিক চালু হয়ে যাবে।
            </p>
          </div>
          <Link
            href="/settings"
            className="px-4 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 transition"
          >
            🔑 এখনই API কী যোগ করুন →
          </Link>
        </div>
      )}

      {/* Live Token Balance / Wallet Status Card */}
      {tokenOn ? (
        <Link
          href="/billing"
          className={`block rounded-2xl border p-4 transition shadow-xs ${
            tokenExhausted
              ? "border-rose-300 dark:border-rose-800 bg-rose-50 dark:bg-rose-950/40"
              : tokenLow
              ? "border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/30"
              : "border-indigo-200 dark:border-indigo-900 bg-indigo-50/50 dark:bg-indigo-950/20 hover:border-indigo-400"
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-xs font-semibold text-slate-600 dark:text-neutral-300 flex items-center gap-2">
                <span>🎟️ AI টোকেন ব্যালেন্স</span>
                {tokenExhausted && (
                  <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                    অটো-বন্ধ — রিচার্জ করুন
                  </span>
                )}
                {tokenLow && (
                  <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-bold">
                    প্রায় শেষ
                  </span>
                )}
              </p>
              <p
                className={`text-2xl font-extrabold font-mono mt-1 ${
                  tokenExhausted
                    ? "text-rose-700 dark:text-rose-300"
                    : tokenLow
                    ? "text-amber-700 dark:text-amber-300"
                    : "text-indigo-700 dark:text-indigo-300"
                }`}
              >
                {tokenBalance.toLocaleString("en-US")} টোকেন
              </p>
              <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">
                প্রতি মেসেজে {tokenCost} টোকেন · ব্যবহৃত: {(metering.wallet.totalTokensUsed ?? 0).toLocaleString("en-US")} · আরও ≈ {Math.floor(tokenBalance / tokenCost)}টি মেসেজ
              </p>
            </div>
            <span className="px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-bold shrink-0">
              {tokenExhausted ? "💰 রিচার্জ অনুরোধ পাঠান →" : "বিলিং ও রিচার্জ →"}
            </span>
          </div>
        </Link>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <Link
            href="/billing"
            className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:border-emerald-400 p-4 flex items-center justify-between transition"
          >
            <div>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">💰 ওয়ালেট ব্যালেন্স</p>
              <p className="text-lg font-extrabold font-mono text-emerald-700 dark:text-emerald-400">
                ৳{Number(metering.wallet.balanceBdt ?? 0).toFixed(2)}
              </p>
            </div>
            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">রিচার্জ →</span>
          </Link>
          <Link
            href="/settings"
            className="rounded-2xl border border-slate-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 hover:border-blue-400 p-4 flex items-center justify-between transition"
          >
            <div>
              <p className="text-[11px] font-semibold text-slate-500 dark:text-neutral-400">🔑 সংযুক্ত AI API Key</p>
              <p className="text-lg font-extrabold font-mono text-slate-900 dark:text-white">
                {activeKeys.length}টি সক্রিয়
              </p>
            </div>
            <span className="text-xs font-semibold text-blue-600 dark:text-blue-400">ম্যানেজ করুন →</span>
          </Link>
        </div>
      )}

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
        <Link href="/inbox" className="group bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 hover:border-blue-300 dark:hover:border-blue-700 rounded-2xl p-5 shadow-xs transition">
          <div className="w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/60 text-blue-600 dark:text-blue-400 flex items-center justify-center">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M8 10h.01M12 10h.01M16 10h.01M9 16H5a2 2 0 01-2-2V6a2 2 0 012-2h14a2 2 0 012 2v8a2 2 0 01-2 2h-5l-5 5v-5z" /></svg>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-neutral-100 mt-3">{convs.length}</p>
          <p className="text-xs text-slate-500 dark:text-neutral-400 font-medium mt-0.5">ইনবক্স চ্যাট</p>
        </Link>

        <Link href="/voice" className="group bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 hover:border-emerald-300 dark:hover:border-emerald-700 rounded-2xl p-5 shadow-xs transition">
          <div className="w-9 h-9 rounded-xl bg-emerald-50 dark:bg-emerald-950/60 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M3 5a2 2 0 012-2h3.28a1 1 0 01.948.684l1.498 4.493a1 1 0 01-.502 1.21l-2.257 1.13a11.042 11.042 0 005.516 5.516l1.13-2.257a1 1 0 011.21-.502l4.493 1.498a1 1 0 01.684.949V19a2 2 0 01-2 2h-1C9.716 21 3 14.284 3 6V5z" /></svg>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-neutral-100 mt-3">{callList.length}</p>
          <p className="text-xs text-slate-500 dark:text-neutral-400 font-medium mt-0.5">AI ভয়েস কল</p>
        </Link>

        <Link href="/broadcast" className="group bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 hover:border-indigo-300 dark:hover:border-indigo-700 rounded-2xl p-5 shadow-xs transition">
          <div className="w-9 h-9 rounded-xl bg-indigo-50 dark:bg-indigo-950/60 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M11 5.882V19.24a1.76 1.76 0 01-3.417.592l-2.147-6.15M18 13a3 3 0 100-6M5.436 13.683A4.001 4.001 0 017 6h1.832c4.1 0 7.625-1.234 9.168-3v14c-1.543-1.766-5.067-3-9.168-3H7a3.988 3.988 0 01-1.564-.317z" /></svg>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-neutral-100 mt-3">{campaigns.length}</p>
          <p className="text-xs text-slate-500 dark:text-neutral-400 font-medium mt-0.5">বাল্ক ক্যাম্পেইন</p>
        </Link>

        <Link href="/knowledge" className="group bg-white dark:bg-neutral-900 border border-slate-200 dark:border-neutral-800 hover:border-amber-300 dark:hover:border-amber-700 rounded-2xl p-5 shadow-xs transition">
          <div className="w-9 h-9 rounded-xl bg-amber-50 dark:bg-amber-950/60 text-amber-600 dark:text-amber-400 flex items-center justify-center">
            <svg className="w-4 h-4" fill="none" stroke="currentColor" strokeWidth="2" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" d="M12 6.253v13m0-13C10.832 5.477 9.246 5 7.5 5S4.168 5.477 3 6.253v13C4.168 18.477 5.754 18 7.5 18s3.332.477 4.5 1.253m0-13C13.168 5.477 14.754 5 16.5 5c1.747 0 3.332.477 4.5 1.253v13C19.832 18.477 18.247 18 16.5 18c-1.746 0-3.332.477-4.5 1.253" /></svg>
          </div>
          <p className="text-2xl font-bold text-slate-900 dark:text-neutral-100 mt-3">{kItems.length}</p>
          <p className="text-xs text-slate-500 dark:text-neutral-400 font-medium mt-0.5">নলেজবেস আইটেম</p>
        </Link>
      </div>

      {/* 1-Line Embeddable Live Chat Widget Card */}
      <WidgetCopyCard workspaceId={workspace.id} workspaceName={workspace.name} />

      {/* Active Channels Overview */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs space-y-3">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Connected Channels (সংযুক্ত চ্যানেলসমূহ)
          </h3>
          <Link href="/channels" className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
            Manage Channels →
          </Link>
        </div>

        {channelList.length === 0 ? (
          <p className="text-xs text-neutral-400 py-4 text-center">
            এখনো কোনো চ্যানেল কানেক্ট করা হয়নি। ফেসবুক, ইনস্টাগ্রাম বা টেলিগ্রাম কানেক্ট করতে &apos;Manage Channels&apos; এ যান।
          </p>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 pt-1">
            {channelList.map((ch) => (
              <div
                key={ch.id}
                className="flex items-center justify-between p-3 rounded-xl border border-neutral-100 dark:border-neutral-800 bg-neutral-50/50 dark:bg-neutral-800/40"
              >
                <div>
                  <p className="text-xs font-semibold text-neutral-900 dark:text-neutral-100 capitalize">
                    {ch.channelType}
                  </p>
                  <p className="text-[10px] text-neutral-500 truncate max-w-[140px]">{ch.displayName}</p>
                </div>
                <span className="w-2 h-2 rounded-full bg-emerald-500"></span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
