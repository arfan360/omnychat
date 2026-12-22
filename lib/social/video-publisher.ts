import fs from "node:fs/promises";
import { and, eq, inArray } from "drizzle-orm";
import { z } from "zod";
import { channels, aiActivityLog } from "@/db/schema.channels";
import { withTenantContext } from "@/lib/db/rls-context";
import { decryptSecret, encryptSecret } from "@/lib/security/encryption";
import {
  resolveAllowedLocalFile,
  resolveSafeStudioPath,
  classifyFile,
} from "@/lib/agent-studio/workspace-files";

export const SOCIAL_PLATFORMS = ["facebook", "youtube", "whatsapp", "tiktok"] as const;
export type SocialPlatform = (typeof SOCIAL_PLATFORMS)[number];
export const SocialPlatformSchema = z.enum(SOCIAL_PLATFORMS);

export const PLATFORM_META: Record<
  SocialPlatform,
  {
    key: SocialPlatform;
    labelBn: string;
    labelEn: string;
    accountIdLabelBn: string;
    accountIdPlaceholder: string;
    tokenLabelBn: string;
    helpBn: string;
  }
> = {
  facebook: {
    key: "facebook",
    labelBn: "Facebook পেজ",
    labelEn: "Facebook Page",
    accountIdLabelBn: "Facebook Page ID",
    accountIdPlaceholder: "যেমন: 102938475612345",
    tokenLabelBn: "Page Access Token (pages_manage_posts, publish_video)",
    helpBn: "Meta Developers থেকে পেজ অ্যাক্সেস টোকেন দিন। আগে থেকে Channels-এ Facebook পেজ যুক্ত থাকলে সেটিই স্বয়ংক্রিয়ভাবে ব্যবহৃত হবে।",
  },
  youtube: {
    key: "youtube",
    labelBn: "YouTube চ্যানেল",
    labelEn: "YouTube Channel",
    accountIdLabelBn: "Channel ID / নাম",
    accountIdPlaceholder: "যেমন: UCxxxxxxxxxxxxxx",
    tokenLabelBn: "YouTube OAuth Access Token (অথবা Refresh Token)",
    helpBn: "Google Cloud Console থেকে YouTube Data API v3 চালু করে youtube.upload স্কোপসহ OAuth Access Token (বা Refresh Token + Client ID + Client Secret) দিন।",
  },
  whatsapp: {
    key: "whatsapp",
    labelBn: "WhatsApp Business",
    labelEn: "WhatsApp Business",
    accountIdLabelBn: "WhatsApp Phone Number ID",
    accountIdPlaceholder: "যেমন: 109283746501928",
    tokenLabelBn: "WhatsApp Cloud API Access Token",
    helpBn: "Meta WhatsApp Cloud API টোকেন ও Phone Number ID দিন। ভিডিও পাঠানোর সময় প্রাপকের নম্বর (+8801XXXXXXXXX) দিতে হবে।",
  },
  tiktok: {
    key: "tiktok",
    labelBn: "TikTok অ্যাকাউন্ট",
    labelEn: "TikTok Account",
    accountIdLabelBn: "TikTok Open ID / Handle",
    accountIdPlaceholder: "যেমন: @yourchannel",
    tokenLabelBn: "TikTok OAuth Access Token (video.publish / video.upload)",
    helpBn: "TikTok for Developers থেকে Content Posting API v2 (video.publish / video.upload) স্কোপসহ Access Token দিন।",
  },
};

export interface PublishChannelSummary {
  id: string;
  platform: SocialPlatform;
  displayName: string;
  externalAccountId: string | null;
  status: string;
  hasDefaultRecipient: boolean;
  defaultRecipient?: string;
  hasRefreshToken?: boolean;
  defaultPrivacy?: string;
  lastError: string | null;
  lastSyncedAt: string | null;
}

export interface SavePublishChannelInput {
  platform: SocialPlatform;
  displayName: string;
  accountId: string;
  accessToken: string;
  // Optional extra fields per platform (stored encrypted alongside token)
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  defaultRecipient?: string; // WhatsApp E.164 default destination
  defaultPrivacy?: "public" | "unlisted" | "private" | "SELF_ONLY" | "PUBLIC_TO_EVERYONE" | "MUTUAL_FOLLOW_FRIENDS";
}

interface ParsedCredentials {
  accessToken: string;
  refreshToken?: string;
  clientId?: string;
  clientSecret?: string;
  defaultRecipient?: string;
  defaultPrivacy?: string;
}

function parseStoredCredentials(raw: string): ParsedCredentials {
  const trimmed = raw.trim();
  if (trimmed.startsWith("{")) {
    try {
      const obj = JSON.parse(trimmed) as Partial<ParsedCredentials>;
      if (typeof obj.accessToken === "string" || typeof obj.refreshToken === "string") {
        return {
          accessToken: obj.accessToken ?? "",
          refreshToken: obj.refreshToken,
          clientId: obj.clientId,
          clientSecret: obj.clientSecret,
          defaultRecipient: obj.defaultRecipient,
          defaultPrivacy: obj.defaultPrivacy,
        };
      }
    } catch {
      // Fallback to raw token string
    }
  }
  return { accessToken: trimmed };
}

export async function listPublishChannels(workspaceId: string): Promise<PublishChannelSummary[]> {
  const rows = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        id: channels.id,
        channelType: channels.channelType,
        displayName: channels.displayName,
        externalAccountId: channels.externalAccountId,
        encryptedCredentials: channels.encryptedCredentials,
        credentialsIv: channels.credentialsIv,
        credentialsTag: channels.credentialsTag,
        status: channels.status,
        lastError: channels.lastError,
        lastSyncedAt: channels.lastSyncedAt,
      })
      .from(channels)
      .where(
        and(
          eq(channels.workspaceId, workspaceId),
          inArray(channels.channelType, [...SOCIAL_PLATFORMS])
        )
      )
  );

  return rows.map((row) => {
    let hasDefaultRecipient = false;
    let defaultRecipient: string | undefined;
    let hasRefreshToken = false;
    let defaultPrivacy: string | undefined;

    if (row.encryptedCredentials && row.credentialsIv && row.credentialsTag) {
      try {
        const plain = decryptSecret({
          ciphertext: row.encryptedCredentials,
          iv: row.credentialsIv,
          tag: row.credentialsTag,
        });
        const creds = parseStoredCredentials(plain);
        hasDefaultRecipient = Boolean(creds.defaultRecipient);
        defaultRecipient = creds.defaultRecipient;
        hasRefreshToken = Boolean(creds.refreshToken && creds.clientId && creds.clientSecret);
        defaultPrivacy = creds.defaultPrivacy;
      } catch {
        // Ignore undecryptable metadata on listing; real publish will report error honestly
      }
    }

    return {
      id: row.id,
      platform: row.channelType as SocialPlatform,
      displayName: row.displayName,
      externalAccountId: row.externalAccountId,
      status: row.status,
      hasDefaultRecipient,
      defaultRecipient,
      hasRefreshToken,
      defaultPrivacy,
      lastError: row.lastError,
      lastSyncedAt: row.lastSyncedAt ? row.lastSyncedAt.toISOString() : null,
    };
  });
}

export async function savePublishChannel(
  workspaceId: string,
  input: SavePublishChannelInput
): Promise<PublishChannelSummary> {
  const needsJson =
    Boolean(input.refreshToken) ||
    Boolean(input.clientId) ||
    Boolean(input.clientSecret) ||
    Boolean(input.defaultRecipient) ||
    Boolean(input.defaultPrivacy);

  const secretPayload = needsJson
    ? JSON.stringify({
        accessToken: input.accessToken.trim(),
        ...(input.refreshToken?.trim() ? { refreshToken: input.refreshToken.trim() } : {}),
        ...(input.clientId?.trim() ? { clientId: input.clientId.trim() } : {}),
        ...(input.clientSecret?.trim() ? { clientSecret: input.clientSecret.trim() } : {}),
        ...(input.defaultRecipient?.trim() ? { defaultRecipient: input.defaultRecipient.trim() } : {}),
        ...(input.defaultPrivacy ? { defaultPrivacy: input.defaultPrivacy } : {}),
      })
    : input.accessToken.trim();

  const encrypted = encryptSecret(secretPayload);

  const [saved] = await withTenantContext(workspaceId, (tx) =>
    tx
      .insert(channels)
      .values({
        workspaceId,
        channelType: input.platform,
        displayName: input.displayName.trim(),
        externalAccountId: input.accountId.trim(),
        encryptedCredentials: encrypted.ciphertext,
        credentialsIv: encrypted.iv,
        credentialsTag: encrypted.tag,
        status: "connected",
        lastError: null,
        lastSyncedAt: new Date(),
      })
      .onConflictDoUpdate({
        target: [channels.workspaceId, channels.channelType, channels.externalAccountId],
        set: {
          displayName: input.displayName.trim(),
          encryptedCredentials: encrypted.ciphertext,
          credentialsIv: encrypted.iv,
          credentialsTag: encrypted.tag,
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
        lastError: channels.lastError,
        lastSyncedAt: channels.lastSyncedAt,
      })
  );

  return {
    id: saved.id,
    platform: saved.channelType as SocialPlatform,
    displayName: saved.displayName,
    externalAccountId: saved.externalAccountId,
    status: saved.status,
    hasDefaultRecipient: Boolean(input.defaultRecipient?.trim()),
    defaultRecipient: input.defaultRecipient?.trim(),
    hasRefreshToken: Boolean(input.refreshToken && input.clientId && input.clientSecret),
    defaultPrivacy: input.defaultPrivacy,
    lastError: saved.lastError,
    lastSyncedAt: saved.lastSyncedAt ? saved.lastSyncedAt.toISOString() : null,
  };
}

export async function disconnectPublishChannel(
  workspaceId: string,
  channelId: string
): Promise<boolean> {
  const [deleted] = await withTenantContext(workspaceId, (tx) =>
    tx
      .delete(channels)
      .where(and(eq(channels.workspaceId, workspaceId), eq(channels.id, channelId)))
      .returning({ id: channels.id })
  );
  return Boolean(deleted);
}

// ══════════════════════════════════════════════════════════════════════
// REAL OFFICIAL VIDEO UPLOAD API IMPLEMENTATIONS
// ══════════════════════════════════════════════════════════════════════

export interface VideoPublishResult {
  platform: SocialPlatform;
  ok: boolean;
  status: "published" | "not_connected" | "failed" | "missing_recipient";
  accountName?: string;
  postId?: string;
  postUrl?: string;
  error?: string;
}

export interface PublishVideoRequest {
  sourceType: "local" | "studio";
  filePath: string; // Full local path (if local) OR relative studio path (if studio)
  platforms: SocialPlatform[];
  title: string;
  description?: string;
  tags?: string[];
  privacy?: "public" | "unlisted" | "private";
  whatsappRecipient?: string; // E.164 phone number for WhatsApp video message
}

async function resolveVideoBytes(
  workspaceId: string,
  sourceType: "local" | "studio",
  filePath: string
): Promise<{
  bytes: Buffer;
  fileName: string;
  mimeType: string;
  size: number;
  resolvedPath: string;
}> {
  const MAX_PUBLISH_BYTES = 200 * 1024 * 1024; // 200MB safety limit per HTTP upload
  let fullPath: string;
  let fileName: string;
  let mimeType: string;
  let size: number;

  if (sourceType === "local") {
    const info = resolveAllowedLocalFile(filePath);
    fullPath = info.fullPath;
    fileName = info.name;
    mimeType = info.mimeType;
    size = info.size;
  } else {
    const { absPath } = resolveSafeStudioPath(workspaceId, filePath);
    const stat = await fs.stat(absPath);
    if (!stat.isFile()) {
      throw new Error(`স্টুডিওতে এই ফাইলটি পাওয়া যায়নি: ${filePath}`);
    }
    fullPath = absPath;
    fileName = absPath.split(/[\\/]/).pop() || "video.mp4";
    const meta = classifyFile(fileName);
    mimeType = meta.mimeType;
    size = stat.size;
  }

  if (size > MAX_PUBLISH_BYTES) {
    throw new Error("ভিডিওর সাইজ ২০০MB-এর বেশি হওয়ায় সরাসরি আপলোড সীমা অতিক্রম করেছে।");
  }
  if (!mimeType.startsWith("video/") && !/\.(mp4|mov|mkv|webm|avi|m4v|3gp)$/i.test(fileName)) {
    throw new Error(`এটি একটি ভিডিও ফাইল বলে মনে হচ্ছে না: ${fileName}`);
  }

  const bytes = await fs.readFile(fullPath);
  return {
    bytes,
    fileName,
    mimeType: mimeType.startsWith("video/") ? mimeType : "video/mp4",
    size,
    resolvedPath: fullPath,
  };
}

async function uploadToFacebook(
  accountId: string,
  creds: ParsedCredentials,
  video: { bytes: Buffer; fileName: string; mimeType: string },
  title: string,
  description: string
): Promise<VideoPublishResult> {
  if (!accountId || !creds.accessToken) {
    return {
      platform: "facebook",
      ok: false,
      status: "failed",
      error: "Facebook Page ID অথবা Access Token অনুপস্থিত।",
    };
  }
  const form = new FormData();
  const blob = new Blob([new Uint8Array(video.bytes)], { type: video.mimeType });
  form.append("source", blob, video.fileName);
  form.append("title", title.slice(0, 255));
  form.append("description", description.slice(0, 5000));
  form.append("access_token", creds.accessToken);

  const res = await fetch(
    `https://graph-video.facebook.com/v21.0/${encodeURIComponent(accountId)}/videos`,
    {
      method: "POST",
      body: form,
      signal: AbortSignal.timeout(120_000),
    }
  );
  const text = await res.text().catch(() => "");
  if (!res.ok) {
    return {
      platform: "facebook",
      ok: false,
      status: "failed",
      error: `Facebook API ত্রুটি (${res.status}): ${text.slice(0, 400)}`,
    };
  }
  let postId: string | undefined;
  try {
    const parsed = JSON.parse(text) as { id?: string };
    postId = parsed.id;
  } catch {
    // Non-JSON response
  }
  return {
    platform: "facebook",
    ok: true,
    status: "published",
    postId,
    postUrl: postId ? `https://www.facebook.com/${accountId}/videos/${postId}` : undefined,
  };
}

async function refreshYouTubeAccessToken(creds: ParsedCredentials): Promise<string> {
  if (creds.refreshToken && creds.clientId && creds.clientSecret) {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: creds.clientId,
        client_secret: creds.clientSecret,
        refresh_token: creds.refreshToken,
        grant_type: "refresh_token",
      }),
      signal: AbortSignal.timeout(20_000),
    });
    if (res.ok) {
      const json = (await res.json()) as { access_token?: string };
      if (json.access_token) return json.access_token;
    }
  }
  return creds.accessToken;
}

async function uploadToYouTube(
  creds: ParsedCredentials,
  video: { bytes: Buffer; fileName: string; mimeType: string; size: number },
  title: string,
  description: string,
  tags: string[],
  privacy: "public" | "unlisted" | "private"
): Promise<VideoPublishResult> {
  const token = await refreshYouTubeAccessToken(creds);
  if (!token) {
    return {
      platform: "youtube",
      ok: false,
      status: "failed",
      error: "YouTube OAuth Access Token পাওয়া যায়নি (অথবা Refresh Token ব্যর্থ হয়েছে)।",
    };
  }

  // Step 1: Initiate YouTube Data API v3 Resumable Upload session
  const initRes = await fetch(
    "https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status",
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json; charset=UTF-8",
        "X-Upload-Content-Length": String(video.size),
        "X-Upload-Content-Type": video.mimeType,
      },
      body: JSON.stringify({
        snippet: {
          title: title.slice(0, 100),
          description: description.slice(0, 5000),
          tags: tags.slice(0, 20),
          categoryId: "22",
        },
        status: {
          privacyStatus: privacy,
        },
      }),
      signal: AbortSignal.timeout(30_000),
    }
  );

  if (!initRes.ok) {
    const errText = await initRes.text().catch(() => "");
    return {
      platform: "youtube",
      ok: false,
      status: "failed",
      error: `YouTube Init API ত্রুটি (${initRes.status}): ${errText.slice(0, 400)}`,
    };
  }

  const uploadUrl = initRes.headers.get("location");
  if (!uploadUrl) {
    return {
      platform: "youtube",
      ok: false,
      status: "failed",
      error: "YouTube থেকে Resumable Upload URL পাওয়া যায়নি।",
    };
  }

  // Step 2: Upload raw video bytes
  const uploadRes = await fetch(uploadUrl, {
    method: "PUT",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": video.mimeType,
      "Content-Length": String(video.size),
    },
    body: new Uint8Array(video.bytes),
    signal: AbortSignal.timeout(180_000),
  });

  const bodyText = await uploadRes.text().catch(() => "");
  if (!uploadRes.ok) {
    return {
      platform: "youtube",
      ok: false,
      status: "failed",
      error: `YouTube আপলোড ত্রুটি (${uploadRes.status}): ${bodyText.slice(0, 400)}`,
    };
  }

  let videoId: string | undefined;
  try {
    const parsed = JSON.parse(bodyText) as { id?: string };
    videoId = parsed.id;
  } catch {
    // Non-JSON response
  }

  return {
    platform: "youtube",
    ok: true,
    status: "published",
    postId: videoId,
    postUrl: videoId ? `https://youtu.be/${videoId}` : undefined,
  };
}

async function uploadToWhatsApp(
  phoneNumberId: string,
  creds: ParsedCredentials,
  video: { bytes: Buffer; fileName: string; mimeType: string },
  caption: string,
  recipientOverride?: string
): Promise<VideoPublishResult> {
  const recipient = (recipientOverride || creds.defaultRecipient || "").replace(/[^0-9+]/g, "");
  if (!recipient) {
    return {
      platform: "whatsapp",
      ok: false,
      status: "missing_recipient",
      error: "WhatsApp-এ ভিডিও পাঠাতে প্রাপকের ফোন নম্বর (+8801XXXXXXXXX) দিন অথবা সেটিংসে ডিফল্ট নম্বর সেভ করুন।",
    };
  }
  if (!phoneNumberId || !creds.accessToken) {
    return {
      platform: "whatsapp",
      ok: false,
      status: "failed",
      error: "WhatsApp Phone Number ID অথবা Access Token অনুপস্থিত।",
    };
  }

  // Step 1: Upload video to WhatsApp Media API
  const form = new FormData();
  form.append("messaging_product", "whatsapp");
  form.append("type", video.mimeType);
  form.append("file", new Blob([new Uint8Array(video.bytes)], { type: video.mimeType }), video.fileName);

  const mediaRes = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/media`,
    {
      method: "POST",
      headers: { Authorization: `Bearer ${creds.accessToken}` },
      body: form,
      signal: AbortSignal.timeout(90_000),
    }
  );
  const mediaText = await mediaRes.text().catch(() => "");
  if (!mediaRes.ok) {
    return {
      platform: "whatsapp",
      ok: false,
      status: "failed",
      error: `WhatsApp Media Upload ত্রুটি (${mediaRes.status}): ${mediaText.slice(0, 400)}`,
    };
  }
  let mediaId: string | undefined;
  try {
    mediaId = (JSON.parse(mediaText) as { id?: string }).id;
  } catch {
    // Non-JSON response
  }
  if (!mediaId) {
    return {
      platform: "whatsapp",
      ok: false,
      status: "failed",
      error: "WhatsApp Media ID পাওয়া যায়নি।",
    };
  }

  // Step 2: Send video message to recipient
  const msgRes = await fetch(
    `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${creds.accessToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        messaging_product: "whatsapp",
        to: recipient.replace(/^\+/, ""),
        type: "video",
        video: {
          id: mediaId,
          caption: caption.slice(0, 1024),
        },
      }),
      signal: AbortSignal.timeout(30_000),
    }
  );

  const msgText = await msgRes.text().catch(() => "");
  if (!msgRes.ok) {
    return {
      platform: "whatsapp",
      ok: false,
      status: "failed",
      error: `WhatsApp Message API ত্রুটি (${msgRes.status}): ${msgText.slice(0, 400)}`,
    };
  }
  let messageId: string | undefined;
  try {
    messageId = (JSON.parse(msgText) as { messages?: Array<{ id?: string }> }).messages?.[0]?.id;
  } catch {
    // Ignore
  }
  return {
    platform: "whatsapp",
    ok: true,
    status: "published",
    postId: messageId || mediaId,
  };
}

async function uploadToTikTok(
  creds: ParsedCredentials,
  video: { bytes: Buffer; fileName: string; mimeType: string; size: number },
  title: string,
  privacyOverride?: "public" | "unlisted" | "private"
): Promise<VideoPublishResult> {
  if (!creds.accessToken) {
    return {
      platform: "tiktok",
      ok: false,
      status: "failed",
      error: "TikTok Access Token অনুপস্থিত।",
    };
  }

  // Map privacy safely; TikTok requires SELF_ONLY for unaudited sandbox apps
  const privacyLevel =
    creds.defaultPrivacy ||
    (privacyOverride === "public"
      ? "PUBLIC_TO_EVERYONE"
      : privacyOverride === "unlisted"
      ? "MUTUAL_FOLLOW_FRIENDS"
      : "SELF_ONLY");

  const chunkSize = Math.min(video.size, 10 * 1024 * 1024); // 10MB chunks max
  const totalChunkCount = Math.max(1, Math.ceil(video.size / chunkSize));

  // Step 1: Initialize TikTok Content Posting API v2 upload
  const initRes = await fetch("https://open.tiktokapis.com/v2/post/publish/video/init/", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${creds.accessToken}`,
      "Content-Type": "application/json; charset=UTF-8",
    },
    body: JSON.stringify({
      post_info: {
        title: title.slice(0, 2200),
        privacy_level: privacyLevel,
        disable_duet: false,
        disable_comment: false,
        disable_stitch: false,
      },
      source_info: {
        source: "FILE_UPLOAD",
        video_size: video.size,
        chunk_size: chunkSize,
        total_chunk_count: totalChunkCount,
      },
    }),
    signal: AbortSignal.timeout(30_000),
  });

  const initText = await initRes.text().catch(() => "");
  if (!initRes.ok) {
    return {
      platform: "tiktok",
      ok: false,
      status: "failed",
      error: `TikTok Init API ত্রুটি (${initRes.status}): ${initText.slice(0, 400)}`,
    };
  }

  let uploadUrl: string | undefined;
  let publishId: string | undefined;
  try {
    const parsed = JSON.parse(initText) as {
      data?: { upload_url?: string; publish_id?: string };
      error?: { code?: string; message?: string };
    };
    if (parsed.error?.code && parsed.error.code !== "ok") {
      return {
        platform: "tiktok",
        ok: false,
        status: "failed",
        error: `TikTok API ত্রুটি (${parsed.error.code}): ${parsed.error.message || ""}`,
      };
    }
    uploadUrl = parsed.data?.upload_url;
    publishId = parsed.data?.publish_id;
  } catch {
    // Non-JSON response
  }

  if (!uploadUrl) {
    return {
      platform: "tiktok",
      ok: false,
      status: "failed",
      error: "TikTok থেকে upload_url পাওয়া যায়নি।",
    };
  }

  // Step 2: Upload video bytes chunk-by-chunk
  for (let i = 0; i < totalChunkCount; i++) {
    const start = i * chunkSize;
    const end = Math.min(start + chunkSize, video.size);
    const slice = video.bytes.subarray(start, end);
    const putRes = await fetch(uploadUrl, {
      method: "PUT",
      headers: {
        "Content-Type": video.mimeType === "video/mp4" ? "video/mp4" : video.mimeType,
        "Content-Length": String(slice.byteLength),
        "Content-Range": `bytes ${start}-${end - 1}/${video.size}`,
      },
      body: new Uint8Array(slice),
      signal: AbortSignal.timeout(120_000),
    });
    if (!putRes.ok && putRes.status !== 201 && putRes.status !== 206) {
      const errBody = await putRes.text().catch(() => "");
      return {
        platform: "tiktok",
        ok: false,
        status: "failed",
        error: `TikTok চাঙ্ক আপলোড ত্রুটি (${putRes.status}): ${errBody.slice(0, 300)}`,
      };
    }
  }

  return {
    platform: "tiktok",
    ok: true,
    status: "published",
    postId: publishId,
  };
}

export async function publishVideoToPlatforms(
  workspaceId: string,
  req: PublishVideoRequest,
  actorEmail?: string
): Promise<{
  fileName: string;
  fileSize: number;
  resolvedPath: string;
  results: VideoPublishResult[];
}> {
  const uniquePlatforms = Array.from(new Set(req.platforms));
  const video = await resolveVideoBytes(workspaceId, req.sourceType, req.filePath);

  const channelRows = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        id: channels.id,
        channelType: channels.channelType,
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
          inArray(channels.channelType, uniquePlatforms)
        )
      )
  );

  const caption = req.description?.trim() || req.title.trim();
  const tags = req.tags ?? [];
  const privacy = req.privacy ?? "private";

  const results = await Promise.all(
    uniquePlatforms.map(async (platform): Promise<VideoPublishResult> => {
      const row = channelRows.find((r) => r.channelType === platform && r.status === "connected");
      if (!row || !row.encryptedCredentials || !row.credentialsIv || !row.credentialsTag) {
        return {
          platform,
          ok: false,
          status: "not_connected",
          error: `${PLATFORM_META[platform].labelBn} এখনো সংযুক্ত নয়। Command Agent-এর "ভিডিও API" ট্যাব থেকে Access Token যুক্ত করুন।`,
        };
      }

      let creds: ParsedCredentials;
      try {
        const plain = decryptSecret({
          ciphertext: row.encryptedCredentials,
          iv: row.credentialsIv,
          tag: row.credentialsTag,
        });
        creds = parseStoredCredentials(plain);
      } catch {
        return {
          platform,
          ok: false,
          status: "failed",
          accountName: row.displayName,
          error: `${PLATFORM_META[platform].labelBn}-এর সংরক্ষিত টোকেন ডিক্রিপ্ট করা যায়নি। পুনরায় কানেক্ট করুন।`,
        };
      }

      try {
        let outcome: VideoPublishResult;
        switch (platform) {
          case "facebook":
            outcome = await uploadToFacebook(row.externalAccountId || "", creds, video, req.title, caption);
            break;
          case "youtube":
            outcome = await uploadToYouTube(creds, video, req.title, caption, tags, privacy);
            break;
          case "whatsapp":
            outcome = await uploadToWhatsApp(
              row.externalAccountId || "",
              creds,
              video,
              caption,
              req.whatsappRecipient
            );
            break;
          case "tiktok":
            outcome = await uploadToTikTok(creds, video, req.title, req.privacy);
            break;
        }
        outcome.accountName = row.displayName;

        // Update channel sync status honestly
        await withTenantContext(workspaceId, (tx) =>
          tx
            .update(channels)
            .set({
              lastError: outcome.ok ? null : outcome.error ?? "Upload failed",
              lastSyncedAt: outcome.ok ? new Date() : undefined,
              updatedAt: new Date(),
            })
            .where(and(eq(channels.workspaceId, workspaceId), eq(channels.id, row.id)))
        ).catch(() => {});

        return outcome;
      } catch (err) {
        return {
          platform,
          ok: false,
          status: "failed",
          accountName: row.displayName,
          error: err instanceof Error ? err.message : String(err),
        };
      }
    })
  );

  const succeeded = results.filter((r) => r.ok).length;
  await withTenantContext(workspaceId, (tx) =>
    tx.insert(aiActivityLog).values({
      workspaceId,
      actionLabel: `ভিডিও পাবলিশ: ${video.fileName}`,
      toolName: "publish_video_to_platforms",
      status: succeeded === results.length ? "success" : succeeded > 0 ? "partial" : "failed",
      detail: {
        fileName: video.fileName,
        sourceType: req.sourceType,
        platforms: uniquePlatforms,
        results,
        actorEmail: actorEmail ?? "agent",
      },
    })
  ).catch(() => {});

  return {
    fileName: video.fileName,
    fileSize: video.size,
    resolvedPath: video.resolvedPath,
    results,
  };
}
