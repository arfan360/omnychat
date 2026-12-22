import crypto from "node:crypto";

/**
 * Meta (Facebook & Instagram) OAuth 2.0 Client.
 *
 * Implements the 1-Click Connect flow:
 * 1. Generate secure authorization URL with CSRF-protected state.
 * 2. Exchange authorization code for short-lived user token.
 * 3. Upgrade short-lived token to 60-day long-lived token via `fb_exchange_token`.
 * 4. Query Meta Graph API `/me/accounts` to automatically discover all managed
 *    Facebook Pages and their linked Instagram Professional/Business accounts.
 * 5. Page Access Tokens derived from a long-lived user token never expire.
 */

export interface MetaPageAccount {
  id: string;
  name: string;
  access_token: string;
  category?: string;
  instagram_business_account?: {
    id: string;
    username?: string;
    name?: string;
  };
}

export interface MetaOAuthState {
  workspaceId: string;
  userId: string;
  nonce: string;
  timestamp: number;
}

function getAppCredentials() {
  const appId = process.env.META_APP_ID || process.env.FACEBOOK_APP_ID || "";
  const appSecret = process.env.META_APP_SECRET || process.env.FACEBOOK_APP_SECRET || "";
  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const redirectUri = `${appUrl.replace(/\/+$/, "")}/api/auth/oauth/facebook/callback`;

  return { appId, appSecret, appUrl, redirectUri };
}

function getSigningKey(): string {
  const key = process.env.SESSION_SECRET || process.env.ENCRYPTION_MASTER_KEY;
  if (!key || key.trim().length < 16) {
    throw new Error("SESSION_SECRET or ENCRYPTION_MASTER_KEY must be configured for Meta OAuth state signing.");
  }
  return key;
}

/**
 * Creates a signed state string containing workspaceId and nonce.
 */
export function createOAuthState(workspaceId: string, userId: string): string {
  const payload: MetaOAuthState = {
    workspaceId,
    userId,
    nonce: crypto.randomBytes(16).toString("hex"),
    timestamp: Date.now(),
  };
  const json = JSON.stringify(payload);
  const data = Buffer.from(json).toString("base64url");
  const signature = crypto.createHmac("sha256", getSigningKey()).update(data).digest("base64url");
  return `${data}.${signature}`;
}

/**
 * Validates and decodes the OAuth state parameter.
 */
export function verifyOAuthState(state: string): MetaOAuthState | null {
  try {
    const [data, signature] = state.split(".");
    if (!data || !signature) return null;

    const expectedSig = crypto.createHmac("sha256", getSigningKey()).update(data).digest("base64url");
    if (!crypto.timingSafeEqual(Buffer.from(signature), Buffer.from(expectedSig))) {
      return null;
    }

    const payload = JSON.parse(Buffer.from(data, "base64url").toString("utf8")) as MetaOAuthState;
    // Reject missing, non-finite, future (>60s skew), or expired (>15 min) timestamps
    if (typeof payload.timestamp !== "number" || !Number.isFinite(payload.timestamp)) {
      return null;
    }
    const ageMs = Date.now() - payload.timestamp;
    if (ageMs < -60_000 || ageMs > 15 * 60 * 1000) {
      return null;
    }
    if (!payload.workspaceId || !payload.userId) return null;
    return payload;
  } catch {
    return null;
  }
}

/**
 * Builds the Meta OAuth Dialog URL.
 */
export function getMetaAuthDialogUrl(
  workspaceId: string,
  userId: string,
  opts?: { includeVideoScopes?: boolean; returnTo?: string }
): { url: string; error?: string } {
  const { appId, redirectUri } = getAppCredentials();
  if (!appId) {
    return {
      url: "",
      error: "META_APP_ID (or FACEBOOK_APP_ID) is not configured in the environment.",
    };
  }

  const state = createOAuthState(workspaceId, userId);
  const scopes = [
    "pages_show_list",
    "pages_messaging",
    "pages_manage_metadata",
    "pages_read_engagement",
    "pages_manage_engagement",
    "instagram_basic",
    "instagram_manage_messages",
    "public_profile",
    ...(opts?.includeVideoScopes ? ["pages_manage_posts", "publish_video"] : []),
  ].join(",");

  const params = new URLSearchParams({
    client_id: appId,
    redirect_uri: redirectUri,
    state,
    scope: scopes,
    response_type: "code",
  });

  return {
    url: `https://www.facebook.com/v21.0/dialog/oauth?${params.toString()}`,
  };
}

/**
 * Exchanges the code for user tokens and discovers managed Pages & Instagram accounts.
 */
export async function exchangeMetaCodeForAccounts(code: string): Promise<{
  ok: boolean;
  pages?: MetaPageAccount[];
  userAccessToken?: string;
  error?: string;
}> {
  const { appId, appSecret, redirectUri } = getAppCredentials();
  if (!appId || !appSecret) {
    return { ok: false, error: "META_APP_ID / META_APP_SECRET credentials missing." };
  }

  try {
    // 1. Exchange authorization code for short-lived token
    const tokenUrl = new URL("https://graph.facebook.com/v21.0/oauth/access_token");
    tokenUrl.searchParams.set("client_id", appId);
    tokenUrl.searchParams.set("redirect_uri", redirectUri);
    tokenUrl.searchParams.set("client_secret", appSecret);
    tokenUrl.searchParams.set("code", code);

    const tokenRes = await fetch(tokenUrl.toString(), { method: "GET" });
    const tokenData = await tokenRes.json();

    if (!tokenRes.ok || !tokenData.access_token) {
      return {
        ok: false,
        error: tokenData?.error?.message || `Failed to exchange token (${tokenRes.status})`,
      };
    }

    const shortLivedToken = tokenData.access_token;

    // 2. Upgrade to 60-day long-lived user token
    const upgradeUrl = new URL("https://graph.facebook.com/v21.0/oauth/access_token");
    upgradeUrl.searchParams.set("grant_type", "fb_exchange_token");
    upgradeUrl.searchParams.set("client_id", appId);
    upgradeUrl.searchParams.set("client_secret", appSecret);
    upgradeUrl.searchParams.set("fb_exchange_token", shortLivedToken);

    const upgradeRes = await fetch(upgradeUrl.toString(), { method: "GET", signal: AbortSignal.timeout(15_000) });
    const upgradeData = await upgradeRes.json().catch(() => ({}));
    if (!upgradeRes.ok || !upgradeData.access_token) {
      return {
        ok: false,
        error: upgradeData?.error?.message || `Failed to upgrade Meta token to long-lived (${upgradeRes.status})`,
      };
    }
    const longLivedToken = upgradeData.access_token;

    // 3. Fetch managed Facebook Pages & linked Instagram Accounts
    const accountsUrl = new URL("https://graph.facebook.com/v21.0/me/accounts");
    accountsUrl.searchParams.set(
      "fields",
      "id,name,access_token,category,instagram_business_account{id,username,name}"
    );
    accountsUrl.searchParams.set("access_token", longLivedToken);

    const accountsRes = await fetch(accountsUrl.toString(), { method: "GET" });
    const accountsData = await accountsRes.json();

    if (!accountsRes.ok || !Array.isArray(accountsData.data)) {
      return {
        ok: false,
        error: accountsData?.error?.message || "Failed to retrieve Facebook Pages from Meta Graph API.",
      };
    }

    return {
      ok: true,
      pages: accountsData.data as MetaPageAccount[],
      userAccessToken: longLivedToken,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
