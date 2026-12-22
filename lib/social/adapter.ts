/**
 * lib/social/adapter.ts
 *
 * Universal 10-Platform Social Media Adapter interface & honest capability registry.
 * Unifies Messenger, Instagram, WhatsApp, YouTube, TikTok, Telegram, LinkedIn,
 * X (Twitter), Pinterest, Threads, and Website Chat under one modular contract.
 */

export type SocialPlatform =
  | "facebook"
  | "instagram"
  | "whatsapp"
  | "youtube"
  | "tiktok"
  | "telegram"
  | "linkedin"
  | "x"
  | "pinterest"
  | "threads"
  | "website_chat";

export interface PlatformCapabilities {
  platform: SocialPlatform;
  label: string;
  supportsDM: boolean;
  supportsComments: boolean;
  supportsPostPublish: boolean;
  supportsVideoUpload: boolean;
  supportsCarousel: boolean;
  integrationStatus: "live_code" | "oauth_partial" | "planned_adapter";
  requiredEnvKeys: string[];
}

export interface SocialAdapter {
  readonly platform: SocialPlatform;
  getCapabilities(): PlatformCapabilities;
  publishPost(params: {
    workspaceId: string;
    channelId: string;
    caption: string;
    mediaUrls: string[];
    scheduledAt?: Date;
  }): Promise<{ ok: boolean; externalPostId?: string; error?: string }>;
  replyComment(params: {
    workspaceId: string;
    channelId: string;
    externalCommentId: string;
    text: string;
  }): Promise<{ ok: boolean; error?: string }>;
  sendMessage(params: {
    workspaceId: string;
    channelId: string;
    recipientId: string;
    text: string;
    imageUrl?: string;
  }): Promise<{ ok: boolean; error?: string }>;
}

export const SOCIAL_PLATFORM_REGISTRY: Record<SocialPlatform, PlatformCapabilities> = {
  facebook: {
    platform: "facebook",
    label: "Facebook & Messenger",
    supportsDM: true,
    supportsComments: true,
    supportsPostPublish: true,
    supportsVideoUpload: true,
    supportsCarousel: true,
    integrationStatus: "live_code",
    requiredEnvKeys: ["META_APP_ID", "META_APP_SECRET", "FACEBOOK_WEBHOOK_VERIFY_TOKEN"],
  },
  instagram: {
    platform: "instagram",
    label: "Instagram",
    supportsDM: true,
    supportsComments: false,
    supportsPostPublish: false,
    supportsVideoUpload: false,
    supportsCarousel: false,
    integrationStatus: "live_code",
    requiredEnvKeys: ["META_APP_ID", "META_APP_SECRET", "FACEBOOK_WEBHOOK_VERIFY_TOKEN"],
  },
  whatsapp: {
    platform: "whatsapp",
    label: "WhatsApp Business",
    supportsDM: true,
    supportsComments: false,
    supportsPostPublish: false,
    supportsVideoUpload: false,
    supportsCarousel: false,
    integrationStatus: "live_code",
    requiredEnvKeys: ["META_APP_SECRET", "FACEBOOK_WEBHOOK_VERIFY_TOKEN"],
  },
  telegram: {
    platform: "telegram",
    label: "Telegram",
    supportsDM: true,
    supportsComments: false,
    supportsPostPublish: true,
    supportsVideoUpload: false,
    supportsCarousel: false,
    integrationStatus: "live_code",
    requiredEnvKeys: [],
  },
  website_chat: {
    platform: "website_chat",
    label: "Website Live Chat",
    supportsDM: true,
    supportsComments: false,
    supportsPostPublish: false,
    supportsVideoUpload: false,
    supportsCarousel: false,
    integrationStatus: "live_code",
    requiredEnvKeys: [],
  },
  youtube: {
    platform: "youtube",
    label: "YouTube",
    supportsDM: false,
    supportsComments: false,
    supportsPostPublish: false,
    supportsVideoUpload: true,
    supportsCarousel: false,
    integrationStatus: "oauth_partial",
    requiredEnvKeys: ["GOOGLE_CLIENT_ID", "GOOGLE_CLIENT_SECRET"],
  },
  tiktok: {
    platform: "tiktok",
    label: "TikTok",
    supportsDM: false,
    supportsComments: false,
    supportsPostPublish: false,
    supportsVideoUpload: true,
    supportsCarousel: false,
    integrationStatus: "oauth_partial",
    requiredEnvKeys: ["TIKTOK_CLIENT_KEY", "TIKTOK_CLIENT_SECRET"],
  },
  linkedin: {
    platform: "linkedin",
    label: "LinkedIn",
    supportsDM: false,
    supportsComments: false,
    supportsPostPublish: true,
    supportsVideoUpload: false,
    supportsCarousel: false,
    integrationStatus: "planned_adapter",
    requiredEnvKeys: ["LINKEDIN_CLIENT_ID", "LINKEDIN_CLIENT_SECRET"],
  },
  x: {
    platform: "x",
    label: "X (Twitter)",
    supportsDM: false,
    supportsComments: false,
    supportsPostPublish: true,
    supportsVideoUpload: false,
    supportsCarousel: false,
    integrationStatus: "planned_adapter",
    requiredEnvKeys: ["X_CLIENT_ID", "X_CLIENT_SECRET"],
  },
  pinterest: {
    platform: "pinterest",
    label: "Pinterest",
    supportsDM: false,
    supportsComments: false,
    supportsPostPublish: true,
    supportsVideoUpload: false,
    supportsCarousel: false,
    integrationStatus: "planned_adapter",
    requiredEnvKeys: ["PINTEREST_APP_ID", "PINTEREST_APP_SECRET"],
  },
  threads: {
    platform: "threads",
    label: "Threads",
    supportsDM: false,
    supportsComments: false,
    supportsPostPublish: true,
    supportsVideoUpload: false,
    supportsCarousel: false,
    integrationStatus: "planned_adapter",
    requiredEnvKeys: ["META_APP_ID", "META_APP_SECRET"],
  },
};

export function listSocialPlatformStatuses(): PlatformCapabilities[] {
  return Object.values(SOCIAL_PLATFORM_REGISTRY);
}
