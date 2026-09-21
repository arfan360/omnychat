import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { channels } from "@/db/schema.channels";
import { eq, and } from "drizzle-orm";
import { encryptSecret } from "@/lib/security/encryption";
import { setTelegramWebhook } from "@/lib/telegram/client";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { revalidatePath } from "next/cache";
import WebsiteEmbedCard from "./WebsiteEmbedCard";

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
  searchParams?: Promise<{ oauth?: string; message?: string; count?: string }>;
}) {
  const session = await getSession();
  if (!session) return null;

  const sp = searchParams ? await searchParams : {};

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return null;

  const rows = await db.select().from(channels).where(eq(channels.workspaceId, context.activeWorkspace.id));

  return (
    <div className="p-4 md:p-8 max-w-xl space-y-8">
      <div>
        <h1 className="text-lg font-semibold text-neutral-900 dark:text-neutral-100 mb-1">Channels</h1>
        <p className="text-sm text-neutral-500 dark:text-neutral-400 mb-4">
          Connecting a channel is optional per-channel — a Facebook-only business works
          exactly the same as one with every channel connected.
        </p>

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
        <div className="mb-8 rounded-2xl border border-blue-200 dark:border-blue-900/60 bg-gradient-to-br from-blue-50/70 via-indigo-50/40 to-white dark:from-blue-950/30 dark:via-indigo-950/20 dark:to-neutral-900 p-5 shadow-sm">
          <div className="flex items-start justify-between gap-4">
            <div>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold bg-blue-600 text-white mb-2 shadow-sm">
                <span>⚡</span> Enterprise 1-Click Flow
              </span>
              <h2 className="text-base font-bold text-neutral-900 dark:text-white">
                Connect Facebook &amp; Instagram
              </h2>
              <p className="text-xs text-neutral-600 dark:text-neutral-400 mt-1 leading-relaxed">
                Connect your business pages and Instagram DMs in one click. Omnichat automatically discovers your managed Facebook Pages, links connected Instagram accounts, and obtains perpetual Page Access Tokens without manual copy-pasting.
              </p>
            </div>
          </div>
          <div className="mt-4 flex flex-wrap items-center gap-3">
            <a
              href="/api/auth/oauth/facebook/start"
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-blue-600 hover:bg-blue-700 active:scale-[0.98] text-white text-xs font-semibold transition-all shadow-sm"
            >
              <svg className="w-4 h-4 fill-current" viewBox="0 0 24 24">
                <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z"/>
              </svg>
              <span>1-Click Connect with Meta</span>
            </a>
            <span className="text-[11px] text-neutral-500 dark:text-neutral-400">
              OAuth 2.0 · 60-Day Refresh · AES-256-GCM
            </span>
          </div>
        </div>

        <div className="space-y-2 mb-6">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-2">Connected Channels ({rows.length})</h2>
          {rows.map((c) => (
            <div key={c.id} className="flex items-center justify-between rounded-xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 px-4 py-3 gap-3">
              <div>
                <p className="text-sm font-medium text-neutral-900 dark:text-neutral-100">{c.displayName}</p>
                <p className="text-xs text-neutral-500 dark:text-neutral-400 capitalize">{c.channelType} · {c.externalAccountId}</p>
              </div>
              <div className="flex items-center gap-2">
                <span className={`text-xs px-2.5 py-1 rounded-full font-medium ${c.status === "connected" ? "bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300" : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400"}`}>
                  {c.status === "connected" ? "Connected ✓" : c.status}
                </span>
                <form action={disconnectChannel}>
                  <input type="hidden" name="channelId" value={c.id} />
                  <button
                    type="submit"
                    className="text-xs px-2.5 py-1 text-red-600 hover:text-red-700 hover:bg-red-50 dark:hover:bg-red-950/40 rounded-lg border border-red-200 dark:border-red-900/50 transition cursor-pointer"
                  >
                    Disconnect
                  </button>
                </form>
              </div>
            </div>
          ))}
          {rows.length === 0 && <p className="text-sm text-neutral-400 dark:text-neutral-500 italic">No channels connected yet.</p>}
        </div>

        <div className="border-t border-neutral-200 dark:border-neutral-800 my-6 pt-6">
          <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-neutral-400 mb-4">Manual Developer Connections</h2>
        </div>

        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3 flex items-center gap-2">
            <span>📘</span> Connect a Facebook Page
          </h2>
        <form action={connectFacebookPage} className="space-y-2 mb-8" autoComplete="off">
          <input name="pageName" required placeholder="Page name, e.g. ElectroMart" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30" />
          <input name="pageId" required placeholder="Facebook Page ID" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30" />
          <input name="pageAccessToken" type="password" required placeholder="Page Access Token" autoComplete="new-password" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-500/30" />
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Get these from your Meta App dashboard → Messenger → Page settings. Also register
            this webhook URL there: <code>/api/webhooks/facebook</code>.
          </p>
          <button type="submit" className="rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium px-4 py-2 transition cursor-pointer">Connect Facebook</button>
        </form>

        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3 flex items-center gap-2">
            <span>🟢</span> Connect WhatsApp Business
          </h2>
        <form action={connectWhatsApp} className="space-y-2 mb-8" autoComplete="off">
          <input name="displayName" required placeholder="Label, e.g. ElectroMart WhatsApp" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/30" />
          <input name="phoneNumberId" required placeholder="WhatsApp phone_number_id" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/30" />
          <input name="accessToken" type="password" required placeholder="WhatsApp access token" autoComplete="new-password" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500/30" />
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Same Meta App as Messenger, different product tab. Get phone_number_id and the
            access token from Meta App dashboard → WhatsApp → API Setup. Register this webhook
            URL there: <code>/api/webhooks/whatsapp</code>.
          </p>
          <button type="submit" className="rounded-lg bg-green-600 hover:bg-green-700 text-white text-sm font-medium px-4 py-2 transition cursor-pointer">Connect WhatsApp</button>
        </form>

        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3 mt-8 flex items-center gap-2">
            <span>📷</span> Connect Instagram
          </h2>
        <form action={connectInstagram} className="space-y-2 mb-8" autoComplete="off">
          <input name="displayName" required placeholder="Label, e.g. ElectroMart Instagram" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500/30" />
          <input name="igAccountId" required placeholder="Instagram professional account ID" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500/30" />
          <input name="accessToken" type="password" required placeholder="Page/Instagram access token" autoComplete="new-password" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-pink-500/30" />
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Requires the Instagram account to be linked to a Facebook Page in the same Meta
            App. Register this webhook URL there: <code>/api/webhooks/instagram</code>.
          </p>
          <button type="submit" className="rounded-lg bg-pink-600 hover:bg-pink-700 text-white text-sm font-medium px-4 py-2 transition cursor-pointer">Connect Instagram</button>
        </form>

        <h2 className="text-sm font-semibold text-neutral-900 dark:text-neutral-100 mb-3 flex items-center gap-2">
            <span>✈️</span> Connect Telegram
          </h2>
        <form action={connectTelegram} className="space-y-2 mb-8" autoComplete="off">
          <input name="displayName" required placeholder="Label, e.g. ElectroMart Telegram Bot" autoComplete="off" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400/30" />
          <input name="botToken" type="password" required placeholder="Bot token from @BotFather" autoComplete="new-password" className="w-full rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-blue-400/30" />
          <p className="text-[11px] text-neutral-400 dark:text-neutral-500">
            Create a bot with @BotFather on Telegram to get a token — free, no business
            verification needed. This will call Telegram&apos;s setWebhook automatically;
            requires <code>NEXT_PUBLIC_APP_URL</code> to be set to your live deployment URL.
          </p>
          <button type="submit" className="rounded-lg bg-sky-600 hover:bg-sky-700 text-white text-sm font-medium px-4 py-2 transition cursor-pointer">Connect Telegram</button>
        </form>
      </div>
    </div>
  );
}
