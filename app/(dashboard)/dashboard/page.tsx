import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { conversations, messages, channels } from "@/db/schema.channels";
import { aiCalls } from "@/db/schema.voice";
import { knowledgeItems } from "@/db/schema.ai";
import { broadcastCampaigns } from "@/db/schema.broadcast";
import { eq, desc } from "drizzle-orm";
import Link from "next/link";
import { WidgetCopyCard } from "./WidgetCopyCard";

export default async function DashboardPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const workspace = context.activeWorkspace;

  // Counts
  const [convs, callList, kItems, campaigns, channelList] = await Promise.all([
    db.select({ id: conversations.id }).from(conversations).where(eq(conversations.workspaceId, workspace.id)),
    db.select({ id: aiCalls.id }).from(aiCalls).where(eq(aiCalls.workspaceId, workspace.id)),
    db.select({ id: knowledgeItems.id }).from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspace.id)),
    db.select({ id: broadcastCampaigns.id }).from(broadcastCampaigns).where(eq(broadcastCampaigns.workspaceId, workspace.id)),
    db.select({ id: channels.id, channelType: channels.channelType, displayName: channels.displayName, status: channels.status }).from(channels).where(eq(channels.workspaceId, workspace.id)),
  ]);

  return (
    <div className="p-4 md:p-8 max-w-6xl mx-auto space-y-6">
      {/* Welcome Banner */}
      <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-gradient-to-br from-white via-neutral-50 to-blue-50/40 dark:from-neutral-900 dark:via-neutral-900 dark:to-blue-950/20 p-6 shadow-xs flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <span className="text-xl">🏢</span>
            <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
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

        <div className="flex items-center gap-2">
          <Link
            href="/voice"
            className="px-4 py-2 text-xs font-semibold rounded-xl bg-blue-600 hover:bg-blue-700 text-white shadow-xs transition"
          >
            🎙️ টেস্ট এআই কল
          </Link>
          <Link
            href="/broadcast"
            className="px-4 py-2 text-xs font-semibold rounded-xl border border-neutral-200 dark:border-neutral-700 bg-white dark:bg-neutral-800 hover:bg-neutral-50 text-neutral-800 dark:text-neutral-200 transition"
          >
            📢 বাল্ক মেসেজ
          </Link>
        </div>
      </div>

      {/* Metrics Grid */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-3 md:gap-4">
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 shadow-xs">
          <span className="text-xl">💬</span>
          <p className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 mt-2">{convs.length}</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">ইনবক্স চ্যাট</p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 shadow-xs">
          <span className="text-xl">📞</span>
          <p className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 mt-2">{callList.length}</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">এআই ভয়েস কল</p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 shadow-xs">
          <span className="text-xl">📢</span>
          <p className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 mt-2">{campaigns.length}</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">বাল্ক ক্যাম্পেইন</p>
        </div>

        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 shadow-xs">
          <span className="text-xl">📚</span>
          <p className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 mt-2">{kItems.length}</p>
          <p className="text-xs text-neutral-500 dark:text-neutral-400 font-medium">নলেজবেস আইটেম</p>
        </div>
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
            এখনো কোনো চ্যানেল কানেক্ট করা হয়নি। ফেসবুক, ইনস্টাগ্রাম বা টেলিগ্রাম কানেক্ট করতে 'Manage Channels' এ যান।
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
