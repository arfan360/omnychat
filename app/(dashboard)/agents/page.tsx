import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { aiAgents, aiProviderKeys } from "@/db/schema.ai";
import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";

async function updateAgent(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return;

  const agentId = String(formData.get("agentId"));
  const name = String(formData.get("name") ?? "").trim() || "Assistant";
  const personality = String(formData.get("personality"));
  const languageMode = String(formData.get("languageMode"));
  const allowActions = formData.get("allowActions") === "on";
  const systemInstructions = String(formData.get("systemInstructions") ?? "");
  const greeting = String(formData.get("greeting") ?? "").trim();
  const humanTransferNumber = String(formData.get("humanTransferNumber") ?? "").trim();

  await db
    .update(aiAgents)
    .set({
      name,
      personality,
      languageMode,
      allowActions,
      systemInstructions,
      greeting: greeting || null,
      humanTransferNumber: humanTransferNumber || null,
      updatedAt: new Date(),
    })
    .where(and(eq(aiAgents.id, agentId), eq(aiAgents.workspaceId, context.activeWorkspace.id)));

  revalidatePath("/agents");
}

import Link from "next/link";

export default async function AgentsPage() {
  const session = await getSession();
  if (!session) return null;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return null;

  const workspaceId = context.activeWorkspace.id;

  let agents = await db.select().from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId));

  // Auto-create the first agent if none exists yet — user shouldn't need to click a button
  if (agents.length === 0) {
    await db.insert(aiAgents).values({ workspaceId, name: "Assistant" });
    agents = await db.select().from(aiAgents).where(eq(aiAgents.workspaceId, workspaceId));
  }

  const activeKeys = await db
    .select({ id: aiProviderKeys.id })
    .from(aiProviderKeys)
    .where(and(eq(aiProviderKeys.workspaceId, workspaceId), eq(aiProviderKeys.isActive, true)));
  const activeKeyCount = activeKeys.length;
  const hasProviderKey = activeKeyCount > 0;

  return (
    <div className="p-4 md:p-8 max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100 mb-1">AI এজেন্ট সেটিংস</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400">
          একটি সেন্ট্রাল AI এজেন্ট এই ওয়ার্কস্পেসের সকল কানেক্টেড চ্যানেল ও ভয়েস কলে একই সাথে কাজ করে।
        </p>
      </div>

      {!hasProviderKey && (
        <div className="rounded-xl border border-amber-200 dark:border-amber-800/50 bg-amber-50 dark:bg-amber-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-amber-800 dark:text-amber-300 flex items-center gap-2">
              <span>⚠️</span> AI Provider Key সেট করা নেই
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-400 mt-1">
              এজেন্টের জন্য মাত্র ১টি API Key যোগ করলেই সব চ্যানেল ও ভয়েস কলে কাজ করবে (একাধিক দিলে অটো-ফেলওভার সুবিধা পাবেন)।
            </p>
          </div>
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 text-white text-xs font-semibold px-3.5 py-2 shrink-0 transition"
          >
            <span>🔑 API Key যোগ করুন →</span>
          </Link>
        </div>
      )}

      {hasProviderKey && (
        <div className="rounded-xl border border-emerald-200 dark:border-emerald-800/50 bg-emerald-50 dark:bg-emerald-950/30 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium text-emerald-800 dark:text-emerald-300 flex items-center gap-2">
              <span>✅</span> AI এজেন্ট সক্রিয় ও প্রস্তুত ({activeKeyCount}টি চালু API Key)
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-400 mt-1">
              ১টি কী দিয়েই সব চ্যানেলে রিপ্লাই চলবে; ব্যাকআপ বা অটো-ফেলওভারের জন্য চাইলে আরও কী যোগ করতে পারেন।
            </p>
          </div>
          <Link
            href="/settings"
            className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-300 dark:border-emerald-700 bg-white dark:bg-neutral-900 hover:bg-emerald-100/60 dark:hover:bg-emerald-950/60 text-emerald-800 dark:text-emerald-200 text-xs font-semibold px-3.5 py-2 shrink-0 transition"
          >
            <span>🔑 API Key ম্যানেজ / যোগ করুন →</span>
          </Link>
        </div>
      )}

      {agents.map((agent) => (
        <form key={agent.id} action={updateAgent} className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-xl p-5 space-y-4 shadow-xs">
          <input type="hidden" name="agentId" value={agent.id} />
          
          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">Agent Name (এজেন্টের নাম)</label>
            <input
              type="text"
              name="name"
              defaultValue={agent.name}
              placeholder="e.g. Assistant or রাহমানিয়া এআই সহকারী"
              className="w-full mt-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">Personality (ব্যক্তিত্ব)</label>
              <select name="personality" defaultValue={agent.personality}
                className="w-full mt-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30">
                <option value="friendly">Friendly (বন্ধুভাবাপন্ন)</option>
                <option value="professional">Professional (পেশাদার)</option>
                <option value="casual">Casual (অনানুষ্ঠানিক)</option>
                <option value="sales-focused">Sales-focused (বিক্রয়-উদ্বুদ্ধ)</option>
                <option value="formal">Formal (আনুষ্ঠানিক)</option>
              </select>
            </div>

            <div>
              <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">Language Mode (ভাষার ধরণ)</label>
              <select name="languageMode" defaultValue={agent.languageMode}
                className="w-full mt-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30">
                <option value="auto">Auto-detect (Bangla / English / Banglish)</option>
                <option value="bn">বাংলা (Pure Bangla)</option>
                <option value="en">English</option>
              </select>
            </div>
          </div>

          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Voice Opener Greeting (ভয়েস কলে প্রথম অভিবাদন বার্তা)
            </label>
            <input
              type="text"
              name="greeting"
              defaultValue={agent.greeting ?? ""}
              placeholder="e.g. আসসালামু আলাইকুম! কীভাবে সাহায্য করতে পারি?"
              className="w-full mt-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Business-specific instructions (কাস্টম বিক্রয় ও ব্যবসায়িক নির্দেশনা)
            </label>
            <p className="text-[11px] text-neutral-500 dark:text-neutral-400 mt-0.5 mb-1.5">
              💡 কোনো পণ্য স্টকে না থাকলে AI সরাসরি &apos;না&apos; না বলে নলেজবেস থেকে প্রাসঙ্গিক বিকল্প অফার করে কাস্টমারকে কেনাকাটায় উদ্বুদ্ধ করবে।
            </p>
            <textarea name="systemInstructions" defaultValue={agent.systemInstructions ?? ""} rows={3}
              placeholder="e.g. কোনো পণ্য না থাকলে সরাসরি 'না' বলবেন না, মিষ্টি ভাষায় বিকল্প সাজেস্ট করুন যাতে কাস্টমার খালি হাতে না ফেরে। কোনো কাস্টমারকে বিরক্ত করবেন না এবং আন্দাজে কিছু বানিয়ে বলবেন না।"
              className="w-full mt-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30" />
          </div>

          <div>
            <label className="text-xs font-semibold text-neutral-700 dark:text-neutral-300">
              Human Transfer Number (জরুরি প্রয়োজনে ট্রান্সফার নম্বর)
            </label>
            <input
              type="text"
              name="humanTransferNumber"
              defaultValue={agent.humanTransferNumber ?? ""}
              placeholder="+8801XXXXXXXXX"
              className="w-full mt-1.5 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-800 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30"
            />
          </div>

          <label className="flex items-center gap-2 text-sm text-neutral-700 dark:text-neutral-300 pt-1">
            <input type="checkbox" name="allowActions" defaultChecked={agent.allowActions} />
            কানেক্টেড অ্যাপ টুল ব্যবহারের অনুমতি দিন (পণ্য/অর্ডার খোঁজা ও তৈরি)
          </label>

          <div className="flex items-center justify-between pt-2 border-t border-neutral-100 dark:border-neutral-800">
            <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
              সেভ করার পরে সকল চ্যানেলে সাথে সাথে আপডেট হবে।
            </p>
            <button type="submit" className="rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-95 text-white text-sm font-semibold px-6 py-2.5 shadow-sm transition cursor-pointer flex items-center gap-2">
              <span>✓</span>
              <span>সেটিংস সেভ করুন</span>
            </button>
          </div>
        </form>
      ))}
    </div>
  );
}
