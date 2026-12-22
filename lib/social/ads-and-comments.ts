import { and, desc, eq, inArray } from "drizzle-orm";
import { channels, aiActivityLog } from "@/db/schema.channels";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { withTenantContext } from "@/lib/db/rls-context";
import { decryptSecret, encryptSecret } from "@/lib/security/encryption";
import { replyToFacebookComment, sendPrivateReplyToComment } from "@/lib/meta/client";

export const AD_PLATFORMS = ["facebook_ads", "tiktok_ads", "google_ads"] as const;
export type AdPlatform = (typeof AD_PLATFORMS)[number];

export interface OfficialBillingLink {
  platform: AdPlatform;
  labelBn: string;
  url: string;
  noteBn: string;
}

/**
 * Direct official encrypted billing pages.
 * SECURITY RULE: Users MUST add bank cards/payment methods ONLY on the official
 * platform checkout page — never paste/upload card numbers, CVV, or PIN in chat.
 */
export const OFFICIAL_BILLING_LINKS: OfficialBillingLink[] = [
  {
    platform: "facebook_ads",
    labelBn: "Meta (Facebook / Instagram) Ads Billing",
    url: "https://business.facebook.com/billing_hub/",
    noteBn: "Facebook ও Instagram অ্যাডের কার্ড সরাসরি Meta-এর অফিসিয়াল নিরাপদ বিলিং পেজে যুক্ত করুন।",
  },
  {
    platform: "google_ads",
    labelBn: "Google / YouTube Ads Billing",
    url: "https://ads.google.com/aw/billing/summary",
    noteBn: "YouTube ও Google অ্যাডের কার্ড সরাসরি Google-এর অফিসিয়াল বিলিং পেজে যুক্ত করুন।",
  },
  {
    platform: "tiktok_ads",
    labelBn: "TikTok Ads Payment",
    url: "https://ads.tiktok.com/i18n/perf/payment",
    noteBn: "TikTok অ্যাডের কার্ড বা ব্যালেন্স সরাসরি TikTok Ads Manager-এ যুক্ত করুন।",
  },
];

async function getFacebookPageCreds(workspaceId: string): Promise<{
  pageId: string;
  accessToken: string;
  displayName: string;
} | null> {
  const [row] = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        displayName: channels.displayName,
        externalAccountId: channels.externalAccountId,
        encryptedCredentials: channels.encryptedCredentials,
        credentialsIv: channels.credentialsIv,
        credentialsTag: channels.credentialsTag,
        status: channels.status,
      })
      .from(channels)
      .where(
        and(
          eq(channels.workspaceId, workspaceId),
          eq(channels.channelType, "facebook"),
          eq(channels.status, "connected")
        )
      )
      .limit(1)
  );
  if (!row || !row.externalAccountId || !row.encryptedCredentials || !row.credentialsIv || !row.credentialsTag) {
    return null;
  }
  const raw = decryptSecret({
    ciphertext: row.encryptedCredentials,
    iv: row.credentialsIv,
    tag: row.credentialsTag,
  });
  let accessToken = raw.trim();
  if (accessToken.startsWith("{")) {
    try {
      const parsed = JSON.parse(accessToken) as { accessToken?: string };
      if (parsed.accessToken) accessToken = parsed.accessToken;
    } catch {
      // keep raw
    }
  }
  return { pageId: row.externalAccountId, accessToken, displayName: row.displayName };
}

// ══════════════════════════════════════════════════════════════════════
// FACEBOOK PAGE POSTING & COMMENT REPLIES (Meta Graph API v21.0)
// ══════════════════════════════════════════════════════════════════════

export async function createFacebookPagePost(
  workspaceId: string,
  params: { message: string; link?: string; imageUrl?: string }
): Promise<
  | { ok: true; postId: string; postUrl?: string; pageName: string }
  | { ok: false; status: "not_connected" | "failed"; error: string }
> {
  const creds = await getFacebookPageCreds(workspaceId);
  if (!creds) {
    return {
      ok: false,
      status: "not_connected",
      error: "Facebook পেজ সংযুক্ত নয়। '/command-agent?tab=video' বা '/channels' পেজে পেজ কানেক্ট করুন।",
    };
  }

  try {
    let endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(creds.pageId)}/feed`;
    const body: Record<string, string> = { access_token: creds.accessToken };

    if (params.imageUrl?.trim()) {
      endpoint = `https://graph.facebook.com/v21.0/${encodeURIComponent(creds.pageId)}/photos`;
      body.url = params.imageUrl.trim();
      body.caption = params.message.trim();
    } else {
      body.message = params.message.trim();
      if (params.link?.trim()) body.link = params.link.trim();
    }

    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(25_000),
    });

    const text = await res.text().catch(() => "");
    if (!res.ok) {
      return {
        ok: false,
        status: "failed",
        error: `Facebook Post API ত্রুটি (${res.status}): ${text.slice(0, 350)}`,
      };
    }

    let postId = "";
    try {
      const json = JSON.parse(text) as { id?: string; post_id?: string };
      postId = json.post_id || json.id || "";
    } catch {
      // Non-JSON response
    }

    await withTenantContext(workspaceId, (tx) =>
      tx.insert(aiActivityLog).values({
        workspaceId,
        actionLabel: `Facebook পোস্ট প্রকাশিত`,
        toolName: "facebook_create_post",
        status: "success",
        detail: { pageName: creds.displayName, postId, preview: params.message.slice(0, 120) },
      })
    ).catch(() => {});

    return {
      ok: true,
      postId,
      pageName: creds.displayName,
      postUrl: postId ? `https://www.facebook.com/${postId}` : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function listFacebookPostsAndComments(
  workspaceId: string,
  limit = 5
): Promise<
  | {
      ok: true;
      pageName: string;
      posts: Array<{
        id: string;
        message: string;
        createdTime: string;
        comments: Array<{ id: string; fromName: string; message: string; createdTime: string }>;
      }>;
    }
  | { ok: false; status: "not_connected" | "failed"; error: string }
> {
  const creds = await getFacebookPageCreds(workspaceId);
  if (!creds) {
    return {
      ok: false,
      status: "not_connected",
      error: "Facebook পেজ সংযুক্ত নয়।",
    };
  }

  try {
    const url = new URL(`https://graph.facebook.com/v21.0/${encodeURIComponent(creds.pageId)}/posts`);
    url.searchParams.set("fields", "id,message,created_time,comments.limit(10){id,from,message,created_time}");
    url.searchParams.set("limit", String(Math.min(Math.max(limit, 1), 15)));
    url.searchParams.set("access_token", creds.accessToken);

    const res = await fetch(url.toString(), { signal: AbortSignal.timeout(20_000) });
    const json = (await res.json().catch(() => ({}))) as {
      data?: Array<{
        id: string;
        message?: string;
        created_time?: string;
        comments?: {
          data?: Array<{
            id: string;
            from?: { name?: string };
            message?: string;
            created_time?: string;
          }>;
        };
      }>;
      error?: { message?: string };
    };

    if (!res.ok) {
      return {
        ok: false,
        status: "failed",
        error: json.error?.message || `Facebook API ত্রুটি (${res.status})`,
      };
    }

    return {
      ok: true,
      pageName: creds.displayName,
      posts: (json.data ?? []).map((p) => ({
        id: p.id,
        message: p.message || "(ছবি/ভিডিও পোস্ট)",
        createdTime: p.created_time || "",
        comments: (p.comments?.data ?? []).map((c) => ({
          id: c.id,
          fromName: c.from?.name || "Customer",
          message: c.message || "",
          createdTime: c.created_time || "",
        })),
      })),
    };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

export async function replyToFacebookPostComment(
  workspaceId: string,
  params: { commentId: string; message: string; sendPrivateReply?: boolean }
): Promise<
  | { ok: true; publicReplied: boolean; privateReplied: boolean }
  | { ok: false; error: string }
> {
  const creds = await getFacebookPageCreds(workspaceId);
  if (!creds) {
    return { ok: false, error: "Facebook পেজ সংযুক্ত নয়।" };
  }

  const publicReplied = await replyToFacebookComment(creds.accessToken, params.commentId, params.message);
  let privateReplied = false;
  if (params.sendPrivateReply) {
    privateReplied = await sendPrivateReplyToComment(creds.accessToken, params.commentId, params.message);
  }

  if (!publicReplied && !privateReplied) {
    return { ok: false, error: "কমেন্টের উত্তর পাঠানো যায়নি (টোকেনে pages_manage_engagement স্কোপ আছে কিনা যাচাই করুন)।" };
  }

  await withTenantContext(workspaceId, (tx) =>
    tx.insert(aiActivityLog).values({
      workspaceId,
      actionLabel: "Facebook কমেন্টের উত্তর দেওয়া হয়েছে",
      toolName: "facebook_reply_comment",
      status: "success",
      detail: { commentId: params.commentId, publicReplied, privateReplied },
    })
  ).catch(() => {});

  return { ok: true, publicReplied, privateReplied };
}

// ══════════════════════════════════════════════════════════════════════
// PAID ADS APPROVAL QUEUE & REAL API LAUNCHER
// Mandatory Rule: Every paid ad campaign starts as PENDING in pending_ai_actions.
// Zero real money is spent until the owner explicitly approves & launches!
// ══════════════════════════════════════════════════════════════════════

export interface AdDraftPayload {
  platform: AdPlatform;
  campaignName: string;
  objective: "traffic" | "messages" | "sales" | "video_views" | "leads";
  dailyBudget: number;
  currency: string;
  durationDays: number;
  targetAudience: string;
  adCopy: string;
  destinationUrl?: string;
  mediaPath?: string;
}

export async function createAdCampaignDraft(
  workspaceId: string,
  payload: AdDraftPayload
) {
  const summary = `${payload.platform.replace("_ads", "").toUpperCase()} অ্যাড: "${payload.campaignName}" — দৈনিক ${payload.dailyBudget} ${payload.currency} × ${payload.durationDays} দিন (মোট ${(payload.dailyBudget * payload.durationDays).toFixed(0)} ${payload.currency})`;

  const [created] = await withTenantContext(workspaceId, (tx) =>
    tx
      .insert(pendingAiActions)
      .values({
        workspaceId,
        toolName: "launch_paid_ad_campaign",
        requestedScope: "ads.spend",
        actionSummary: summary,
        payload,
        status: "pending",
        expiresAt: new Date(Date.now() + 7 * 24 * 60 * 60 * 1000),
      })
      .returning({
        id: pendingAiActions.id,
        actionSummary: pendingAiActions.actionSummary,
        status: pendingAiActions.status,
        payload: pendingAiActions.payload,
        createdAt: pendingAiActions.createdAt,
      })
  );

  await withTenantContext(workspaceId, (tx) =>
    tx.insert(aiActivityLog).values({
      workspaceId,
      actionLabel: `অ্যাড ড্রাফট অনুমোদনের অপেক্ষায়: ${payload.campaignName}`,
      toolName: "create_ad_campaign_draft",
      status: "needs_approval",
      detail: { actionId: created.id, platform: payload.platform, dailyBudget: payload.dailyBudget },
    })
  ).catch(() => {});

  return created;
}

export async function listAdAccounts(workspaceId: string) {
  const rows = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        id: channels.id,
        channelType: channels.channelType,
        displayName: channels.displayName,
        externalAccountId: channels.externalAccountId,
        status: channels.status,
        lastError: channels.lastError,
      })
      .from(channels)
      .where(and(eq(channels.workspaceId, workspaceId), inArray(channels.channelType, [...AD_PLATFORMS])))
  );
  return rows;
}

export async function saveAdAccount(
  workspaceId: string,
  params: {
    platform: AdPlatform;
    displayName: string;
    adAccountId: string;
    accessToken: string;
    developerToken?: string; // for Google Ads
  }
) {
  const secretStr = params.developerToken?.trim()
    ? JSON.stringify({ accessToken: params.accessToken.trim(), developerToken: params.developerToken.trim() })
    : params.accessToken.trim();
  const enc = encryptSecret(secretStr);

  const [saved] = await withTenantContext(workspaceId, (tx) =>
    tx
      .insert(channels)
      .values({
        workspaceId,
        channelType: params.platform,
        displayName: params.displayName.trim(),
        externalAccountId: params.adAccountId.trim(),
        encryptedCredentials: enc.ciphertext,
        credentialsIv: enc.iv,
        credentialsTag: enc.tag,
        status: "connected",
        lastError: null,
        lastSyncedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [channels.workspaceId, channels.channelType, channels.externalAccountId],
        set: {
          displayName: params.displayName.trim(),
          encryptedCredentials: enc.ciphertext,
          credentialsIv: enc.iv,
          credentialsTag: enc.tag,
          status: "connected",
          lastError: null,
          lastSyncedAt: new Date(),
          updatedAt: new Date(),
        },
      })
      .returning({
        id: channels.id,
        channelType: channels.channelType,
        displayName: channels.displayName,
        externalAccountId: channels.externalAccountId,
        status: channels.status,
      })
  );
  return saved;
}

export async function listAdDrafts(workspaceId: string) {
  return withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        id: pendingAiActions.id,
        toolName: pendingAiActions.toolName,
        actionSummary: pendingAiActions.actionSummary,
        payload: pendingAiActions.payload,
        status: pendingAiActions.status,
        createdAt: pendingAiActions.createdAt,
        decidedAt: pendingAiActions.decidedAt,
      })
      .from(pendingAiActions)
      .where(
        and(
          eq(pendingAiActions.workspaceId, workspaceId),
          eq(pendingAiActions.toolName, "launch_paid_ad_campaign")
        )
      )
      .orderBy(desc(pendingAiActions.createdAt))
      .limit(30)
  );
}

export async function decideAdDraft(
  workspaceId: string,
  userId: string,
  actionId: string,
  decision: "approve_launch" | "reject"
): Promise<{
  ok: boolean;
  status: string;
  campaignId?: string;
  message: string;
  billingUrl?: string;
}> {
  const [action] = await withTenantContext(workspaceId, (tx) =>
    tx
      .select()
      .from(pendingAiActions)
      .where(
        and(
          eq(pendingAiActions.id, actionId),
          eq(pendingAiActions.workspaceId, workspaceId),
          eq(pendingAiActions.toolName, "launch_paid_ad_campaign")
        )
      )
      .limit(1)
  );

  if (!action) {
    return { ok: false, status: "not_found", message: "অ্যাড ড্রাফটটি পাওয়া যায়নি।" };
  }
  if (action.status !== "pending") {
    return { ok: false, status: action.status, message: `এই অ্যাডটি ইতিমধ্যেই ${action.status} করা হয়েছে।` };
  }

  if (decision === "reject") {
    await withTenantContext(workspaceId, (tx) =>
      tx
        .update(pendingAiActions)
        .set({ status: "rejected", decidedBy: userId, decidedAt: new Date() })
        .where(and(eq(pendingAiActions.id, actionId), eq(pendingAiActions.workspaceId, workspaceId)))
    );
    return { ok: true, status: "rejected", message: "অ্যাড ক্যাম্পেইনটি বাতিল করা হয়েছে (কোনো টাকা কাটা হয়নি)।" };
  }

  const payload = action.payload as AdDraftPayload;
  const billingLink = OFFICIAL_BILLING_LINKS.find((b) => b.platform === payload.platform)?.url;

  const [adAcc] = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        id: channels.id,
        externalAccountId: channels.externalAccountId,
        encryptedCredentials: channels.encryptedCredentials,
        credentialsIv: channels.credentialsIv,
        credentialsTag: channels.credentialsTag,
      })
      .from(channels)
      .where(
        and(
          eq(channels.workspaceId, workspaceId),
          eq(channels.channelType, payload.platform),
          eq(channels.status, "connected")
        )
      )
      .limit(1)
  );

  if (!adAcc || !adAcc.externalAccountId || !adAcc.encryptedCredentials || !adAcc.credentialsIv || !adAcc.credentialsTag) {
    return {
      ok: false,
      status: "not_connected",
      message: `${payload.platform} অ্যাড অ্যাকাউন্ট এখনো সংযুক্ত নয়। অনুমোদন পেন্ডিং রাখা হয়েছে — নিচ থেকে Ads API ও অফিসিয়াল বিলিং পেজে কার্ড যুক্ত করে আবার অনুমোদন দিন।`,
      billingUrl: billingLink,
    };
  }

  const rawSecret = decryptSecret({
    ciphertext: adAcc.encryptedCredentials,
    iv: adAcc.credentialsIv,
    tag: adAcc.credentialsTag,
  });
  let accessToken = rawSecret.trim();
  if (accessToken.startsWith("{")) {
    try {
      const parsed = JSON.parse(accessToken) as { accessToken?: string };
      if (parsed.accessToken) accessToken = parsed.accessToken;
    } catch {
      // keep raw
    }
  }

  let campaignId = "";
  try {
    if (payload.platform === "facebook_ads") {
      const actId = adAcc.externalAccountId.replace(/^act_/i, "");
      const objMap: Record<AdDraftPayload["objective"], string> = {
        traffic: "OUTCOME_TRAFFIC",
        messages: "OUTCOME_ENGAGEMENT",
        sales: "OUTCOME_SALES",
        video_views: "OUTCOME_ENGAGEMENT",
        leads: "OUTCOME_LEADS",
      };
      const res = await fetch(`https://graph.facebook.com/v21.0/act_${encodeURIComponent(actId)}/campaigns`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: payload.campaignName,
          objective: objMap[payload.objective] || "OUTCOME_TRAFFIC",
          status: "PAUSED", // Always created paused for final billing safety check in Meta Ads Manager
          special_ad_categories: [],
          access_token: accessToken,
        }),
        signal: AbortSignal.timeout(25_000),
      });
      const text = await res.text().catch(() => "");
      if (!res.ok) {
        return {
          ok: false,
          status: "failed",
          message: `Meta Marketing API ত্রুটি (${res.status}): ${text.slice(0, 350)}`,
          billingUrl: billingLink,
        };
      }
      campaignId = (JSON.parse(text) as { id?: string }).id || "";
    } else if (payload.platform === "tiktok_ads") {
      const objMap: Record<AdDraftPayload["objective"], string> = {
        traffic: "TRAFFIC",
        messages: "LEAD_GENERATION",
        sales: "CONVERSIONS",
        video_views: "VIDEO_VIEWS",
        leads: "LEAD_GENERATION",
      };
      const res = await fetch("https://business-api.tiktok.com/open_api/v1.3/campaign/create/", {
        method: "POST",
        headers: {
          "Access-Token": accessToken,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          advertiser_id: adAcc.externalAccountId,
          campaign_name: payload.campaignName,
          objective_type: objMap[payload.objective] || "TRAFFIC",
          budget_mode: "BUDGET_MODE_DAY",
          budget: Math.max(20, payload.dailyBudget),
          operation_status: "DISABLE", // Safe paused draft until verified in TikTok Ads Manager
        }),
        signal: AbortSignal.timeout(25_000),
      });
      const json = (await res.json().catch(() => ({}))) as {
        code?: number;
        message?: string;
        data?: { campaign_id?: string };
      };
      if (!res.ok || (json.code && json.code !== 0)) {
        return {
          ok: false,
          status: "failed",
          message: `TikTok Ads API ত্রুটি: ${json.message || res.status}`,
          billingUrl: billingLink,
        };
      }
      campaignId = json.data?.campaign_id || "";
    } else {
      return {
        ok: false,
        status: "manual_step_required",
        message:
          "Google / YouTube Ads API-তে লাইভ ক্যাম্পেইন চালাতে Google Ads Developer Token ও Billing Verification প্রয়োজন। নিচের Google Ads Billing লিংক থেকে কার্ড ও ক্যাম্পেইন চূড়ান্ত করুন।",
        billingUrl: billingLink,
      };
    }

    await withTenantContext(workspaceId, (tx) =>
      tx
        .update(pendingAiActions)
        .set({ status: "approved", decidedBy: userId, decidedAt: new Date() })
        .where(and(eq(pendingAiActions.id, actionId), eq(pendingAiActions.workspaceId, workspaceId)))
    );

    await withTenantContext(workspaceId, (tx) =>
      tx.insert(aiActivityLog).values({
        workspaceId,
        actionLabel: `অ্যাড ক্যাম্পেইন অনুমোদিত ও ড্রাফট তৈরি: ${payload.campaignName}`,
        toolName: "launch_paid_ad_campaign",
        status: "success",
        detail: { platform: payload.platform, campaignId, mode: "PAUSED_SAFE" },
      })
    ).catch(() => {});

    return {
      ok: true,
      status: "approved",
      campaignId,
      billingUrl: billingLink,
      message: `অ্যাড ক্যাম্পেইনটি অফিসিয়াল API-তে তৈরি হয়েছে (ID: ${campaignId || "created"}) এবং নিরাপদভাবে PAUSED অবস্থায় রাখা হয়েছে। অফিসিয়াল Ads Manager-এ বিলিং দেখে চালু (Active) করুন।`,
    };
  } catch (err) {
    return {
      ok: false,
      status: "failed",
      message: err instanceof Error ? err.message : String(err),
      billingUrl: billingLink,
    };
  }
}
