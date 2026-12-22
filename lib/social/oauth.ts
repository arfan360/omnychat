import { createOAuthState, verifyOAuthState } from "@/lib/meta/oauth";
import { savePublishChannel } from "@/lib/social/video-publisher";

/**
 * 1-Click OAuth 2.0 helpers for YouTube Data API v3 (Google)
 * and TikTok Content Posting API v2.
 *
 * Reuses the existing HMAC-SHA256 CSRF-protected state signer from
 * lib/meta/oauth.ts and encrypted channel storage via savePublishChannel().
 */

function getBaseAppUrl(fallbackOrigin?: string): string {
  const configured = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (configured) return configured.replace(/\/+$/, "");
  if (fallbackOrigin) return fallbackOrigin.replace(/\/+$/, "");
  return "http://localhost:3000";
}

// ══════════════════════════════════════════════════════════════════════
// YOUTUBE (GOOGLE OAUTH 2.0 — YouTube Data API v3)
// ══════════════════════════════════════════════════════════════════════

function getGoogleCreds(fallbackOrigin?: string) {
  const clientId = process.env.GOOGLE_CLIENT_ID || process.env.YOUTUBE_CLIENT_ID || "";
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET || process.env.YOUTUBE_CLIENT_SECRET || "";
  const redirectUri = `${getBaseAppUrl(fallbackOrigin)}/api/auth/oauth/youtube/callback`;
  return { clientId, clientSecret, redirectUri };
}

export function getYouTubeAuthUrl(
  workspaceId: string,
  userId: string,
  fallbackOrigin?: string
): { url: string; error?: string } {
  const { clientId, clientSecret, redirectUri } = getGoogleCreds(fallbackOrigin);
  if (!clientId || !clientSecret) {
    return {
      url: "",
      error:
        "GOOGLE_CLIENT_ID ও GOOGLE_CLIENT_SECRET এখনো .env ফাইলে সেট করা হয়নি। Google Cloud Console থেকে OAuth Client তৈরি করে বসালে ১-ক্লিকে YouTube কানেক্ট হবে (অথবা নিচে সরাসরি Access Token পেস্ট করতে পারেন)।",
    };
  }

  const state = createOAuthState(workspaceId, userId);
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    access_type: "offline",
    prompt: "consent",
    scope: [
      "https://www.googleapis.com/auth/youtube.upload",
      "https://www.googleapis.com/auth/youtube.readonly",
    ].join(" "),
    state,
  });

  return {
    url: `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`,
  };
}

export async function handleYouTubeCallback(params: {
  code: string;
  state: string;
  fallbackOrigin?: string;
}): Promise<{ ok: true; channelName: string } | { ok: false; error: string }> {
  const payload = verifyOAuthState(params.state);
  if (!payload) {
    return { ok: false, error: "OAuth state অবৈধ বা মেয়াদ শেষ হয়ে গেছে। আবার চেষ্টা করুন।" };
  }

  const { clientId, clientSecret, redirectUri } = getGoogleCreds(params.fallbackOrigin);
  if (!clientId || !clientSecret) {
    return { ok: false, error: "GOOGLE_CLIENT_ID / GOOGLE_CLIENT_SECRET অনুপস্থিত।" };
  }

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: params.code,
      client_id: clientId,
      client_secret: clientSecret,
      redirect_uri: redirectUri,
      grant_type: "authorization_code",
    }),
  });

  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    error_description?: string;
    error?: string;
  };

  if (!tokenRes.ok || !tokenJson.access_token) {
    return {
      ok: false,
      error: tokenJson.error_description || tokenJson.error || `Google token ত্রুটি (${tokenRes.status})`,
    };
  }

  // Fetch real channel identity via YouTube Data API v3
  let channelId = "default-youtube";
  let channelTitle = "YouTube Channel";
  try {
    const chRes = await fetch(
      "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      }
    );
    if (chRes.ok) {
      const chJson = (await chRes.json()) as {
        items?: Array<{ id?: string; snippet?: { title?: string } }>;
      };
      const first = chJson.items?.[0];
      if (first?.id) channelId = first.id;
      if (first?.snippet?.title) channelTitle = first.snippet.title;
    }
  } catch {
    // Non-fatal; fallback to default display name
  }

  await savePublishChannel(payload.workspaceId, {
    platform: "youtube",
    displayName: channelTitle,
    accountId: channelId,
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    clientId,
    clientSecret,
  });

  return { ok: true, channelName: channelTitle };
}

// ══════════════════════════════════════════════════════════════════════
// TIKTOK (OAUTH 2.0 — Content Posting API v2)
// ══════════════════════════════════════════════════════════════════════

function getTikTokCreds(fallbackOrigin?: string) {
  const clientKey = process.env.TIKTOK_CLIENT_KEY || "";
  const clientSecret = process.env.TIKTOK_CLIENT_SECRET || "";
  const redirectUri = `${getBaseAppUrl(fallbackOrigin)}/api/auth/oauth/tiktok/callback`;
  return { clientKey, clientSecret, redirectUri };
}

export function getTikTokAuthUrl(
  workspaceId: string,
  userId: string,
  fallbackOrigin?: string
): { url: string; error?: string } {
  const { clientKey, clientSecret, redirectUri } = getTikTokCreds(fallbackOrigin);
  if (!clientKey || !clientSecret) {
    return {
      url: "",
      error:
        "TIKTOK_CLIENT_KEY ও TIKTOK_CLIENT_SECRET এখনো .env ফাইলে সেট করা হয়নি। TikTok for Developers থেকে অ্যাপ তৈরি করে বসালে ১-ক্লিকে TikTok কানেক্ট হবে (অথবা নিচে সরাসরি Access Token পেস্ট করতে পারেন)।",
    };
  }

  const state = createOAuthState(workspaceId, userId);
  const params = new URLSearchParams({
    client_key: clientKey,
    response_type: "code",
    scope: "user.info.basic,video.upload,video.publish",
    redirect_uri: redirectUri,
    state,
  });

  return {
    url: `https://www.tiktok.com/v2/auth/authorize/?${params.toString()}`,
  };
}

export async function handleTikTokCallback(params: {
  code: string;
  state: string;
  fallbackOrigin?: string;
}): Promise<{ ok: true; accountName: string } | { ok: false; error: string }> {
  const payload = verifyOAuthState(params.state);
  if (!payload) {
    return { ok: false, error: "OAuth state অবৈধ বা মেয়াদ শেষ হয়ে গেছে। আবার চেষ্টা করুন।" };
  }

  const { clientKey, clientSecret, redirectUri } = getTikTokCreds(params.fallbackOrigin);
  if (!clientKey || !clientSecret) {
    return { ok: false, error: "TIKTOK_CLIENT_KEY / TIKTOK_CLIENT_SECRET অনুপস্থিত।" };
  }

  const tokenRes = await fetch("https://open.tiktokapis.com/v2/oauth/token/", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_key: clientKey,
      client_secret: clientSecret,
      code: params.code,
      grant_type: "authorization_code",
      redirect_uri: redirectUri,
    }),
  });

  const tokenJson = (await tokenRes.json().catch(() => ({}))) as {
    access_token?: string;
    refresh_token?: string;
    open_id?: string;
    error_description?: string;
    error?: string;
  };

  if (!tokenRes.ok || !tokenJson.access_token) {
    return {
      ok: false,
      error: tokenJson.error_description || tokenJson.error || `TikTok token ত্রুটি (${tokenRes.status})`,
    };
  }

  const openId = tokenJson.open_id || `tiktok-${Date.now()}`;
  let displayName = "TikTok Account";
  try {
    const meRes = await fetch(
      "https://open.tiktokapis.com/v2/user/info/?fields=open_id,display_name",
      {
        headers: { Authorization: `Bearer ${tokenJson.access_token}` },
      }
    );
    if (meRes.ok) {
      const meJson = (await meRes.json()) as {
        data?: { user?: { display_name?: string } };
      };
      if (meJson.data?.user?.display_name) displayName = meJson.data.user.display_name;
    }
  } catch {
    // Non-fatal
  }

  await savePublishChannel(payload.workspaceId, {
    platform: "tiktok",
    displayName,
    accountId: openId,
    accessToken: tokenJson.access_token,
    refreshToken: tokenJson.refresh_token,
    defaultPrivacy: "SELF_ONLY",
  });

  return { ok: true, accountName: displayName };
}
