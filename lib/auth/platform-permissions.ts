import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { workspacePlatformPermissions, superAdminAuditLogs } from "@/db/schema.core";
import { withSystemContext, withTenantContext } from "@/lib/db/rls-context";

/**
 * Central catalog of platforms / features that can be governed per workspace
 * by the Super Admin. Actual granted/revoked state is always stored in the
 * `workspace_platform_permissions` table — never hardcoded per tenant.
 */
export const PLATFORM_CATALOG = [
  {
    key: "website_chat",
    labelBn: "ওয়েবসাইট লাইভ চ্যাট উইজেট",
    labelEn: "Website Live Chat Widget",
    icon: "🌐",
    category: "channel",
    descriptionBn: "যেকোনো ওয়েবসাইটে ১ লাইনের কোড বসিয়ে লাইভ চ্যাট ও কল উইজেট চালু করুন।",
    defaultOnApprove: true,
  },
  {
    key: "facebook",
    labelBn: "ফেসবুক পেজ ও মেসেঞ্জার",
    labelEn: "Facebook Page & Messenger",
    icon: "📘",
    category: "channel",
    descriptionBn: "ফেসবুক পেজের ইনবক্স মেসেজ এবং কমেন্টের স্বয়ংক্রিয় AI ও হিউম্যান রিপ্লাই।",
    defaultOnApprove: false,
  },
  {
    key: "whatsapp",
    labelBn: "হোয়াটসঅ্যাপ বিজনেস",
    labelEn: "WhatsApp Business API",
    icon: "🟢",
    category: "channel",
    descriptionBn: "WhatsApp Business নম্বরের মেসেজ ও অর্ডার অটোমেশন।",
    defaultOnApprove: false,
  },
  {
    key: "instagram",
    labelBn: "ইনস্টাগ্রাম ডিএম",
    labelEn: "Instagram DM",
    icon: "📷",
    category: "channel",
    descriptionBn: "Instagram Business অ্যাকাউন্টের DM পরিচালনা ও AI রিপ্লাই।",
    defaultOnApprove: false,
  },
  {
    key: "telegram",
    labelBn: "টেলিগ্রাম বট",
    labelEn: "Telegram Bot",
    icon: "✈️",
    category: "channel",
    descriptionBn: "Telegram Bot কানেক্ট করে কাস্টমার সাপোর্ট ও অটোমেশন।",
    defaultOnApprove: false,
  },
  {
    key: "voice_calling",
    labelBn: "এআই ভয়েস ও লাইভ কলিং",
    labelEn: "AI Voice & Live Calling",
    icon: "🎙️",
    category: "feature",
    descriptionBn: "ব্রাউজার ও ফোন থেকে সরাসরি AI ও হিউম্যান লাইভ ভয়েস কলিং।",
    defaultOnApprove: false,
  },
  {
    key: "broadcast",
    labelBn: "বাল্ক মেসেজ ও ব্রডকাস্ট",
    labelEn: "Broadcast & Campaigns",
    icon: "📢",
    category: "feature",
    descriptionBn: "গ্রাহকদের কাছে একসাথে প্রোমোশনাল ও নোটিশ ক্যাম্পেইন পাঠানো।",
    defaultOnApprove: false,
  },
  {
    key: "ecommerce",
    labelBn: "অর্ডার, ক্যাটালগ ও লিডস",
    labelEn: "Orders, Catalog & Leads",
    icon: "📦",
    category: "feature",
    descriptionBn: "চ্যাট থেকেই অর্ডার বুকিং, কুরিয়ার ও লিড ট্র্যাকিং সিস্টেম।",
    defaultOnApprove: true,
  },
  {
    key: "sms_accounting",
    labelBn: "SMS হিসাব ও বিক্রয়",
    labelEn: "SMS Accounting",
    icon: "📱",
    category: "feature",
    descriptionBn: "Android SMS থেকে স্বয়ংক্রিয় বিক্রয় ও হিসাব এন্ট্রি।",
    defaultOnApprove: false,
  },
  {
    key: "ai_agents",
    labelBn: "কাস্টম এআই এজেন্ট ও নলেজবেস",
    labelEn: "Custom AI Agents & Knowledge",
    icon: "🤖",
    category: "feature",
    descriptionBn: "নিজস্ব প্রম্পট, প্রোডাক্ট নলেজবেস ও বিজনেস রুল দিয়ে AI ট্রেইন।",
    defaultOnApprove: true,
  },
] as const;

export type PlatformKey = (typeof PLATFORM_CATALOG)[number]["key"];

export const PLATFORM_KEYS = PLATFORM_CATALOG.map((p) => p.key) as [
  PlatformKey,
  ...PlatformKey[],
];

export const PlatformKeySchema = z.enum(PLATFORM_KEYS);

export function getPlatformMeta(key: string) {
  return PLATFORM_CATALOG.find((p) => p.key === key) ?? {
    key,
    labelBn: key,
    labelEn: key,
    icon: "🔌",
    category: "feature" as const,
    descriptionBn: "",
    defaultOnApprove: false,
  };
}

/**
 * Checks whether a given platform/channel is explicitly enabled for a workspace.
 * Fails closed (returns false) unless enabled in DB.
 */
export async function isPlatformAllowed(
  workspaceId: string,
  platformKey: string
): Promise<boolean> {
  try {
    const [row] = await withTenantContext(workspaceId, (tx) =>
      tx
        .select({ enabled: workspacePlatformPermissions.enabled })
        .from(workspacePlatformPermissions)
        .where(
          and(
            eq(workspacePlatformPermissions.workspaceId, workspaceId),
            eq(workspacePlatformPermissions.platformKey, platformKey)
          )
        )
        .limit(1)
    );
    return row?.enabled === true;
  } catch (err) {
    console.error("isPlatformAllowed error:", err);
    return false;
  }
}

/**
 * Returns the full map of platformKey -> boolean for a single workspace.
 */
export async function getWorkspacePermissionMap(
  workspaceId: string
): Promise<Record<string, boolean>> {
  const rows = await withTenantContext(workspaceId, (tx) =>
    tx
      .select({
        platformKey: workspacePlatformPermissions.platformKey,
        enabled: workspacePlatformPermissions.enabled,
      })
      .from(workspacePlatformPermissions)
      .where(eq(workspacePlatformPermissions.workspaceId, workspaceId))
  );

  const map: Record<string, boolean> = {};
  for (const item of PLATFORM_CATALOG) {
    map[item.key] = false;
  }
  for (const r of rows) {
    map[r.platformKey] = r.enabled;
  }
  return map;
}

/**
 * Grants default permissions when a workspace is newly approved by Super Admin.
 */
export async function grantDefaultWorkspacePermissions(
  workspaceId: string,
  actorEmail: string
) {
  await withSystemContext(async (tx) => {
    for (const item of PLATFORM_CATALOG) {
      if (!item.defaultOnApprove) continue;
      await tx
        .insert(workspacePlatformPermissions)
        .values({
          workspaceId,
          platformKey: item.key,
          enabled: true,
          grantedByEmail: actorEmail,
          note: "Auto-enabled upon workspace approval",
        })
        .onConflictDoNothing();
    }
  });
}

/**
 * Records an immutable Super Admin audit event.
 */
export async function logSuperAdminAudit(params: {
  actorEmail: string;
  action: string;
  targetWorkspaceId?: string | null;
  targetWorkspaceName?: string | null;
  summary: string;
  meta?: Record<string, unknown>;
}) {
  try {
    await withSystemContext((tx) =>
      tx.insert(superAdminAuditLogs).values({
        actorEmail: params.actorEmail,
        action: params.action,
        targetWorkspaceId: params.targetWorkspaceId ?? null,
        targetWorkspaceName: params.targetWorkspaceName ?? null,
        summary: params.summary,
        meta: params.meta ?? {},
      })
    );
  } catch (err) {
    console.error("Failed to write super admin audit log:", err);
  }
}
