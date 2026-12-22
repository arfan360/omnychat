import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { channels } from "@/db/schema.channels";
import { eq, and } from "drizzle-orm";
import { encryptSecret } from "@/lib/security/encryption";
import { setTelegramWebhook } from "@/lib/telegram/client";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";
import { getWorkspacePermissionMap, isPlatformAllowed } from "@/lib/auth/platform-permissions";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import Link from "next/link";
import WebsiteEmbedCard from "./WebsiteEmbedCard";
import ChannelRowCard from "./ChannelRowCard";
import { CONNECT_GUIDES } from "@/lib/social/connect-guides";

/**
 * Connects a Facebook Page by storing its Page ID + encrypted Page
 * Access Token scoped to the active workspace.
 */
async function connectFacebookPage(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) return;

  if (!isSuperAdminEmail(session.email) && !(await isPlatformAllowed(context.activeWorkspace.id, "facebook"))) {
    redirect("/channels?perm_denied=facebook");
  }

  const pageId = String(formData.get("pageId") ?? "").trim();
  const pageName = String(formData.get("pageName") ?? "").trim();
  const pageAccessToken = String(formData.get("pageAccessToken") ?? "").trim();
  if (!pageId || !pageName || !pageAccessToken) return;

  const { ciphertext, iv, tag } = encryptSecret(pageAccessToken);

  await db
    .insert(channels)
    .values({
      workspaceId: context.activeWorkspace.id,
      channelType: "facebook",
      displayName: pageName,
      externalAccountId: pageId,
      encryptedCredentials: ciphertext,
      credentialsIv: iv,
      credentialsTag: tag,
      status: "connected",
      lastSyncedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [channels.workspaceId, channels.channelType, channels.externalAccountId],
      set: {
        displayName: pageName,
        encryptedCredentials: ciphertext,
        credentialsIv: iv,
        credentialsTag: tag,
        status: "connected",
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      },
    });

  revalidatePath("/channels");
}

async function connectWhatsApp(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) return;

  if (!isSuperAdminEmail(session.email) && !(await isPlatformAllowed(context.activeWorkspace.id, "whatsapp"))) {
    redirect("/channels?perm_denied=whatsapp");
  }

  const phoneNumberId = String(formData.get("phoneNumberId") ?? "").trim();
  const displayName = String(formData.get("displayName") ?? "").trim();
  const accessToken = String(formData.get("accessToken") ?? "").trim();
  if (!phoneNumberId || !displayName || !accessToken) return;

  const { ciphertext, iv, tag } = encryptSecret(accessToken);

  await db
    .insert(channels)
    .values({
      workspaceId: context.activeWorkspace.id,
      channelType: "whatsapp",
      displayName,
      externalAccountId: phoneNumberId,
      encryptedCredentials: ciphertext,
      credentialsIv: iv,
      credentialsTag: tag,
      status: "connected",
      lastSyncedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [channels.workspaceId, channels.channelType, channels.externalAccountId],
      set: {
        displayName,
        encryptedCredentials: ciphertext,
        credentialsIv: iv,
        credentialsTag: tag,
        status: "connected",
        lastSyncedAt: new Date(),
        updatedAt: new Date(),
      },
    });

  revalidatePath("/channels");
}

async function connectInstagram(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) return;

  if (!isSuperAdminEmail(session.email) && !(await isPlatformAllowed(context.activeWorkspace.id, "instagram"))) {
    redirect("/channels?perm_denied=instagram");
  }

  const igAccountId = String(formData.get("igAccountId") ?? "").trim();
  const displayName = String(formData.get("displayName") ?? "").trim();
  const accessToken = String(formData.get("accessToken") ?? "").trim();
  if (!igAccountId || !displayName || !accessToken) return;

  const { ciphertext, iv, tag } = encryptSecret(accessToken);

  await db
    .insert(channels)
    .values({
      workspaceId: context.activeWorkspace.id,
      channelType: "instagram",
      displayName,
      externalAccountId: igAccountId,
      encryptedCredentials: ciphertext,
      credentialsIv: iv,
      credentialsTag: tag,
      status: "connected",
      lastSyncedAt: new Date(),
    })
    .onConflictDoUpdate({
      target: [channels.workspaceId, channels.channelType, channels.externalAccountId],
      set: {
        displayName, encryptedCredentials: ciphertext, credentialsIv: iv, credentialsTag: tag,
        status: "connected", lastSyncedAt: new Date(), updatedAt: new Date(),
      },
    });

  revalidatePath("/channels");
}

/**
 * Connects a Telegram bot scoped to the active workspace.
 */
async function connectTelegram(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) return;

  if (!isSuperAdminEmail(session.email) && !(await isPlatformAllowed(context.activeWorkspace.id, "telegram"))) {
    redirect("/channels?perm_denied=telegram");
  }

  const displayName = String(formData.get("displayName") ?? "").trim();
  const botToken = String(formData.get("botToken") ?? "").trim();
  if (!displayName || !botToken) return;

  const secretToken = crypto.randomUUID().replace(/-/g, "");
  const { ciphertext, iv, tag } = encryptSecret(JSON.stringify({ botToken, secretToken }));

  const [channel] = await db
    .insert(channels)
    .values({
      workspaceId: context.activeWorkspace.id,
      channelType: "telegram",
      displayName,
      encryptedCredentials: ciphertext,
      credentialsIv: iv,
      credentialsTag: tag,
      status: "connecting",
    })
    .returning({ id: channels.id });

  if (!channel) return;

  const appUrl = process.env.NEXT_PUBLIC_APP_URL;
  const result = appUrl
    ? await setTelegramWebhook(botToken, `${appUrl}/api/webhooks/telegram/${channel.id}`, secretToken)
    : { ok: false as const, error: "NEXT_PUBLIC_APP_URL is not set — cannot register a webhook URL with Telegram." };

  await db
    .update(channels)
    .set(
      result.ok
        ? { status: "connected", lastError: null, lastSyncedAt: new Date(), updatedAt: new Date() }
        : { status: "error", lastError: result.error, updatedAt: new Date() }
    )
    .where(eq(channels.id, channel.id));

  revalidatePath("/channels");
}

async function disconnectChannel(formData: FormData) {
  "use server";
  const session = await getSession();
  if (!session) return;

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context || !["owner", "admin"].includes(context.activeWorkspace.role)) return;

  const channelId = String(formData.get("channelId") ?? "").trim();
  if (!channelId) return;

  await db
    .delete(channels)
    .where(and(eq(channels.id, channelId), eq(channels.workspaceId, context.activeWorkspace.id)));

  revalidatePath("/channels");
}

export default async function ChannelsPage({
  searchParams,
}: {
  searchParams?: Promise<{ oauth?: string; message?: string; count?: string; perm_denied?: string }>;
}) {
  const session = await getSession();
  if (!session) return null;

  const sp = searchParams ? await searchParams : {};

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return null;

  const isSuper = isSuperAdminEmail(session.email);
  const metaOAuthConfigured = Boolean(
    (process.env.META_APP_ID || process.env.FACEBOOK_APP_ID) &&
      (process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET)
  );
  const [rows, permMap] = await Promise.all([
    db.select().from(channels).where(eq(channels.workspaceId, context.activeWorkspace.id)),
    getWorkspacePermissionMap(context.activeWorkspace.id),
  ]);
  const canUse = (key: string) => isSuper || permMap[key] === true;

  const ALL_SOCIAL_PORTALS = [
    { name: "Facebook Page", icon: "📘", url: "https://developers.facebook.com/tools/explorer/", note: "Graph API Token", status: "API রেডি" },
    { name: "Instagram Business", icon: "📷", url: "https://developers.facebook.com/apps/", note: "Meta IG Messaging", status: "API রেডি" },
    { name: "WhatsApp Business", icon: "🟢", url: "https://developers.facebook.com/apps/", note: "Cloud API Setup", status: "API রেডি" },
    { name: "Telegram Bot", icon: "✈️", url: "https://t.me/BotFather", note: "@BotFather Token", status: "API রেডি" },
    { name: "YouTube Data API", icon: "▶️", url: "https://console.cloud.google.com/apis/credentials", note: "OAuth / Upload", status: "ভিডিও API" },
    { name: "TikTok Developers", icon: "🎵", url: "https://developers.tiktok.com/apps/", note: "Content Posting v2", status: "ভিডিও API" },
    { name: "LinkedIn Developers", icon: "💼", url: "https://www.linkedin.com/developers/apps", note: "Share / Page API", status: "পোর্টাল লিংক" },
    { name: "X (Twitter) Portal", icon: "𝕏", url: "https://developer.x.com/en/portal/dashboard", note: "Developer Dashboard", status: "পোর্টাল লিংক" },
    { name: "Pinterest Developers", icon: "📌", url: "https://developers.pinterest.com/apps/", note: "Pins & Catalog API", status: "পোর্টাল লিংক" },
    { name: "Threads (Meta)", icon: "🧵", url: "https://developers.facebook.com/apps/", note: "Threads Publishing", status: "পোর্টাল লিংক" },
  ];

  return (
    <div className="p-4 md:p-8 max-w-4xl mx-auto space-y-8">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-slate-900 dark:text-neutral-100 mb-1 tracking-tight">চ্যানেল সংযোগ</h1>
        <p className="text-xs sm:text-sm text-slate-500 dark:text-neutral-400 mb-5 leading-relaxed">
          আপনার প্রয়োজন অনুযায়ী প্রতিটি চ্যানেল আলাদাভাবে কানেক্ট করুন। কোনো চ্যানেল লক থাকলে অনুমতির অনুরোধ পাঠান।
        </p>

        {/* Permission Denied Alert */}
        {sp.perm_denied && (
          <div className="mb-6 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm text-amber-900 dark:text-amber-200 shadow-sm flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="font-semibold flex items-center gap-2">
                <span>🔒</span> সুপার অ্যাডমিনের অনুমতি প্রয়োজন ({sp.perm_denied})
              </p>
              <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
                এই প্ল্যাটফর্মটি কানেক্ট করার অনুমতি এখনো চালু হয়নি। অনুগ্রহ করে &quot;প্ল্যাটফর্ম অনুমতি&quot; পেজ থেকে সুপার অ্যাডমিনের কাছে অনুমতির অনুরোধ পাঠান।
              </p>
            </div>
            <Link
              href="/permissions"
              className="px-3.5 py-2 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold shrink-0 text-center"
            >
              অনুমতির অনুরোধ পাঠান →
            </Link>
          </div>
        )}

        {/* OAuth Feedback Alerts */}
        {sp.oauth === "success" && (
          <div className="mb-6 rounded-xl border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 p-4 text-sm text-emerald-900 dark:text-emerald-200 shadow-sm animate-in fade-in">
            <p className="font-semibold flex items-center gap-2">
              <span>🎉</span> 1-Click Meta Connect Successful!
            </p>
            <p className="text-xs text-emerald-700 dark:text-emerald-300 mt-1">
              Successfully linked {sp.count || "your"} Facebook Page(s) &amp; Instagram Business account(s). Tokens are securely encrypted with AES-256-GCM.
            </p>
          </div>
        )}

        {sp.oauth === "config_needed" && (
          <div className="mb-6 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 p-4 text-sm text-amber-900 dark:text-amber-200 shadow-sm">
            <p className="font-semibold flex items-center gap-2">
              <span>⚙️</span> Meta App Configuration Required
            </p>
            <p className="text-xs text-amber-700 dark:text-amber-300 mt-1">
              To use 1-Click Connect, add <code>META_APP_ID</code> (or <code>FACEBOOK_APP_ID</code>) and <code>META_APP_SECRET</code> to your <code>.env.local</code> file. You can still connect manually using the forms below!
            </p>
          </div>
        )}

        {sp.oauth === "error" && (
          <div className="mb-6 rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 text-sm text-red-900 dark:text-red-200 shadow-sm">
            <p className="font-semibold flex items-center gap-2">
              <span>⚠️</span> Meta Connection Error
            </p>
            <p className="text-xs text-red-700 dark:text-red-300 mt-1">
              {sp.message || "Failed to complete Meta authorization. Please check credentials or retry."}
            </p>
          </div>
        )}

        {/* Website Chat Widget Embed Card */}
        <WebsiteEmbedCard workspaceId={context.activeWorkspace.id} workspaceName={context.activeWorkspace.name} />

        {/* 1-Click Meta OAuth Card */}
        <div className="mb-8 rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-white dark:bg-neutral-900 p-6 shadow-xs">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center px-2.5 py-0.5 rounded-md text-[11px] font-semibold bg-blue-600 text-white mb-2">
                ১-ক্লিক Meta সংযোগ
              </span>
              <h2 className="text-base font-bold text-slate-900 dark:text-white">
                Facebook এবং Instagram কানেক্ট করুন
              </h2>
              <p className="text-xs sm:text-[13px] text-slate-600 dark:text-neutral-400 mt-1 leading-relaxed">
                এক ক্লিকেই আপনার ব্যবসার Facebook Page ও Instagram DM যুক্ত করুন। টোকেনগুলো AES-256-GCM এনক্রিপশনে নিরাপদে সংরক্ষিত থাকে।
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-2.5">
            {metaOAuthConfigured ? (
              <a
                href="/api/auth/oauth/facebook/start"
                className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white text-xs font-semibold transition-all shadow-sm"
              >
                <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                  <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
                </svg>
                <span>1-Click Connect with Meta</span>
              </a>
            ) : (
              <>
                <a
                  href="https://developers.facebook.com/tools/explorer/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold transition shadow-sm"
                >
                  <span>🔑 সরাসরি Meta টোকেন নিন (Graph Explorer) ↗</span>
                </a>
                <a
                  href="https://developers.facebook.com/apps/"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-neutral-800 dark:hover:bg-neutral-700 text-slate-800 dark:text-neutral-100 text-xs font-semibold transition"
                >
                  <span>⚙️ Meta App তৈরি করুন ↗</span>
                </a>
              </>
            )}
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
              {metaOAuthConfigured
                ? "OAuth 2.0 চালু · 60-Day Token"
                : "সরাসরি অফিসিয়াল পোর্টাল খোলে (লুপ বন্ধ)"}
            </span>
          </div>
          {!metaOAuthConfigured && (
            <p className="mt-2 text-[11px] text-slate-500 dark:text-neutral-400">
              টোকেন পাওয়ার পর নিচের Facebook/Instagram ফর্মে পেস্ট করলেই সাথে সাথে কানেক্ট হবে। (সার্ভারে <code>FACEBOOK_APP_ID</code> ও <code>FACEBOOK_APP_SECRET</code> বসালে ১-ক্লিক OAuth লগইনও চালু হবে।)
            </p>
          )}
        </div>

        <div className="space-y-3 mb-6">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-2">
            কানেক্টেড চ্যানেলসমূহ (Connected Channels: {rows.length})
          </h2>
          {rows.map((c) => (
            <ChannelRowCard key={c.id} channel={c} onDisconnectAction={disconnectChannel} />
          ))}
          {rows.length === 0 && (
            <p className="text-sm text-neutral-400 dark:text-neutral-500 italic p-3 rounded-xl border border-dashed border-neutral-200 dark:border-neutral-800 text-center">
              এখনও কোনো চ্যানেল বা ফেসবুক পেজ কানেক্ট করা হয়নি। নিচের ১-ক্লিক ফ্লো অথবা ফর্ম ব্যবহার করে সহজে কানেক্ট করুন।
            </p>
          )}
        </div>

        <div className="border-t border-neutral-200 dark:border-neutral-800 my-6 pt-6">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-1">
            ম্যানুয়াল কানেকশন (সহজ বাংলা নির্দেশনাসহ)
          </h2>
          <p className="text-xs text-slate-500 dark:text-neutral-400 mb-4">
            প্রতিটি কার্ডের নিচে &quot;সহজ ধাপে ধাপে নির্দেশনা দেখুন&quot; এ ক্লিক করলে কোন লিংকে গিয়ে কী কপি করে বসাবেন তা বাংলায় লেখা আছে।
          </p>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          {/* Facebook */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                <span>📘</span> Facebook পেজ কানেক্ট করুন
              </h2>
              {canUse("facebook") ? (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">অনুমোদিত</span>
              ) : (
                <Link href="/permissions" className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 hover:underline">🔒 অনুমতি চান</Link>
              )}
            </div>
            <form action={connectFacebookPage} className="space-y-2" autoComplete="off">
              <input name="pageName" required placeholder="পেজের নাম, যেমন: ElectroMart" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30" />
              <input name="pageId" required placeholder="Facebook Page ID" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30" />
              <input name="pageAccessToken" type="password" required placeholder="Page Access Token" autoComplete="new-password" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30" />
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Meta App → Messenger → Page settings থেকে নিন। Webhook: <code>/api/webhooks/facebook</code>
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button type="submit" className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 transition cursor-pointer">Facebook কানেক্ট করুন</button>
                <a href="https://developers.facebook.com/tools/explorer/" target="_blank" rel="noreferrer" className="text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">
                  অফিসিয়াল টোকেন পোর্টাল ↗
                </a>
              </div>
            </form>
            {CONNECT_GUIDES.facebook && (
              <details className="mt-3 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-slate-700 dark:text-neutral-200 select-none">
                  সহজ ধাপে ধাপে নির্দেশনা দেখুন
                </summary>
                <ol className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-neutral-400 leading-relaxed">
                  {CONNECT_GUIDES.facebook.stepsBn.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </details>
            )}
          </div>

          {/* WhatsApp */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                <span>🟢</span> WhatsApp Business কানেক্ট করুন
              </h2>
              {canUse("whatsapp") ? (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">অনুমোদিত</span>
              ) : (
                <Link href="/permissions" className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 hover:underline">🔒 অনুমতি চান</Link>
              )}
            </div>
            <form action={connectWhatsApp} className="space-y-2" autoComplete="off">
              <input name="displayName" required placeholder="নাম, যেমন: ElectroMart WhatsApp" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/30" />
              <input name="phoneNumberId" required placeholder="WhatsApp Phone Number ID" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/30" />
              <input name="accessToken" type="password" required placeholder="WhatsApp Access Token" autoComplete="new-password" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/30" />
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Meta App → WhatsApp → API Setup থেকে নিন। Webhook: <code>/api/webhooks/whatsapp</code>
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button type="submit" className="rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-4 py-2 transition cursor-pointer">WhatsApp কানেক্ট করুন</button>
                <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" className="text-xs font-semibold text-green-700 dark:text-green-400 hover:underline">
                  WhatsApp API পোর্টাল ↗
                </a>
              </div>
            </form>
            {CONNECT_GUIDES.whatsapp && (
              <details className="mt-3 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-slate-700 dark:text-neutral-200 select-none">
                  সহজ ধাপে ধাপে নির্দেশনা দেখুন
                </summary>
                <ol className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-neutral-400 leading-relaxed">
                  {CONNECT_GUIDES.whatsapp.stepsBn.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </details>
            )}
          </div>

          {/* Instagram */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                <span>📷</span> Instagram কানেক্ট করুন
              </h2>
              {canUse("instagram") ? (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">অনুমোদিত</span>
              ) : (
                <Link href="/permissions" className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 hover:underline">🔒 অনুমতি চান</Link>
              )}
            </div>
            <form action={connectInstagram} className="space-y-2" autoComplete="off">
              <input name="displayName" required placeholder="নাম, যেমন: ElectroMart Instagram" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500/30" />
              <input name="igAccountId" required placeholder="Instagram Professional Account ID" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500/30" />
              <input name="accessToken" type="password" required placeholder="Page / Instagram Access Token" autoComplete="new-password" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500/30" />
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                Facebook পেজের সাথে লিংক করা Instagram অ্যাকাউন্ট। Webhook: <code>/api/webhooks/instagram</code>
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button type="submit" className="rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-medium px-4 py-2 transition cursor-pointer">Instagram কানেক্ট করুন</button>
                <a href="https://developers.facebook.com/apps/" target="_blank" rel="noreferrer" className="text-xs font-semibold text-pink-600 dark:text-pink-400 hover:underline">
                  Instagram API পোর্টাল ↗
                </a>
              </div>
            </form>
            {CONNECT_GUIDES.instagram && (
              <details className="mt-3 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-slate-700 dark:text-neutral-200 select-none">
                  সহজ ধাপে ধাপে নির্দেশনা দেখুন
                </summary>
                <ol className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-neutral-400 leading-relaxed">
                  {CONNECT_GUIDES.instagram.stepsBn.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </details>
            )}
          </div>

          {/* Telegram */}
          <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-5 shadow-xs">
            <div className="flex items-center justify-between gap-2 mb-3">
              <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
                <span>✈️</span> Telegram বট কানেক্ট করুন
              </h2>
              {canUse("telegram") ? (
                <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">অনুমোদিত</span>
              ) : (
                <Link href="/permissions" className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300 hover:underline">🔒 অনুমতি চান</Link>
              )}
            </div>
            <form action={connectTelegram} className="space-y-2" autoComplete="off">
              <input name="displayName" required placeholder="নাম, যেমন: ElectroMart Telegram Bot" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400/30" />
              <input name="botToken" type="password" required placeholder="@BotFather থেকে পাওয়া Bot Token" autoComplete="new-password" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400/30" />
              <p className="text-[11px] text-neutral-500 dark:text-neutral-400">
                টোকেন দিলেই Webhook স্বয়ংক্রিয়ভাবে সেট হবে (<code>NEXT_PUBLIC_APP_URL</code> থাকতে হবে)।
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button type="submit" className="rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium px-4 py-2 transition cursor-pointer">Telegram কানেক্ট করুন</button>
                <a href="https://t.me/BotFather" target="_blank" rel="noreferrer" className="text-xs font-semibold text-sky-600 dark:text-sky-400 hover:underline">
                  @BotFather খুলুন ↗
                </a>
              </div>
            </form>
            {CONNECT_GUIDES.telegram && (
              <details className="mt-3 rounded-xl border border-slate-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 p-3 text-xs">
                <summary className="cursor-pointer font-semibold text-slate-700 dark:text-neutral-200 select-none">
                  সহজ ধাপে ধাপে নির্দেশনা দেখুন
                </summary>
                <ol className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-neutral-400 leading-relaxed">
                  {CONNECT_GUIDES.telegram.stepsBn.map((step, i) => (
                    <li key={i}>{step}</li>
                  ))}
                </ol>
              </details>
            )}
          </div>
        </div>

        {/* All Social Media Direct Official API Portals */}
        <div className="mt-8 rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-5 shadow-xs space-y-3">
          <div>
            <h2 className="text-sm font-bold text-slate-900 dark:text-white">
              🌐 সব সোশ্যাল মিডিয়ার অফিসিয়াল API / টোকেন পোর্টাল
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-neutral-400 mt-0.5">
              যেকোনো প্ল্যাটফর্মে ১-ক্লিকে সরাসরি অফিসিয়াল ডেভেলপার পোর্টালে গিয়ে টোকেন বা অ্যাপ তৈরি করতে পারবেন।
            </p>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-2.5">
            {ALL_SOCIAL_PORTALS.map((spItem) => (
              <a
                key={spItem.name}
                href={spItem.url}
                target="_blank"
                rel="noreferrer"
                className="rounded-xl border border-neutral-200 dark:border-neutral-800 bg-slate-50 dark:bg-neutral-950/60 hover:border-blue-400 dark:hover:border-blue-600 p-3 flex flex-col justify-between gap-1.5 transition"
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-base">{spItem.icon}</span>
                  <span className="text-[9px] font-bold px-1.5 py-0.5 rounded-full bg-blue-500/10 text-blue-700 dark:text-blue-300">
                    {spItem.status}
                  </span>
                </div>
                <div>
                  <p className="text-xs font-bold text-slate-900 dark:text-white truncate">{spItem.name} ↗</p>
                  <p className="text-[10px] text-slate-500 dark:text-neutral-400 truncate">{spItem.note}</p>
                </div>
              </a>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
