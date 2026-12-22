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
  {
    key: "social_hub",
    labelBn: "সোশ্যাল হাব ও কনটেন্ট ক্যালেন্ডার",
    labelEn: "Social Hub & Calendar",
    icon: "🌐",
    category: "studio",
    descriptionBn: "১০-প্ল্যাটফর্ম স্ট্যাটাস রেজিস্ট্রি ও শিডিউলড পোস্ট ক্যালেন্ডার।",
    defaultOnApprove: true,
  },
  {
    key: "video_studio",
    labelBn: "AI ভিডিও স্টুডিও (লোকাল MP4)",
    labelEn: "AI Video Studio",
    icon: "🎬",
    category: "studio",
    descriptionBn: "লোকাল-ফার্স্ট ট্রিম, বাংলা/ইংরেজি সাবটাইটেল এক্সপোর্ট ও AI SEO স্ক্রিপ্ট।",
    defaultOnApprove: true,
  },
  {
    key: "web_studio",
    labelBn: "AI ওয়েবসাইট ও কোডিং স্টুডিও",
    labelEn: "AI Web & Coding Studio",
    icon: "💻",
    category: "studio",
    descriptionBn: "প্রম্পট থেকে ল্যান্ডিং পেজ, লাইভ কোড এডিটর ও ১ ক্লিকে পাবলিশ।",
    defaultOnApprove: true,
  },
  {
    key: "supervisor_ai",
    labelBn: "সুপারভাইজার AI টিম ও ওয়ার্কফ্লো",
    labelEn: "Supervisor AI Team",
    icon: "🧠",
    category: "studio",
    descriptionBn: "১টি কী দিয়ে ৬ জন বিশেষজ্ঞ AI, ভিজ্যুয়াল ওয়ার্কফ্লো ও মার্কেটপ্লেস।",
    defaultOnApprove: true,
  },
  {
    key: "smart_ops",
    labelBn: "স্মার্ট অপস (ডায়নামিক প্রাইস ও 3PL)",
    labelEn: "Smart Ops Approvals",
    icon: "⚡",
    category: "feature",
    descriptionBn: "অনুমোদন-ভিত্তিক সিজনাল প্রাইসিং, অটো 3PL ডিসপ্যাচ ও ভয়েস টোন অ্যানালাইজার।",
    defaultOnApprove: true,
  },
  {
    key: "resellers",
    labelBn: "B2B রিসেলার ও এসক্রো লেজার",
    labelEn: "Resellers & Escrow",
    icon: "🤝",
    category: "feature",
    descriptionBn: "রিসেলার কমিশন ট্র্যাকিং, এসক্রো হোল্ড/রিলিজ ও সেটেলমেন্ট।",
    defaultOnApprove: false,
  },
  {
    key: "profit_tracker",
    labelBn: "নিট লাভ-ক্ষতি ট্র্যাকার",
    labelEn: "Net Profit Tracker",
    icon: "📈",
    category: "feature",
    descriptionBn: "COGS, ডেলিভারি, রিটার্ন লস ও অ্যাড খরচ বাদ দিয়ে দৈনিক নিট লাভ।",
    defaultOnApprove: true,
  },
  {
    key: "suppliers",
    labelBn: "সাপ্লায়ার ও লো-স্টক অ্যালার্ট",
    labelEn: "Suppliers & Restock",
    icon: "🏭",
    category: "feature",
    descriptionBn: "সাপ্লায়ার তালিকা ও স্টক শেষের আগে রিস্টক অ্যালার্ট।",
    defaultOnApprove: true,
  },
  {
    key: "tickets_returns",
    labelBn: "সাপোর্ট টিকিট, রিটার্ন ও রিভিউ",
    labelEn: "Tickets & Returns",
    icon: "🎫",
    category: "feature",
    descriptionBn: "অভিযোগ টিকিট, রিটার্ন/এক্সচেঞ্জ রিকোয়েস্ট ও ভেরিফায়েড রিভিউ।",
    defaultOnApprove: true,
  },
  {
    key: "bookings",
    labelBn: "সার্ভিস বুকিং ও অ্যাপয়েন্টমেন্ট",
    labelEn: "Service Bookings",
    icon: "📅",
    category: "feature",
    descriptionBn: "ক্লিনিক/কোচিং/টেইলার্স বুকিং ও অ্যাডভান্স TrxID ট্র্যাকিং।",
    defaultOnApprove: false,
  },
  {
    key: "agent_desk",
    labelBn: "এজেন্ট ডেস্ক ও অজানা প্রশ্ন",
    labelEn: "Agent Desk",
    icon: "📝",
    category: "feature",
    descriptionBn: "নো-কোড নির্দেশনা ভার্সন ও আন-অ্যানসারড প্রশ্নের তালিকা।",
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
