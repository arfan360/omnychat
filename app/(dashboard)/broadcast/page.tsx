import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { broadcastCampaigns } from "@/db/schema.broadcast";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { eq, desc } from "drizzle-orm";
import { BroadcastClient } from "./BroadcastClient";

export default async function BroadcastPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const workspaceId = context.activeWorkspace.id;

  // Load recent campaigns for this workspace
  const campaigns = await db
    .select()
    .from(broadcastCampaigns)
    .where(eq(broadcastCampaigns.workspaceId, workspaceId))
    .orderBy(desc(broadcastCampaigns.createdAt))
    .limit(20);

  return (
    <div className="p-4 md:p-8 max-w-5xl mx-auto space-y-6">
      {/* Header */}
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100">
          Bulk Broadcast & Campaigns (বাল্ক মেসেজ)
        </h1>
        <p className="text-xs md:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          একসাথে শত শত অভিভাবক বা গ্রাহকদের কাছে নোটিশ, অফার বা ঘোষণা SMS, WhatsApp ও Email-এ প্রেরণ করুন।
        </p>
      </div>

      {/* Broadcast Sender Form with AI Writer */}
      <BroadcastClient />

      {/* Recent Campaigns History Table */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100">
            Campaign History (পূর্ববর্তী ক্যাম্পেইনসমূহ)
          </h3>
          <span className="text-xs text-neutral-500 dark:text-neutral-400">
            {campaigns.length} টি রেকর্ড পাওয়া গেছে
          </span>
        </div>

        {campaigns.length === 0 ? (
          <div className="text-center py-8 text-neutral-400 text-xs">
            এখনো কোনো ক্যাম্পেইন পাঠানো হয়নি। উপরের ফর্ম পূরণ করে প্রথম ক্যাম্পেইন পাঠান।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-neutral-100 dark:border-neutral-800 text-neutral-400 dark:text-neutral-500 font-semibold">
                  <th className="py-2.5 px-3">ক্যাম্পেইন নাম</th>
                  <th className="py-2.5 px-3">চ্যানেল</th>
                  <th className="py-2.5 px-3">প্রাপক</th>
                  <th className="py-2.5 px-3">সফল</th>
                  <th className="py-2.5 px-3">ব্যর্থ</th>
                  <th className="py-2.5 px-3">স্ট্যাটাস</th>
                  <th className="py-2.5 px-3">তারিখ</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {campaigns.map((c) => (
                  <tr key={c.id} className="hover:bg-neutral-50/50 dark:hover:bg-neutral-800/30 transition">
                    <td className="py-3 px-3 font-medium text-neutral-900 dark:text-neutral-100">
                      {c.name}
                    </td>
                    <td className="py-3 px-3 capitalize">
                      {c.channel === "sms" ? "📱 SMS" : c.channel === "whatsapp" ? "💬 WhatsApp" : "✉️ Email"}
                    </td>
                    <td className="py-3 px-3">{c.totalCount}</td>
                    <td className="py-3 px-3 text-emerald-600 dark:text-emerald-400 font-semibold">
                      {c.sentCount}
                    </td>
                    <td className="py-3 px-3 text-neutral-400">
                      {c.failedCount > 0 ? (
                        <span className="text-red-500 font-semibold">{c.failedCount}</span>
                      ) : (
                        "0"
                      )}
                    </td>
                    <td className="py-3 px-3">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300">
                        {c.status}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-neutral-400">
                      {new Date(c.createdAt).toLocaleDateString("bn-BD", {
                        month: "short",
                        day: "numeric",
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
