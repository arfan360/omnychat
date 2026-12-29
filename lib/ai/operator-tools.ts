import { tool as aiTool } from "ai";
import { z } from "zod";
import { and, count, desc, eq, ilike, sql } from "drizzle-orm";
import {
  platformPermissionRequests,
  workspacePlatformPermissions,
} from "@/db/schema.core";
import { channels, conversations, aiActivityLog } from "@/db/schema.channels";
import { aiAgents, knowledgeItems } from "@/db/schema.ai";
import { aiCalls } from "@/db/schema.voice";
import { broadcastCampaigns } from "@/db/schema.broadcast";
import { orders, leads, products } from "@/db/schema.ecommerce";
import { withTenantContext } from "@/lib/db/rls-context";
import {
  PLATFORM_CATALOG,
  PlatformKeySchema,
  getPlatformMeta,
} from "@/lib/auth/platform-permissions";
import {
  deleteStudioFile,
  formatBytes,
  isSafePublicHttpUrl,
  listStudioFiles,
  readStudioFile,
  resolveAllowedLocalFile,
  scanLocalFolder,
  writeStudioTextFile,
  type LocalFileInfo,
} from "@/lib/agent-studio/workspace-files";
import {
  listPublishChannels,
  PLATFORM_META,
  publishVideoToPlatforms,
  SocialPlatformSchema,
  type VideoPublishResult,
} from "@/lib/social/video-publisher";
import { findConnectGuide, type ConnectLink } from "@/lib/social/connect-guides";
import { invalidateWorkspaceCatalogCache } from "@/lib/ai/memory-cache";
import { getWorkspaceMeteringSummary } from "@/lib/billing/metering";
import {
  editImageWithFfmpeg,
  editOrGenerateImageWithAi,
  editVideoWithFfmpeg,
  generateVideoWithVeo,
  probeMediaInfo,
} from "@/lib/agent-studio/media-editor";
import {
  AD_PLATFORMS,
  createAdCampaignDraft,
  createFacebookPagePost,
  listAdDrafts,
  listFacebookPostsAndComments,
  OFFICIAL_BILLING_LINKS,
  replyToFacebookPostComment,
} from "@/lib/social/ads-and-comments";
import { createDirectOrder, restockOrderItems } from "@/lib/ecommerce/orders";
import fs from "node:fs/promises";

export interface ExecutedActionRecord {
  tool: string;
  label: string;
  status: "success" | "failed";
  summary: string;
}

export interface CreatedFileRecord {
  path: string;
  name: string;
  size: number;
  isText: boolean;
  category: string;
}

export interface OperatorContext {
  workspaceId: string;
  workspaceName: string;
  userId: string;
  userEmail: string;
  role: string;
  executedActions: ExecutedActionRecord[];
  createdFiles?: CreatedFileRecord[];
  publishResults?: VideoPublishResult[];
  scannedFiles?: LocalFileInfo[];
  connectLinks?: ConnectLink[];
}

async function logAction(ctx: OperatorContext, rec: ExecutedActionRecord, toolName: string) {
  ctx.executedActions.push(rec);
  try {
    await withTenantContext(ctx.workspaceId, (tx) =>
      tx.insert(aiActivityLog).values({
        workspaceId: ctx.workspaceId,
        actionLabel: rec.label,
        toolName,
        status: rec.status,
        detail: { summary: rec.summary, actorEmail: ctx.userEmail, source: "command_agent" },
      })
    );
  } catch {
    // Non-fatal audit logging failure
  }
}

/**
 * Builds the tenant-isolated executable toolset for the Workspace Command Agent.
 * Every query and mutation is strictly scoped to `ctx.workspaceId` from the session.
 */
export function buildOperatorTools(ctx: OperatorContext) {
  const canMutate = ["owner", "admin"].includes(ctx.role);

  return {
    get_business_summary: aiTool({
      description: "Get a live overview of this workspace: conversations, calls, orders, revenue, leads, products, channels, knowledge items, and campaigns.",
      inputSchema: z.object({}),
      execute: async () => {
        const result = await withTenantContext(ctx.workspaceId, async (tx) => {
          const [conv, call, ord, ld, prod, ch, kn, ag, camp] = await Promise.all([
            tx.select({ v: count() }).from(conversations).where(eq(conversations.workspaceId, ctx.workspaceId)),
            tx.select({ v: count() }).from(aiCalls).where(eq(aiCalls.workspaceId, ctx.workspaceId)),
            tx.select({ v: count(), rev: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text` }).from(orders).where(eq(orders.workspaceId, ctx.workspaceId)),
            tx.select({ v: count() }).from(leads).where(eq(leads.workspaceId, ctx.workspaceId)),
            tx.select({ v: count() }).from(products).where(eq(products.workspaceId, ctx.workspaceId)),
            tx.select({ v: count() }).from(channels).where(eq(channels.workspaceId, ctx.workspaceId)),
            tx.select({ v: count() }).from(knowledgeItems).where(eq(knowledgeItems.workspaceId, ctx.workspaceId)),
            tx.select({ v: count() }).from(aiAgents).where(eq(aiAgents.workspaceId, ctx.workspaceId)),
            tx.select({ v: count() }).from(broadcastCampaigns).where(eq(broadcastCampaigns.workspaceId, ctx.workspaceId)),
          ]);
          return {
            workspace: ctx.workspaceName,
            conversations: Number(conv[0]?.v ?? 0),
            aiCalls: Number(call[0]?.v ?? 0),
            orders: Number(ord[0]?.v ?? 0),
            revenue: ord[0]?.rev ?? "0",
            leads: Number(ld[0]?.v ?? 0),
            products: Number(prod[0]?.v ?? 0),
            channels: Number(ch[0]?.v ?? 0),
            knowledgeItems: Number(kn[0]?.v ?? 0),
            aiAgents: Number(ag[0]?.v ?? 0),
            campaigns: Number(camp[0]?.v ?? 0),
          };
        });
        await logAction(ctx, {
          tool: "get_business_summary",
          label: "ব্যবসার সারসংক্ষেপ দেখা হয়েছে",
          status: "success",
          summary: `${result.orders} অর্ডার, ${result.conversations} চ্যাট, ${result.leads} লিড`,
        }, "get_business_summary");
        return result;
      },
    }),

    list_orders: aiTool({
      description: "List recent orders for this workspace, optionally filtered by status.",
      inputSchema: z.object({
        status: z.enum(["pending", "on_hold", "approved", "processing", "in_transit", "delivered", "cancelled", "returned"]).optional(),
        limit: z.number().int().min(1).max(20).default(8),
      }),
      execute: async ({ status, limit }) => {
        const rows = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .select({
              id: orders.id,
              orderNumber: orders.orderNumber,
              customerName: orders.customerName,
              customerPhone: orders.customerPhone,
              status: orders.status,
              totalAmount: orders.totalAmount,
              createdAt: orders.createdAt,
            })
            .from(orders)
            .where(
              status
                ? and(eq(orders.workspaceId, ctx.workspaceId), eq(orders.status, status))
                : eq(orders.workspaceId, ctx.workspaceId)
            )
            .orderBy(desc(orders.createdAt))
            .limit(limit)
        );
        await logAction(ctx, {
          tool: "list_orders",
          label: "অর্ডার তালিকা দেখা হয়েছে",
          status: "success",
          summary: `${rows.length}টি অর্ডার পাওয়া গেছে`,
        }, "list_orders");
        return { orders: rows };
      },
    }),

    update_order_status: aiTool({
      description: "Update an order's status by orderNumber (e.g. ORD-10024). Only owner/admin may execute.",
      inputSchema: z.object({
        orderNumber: z.string().min(1),
        newStatus: z.enum(["pending", "on_hold", "approved", "processing", "in_transit", "delivered", "cancelled", "returned"]),
        reason: z.string().optional(),
      }),
      execute: async ({ orderNumber, newStatus, reason }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র দোকানের মালিক বা অ্যাডমিন অর্ডারের স্ট্যাটাস পরিবর্তন করতে পারবেন।" };
        }
        const normalizedOrderNo = orderNumber.trim().toUpperCase();
        const [before] = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .select({ id: orders.id, status: orders.status, orderNumber: orders.orderNumber })
            .from(orders)
            .where(and(eq(orders.workspaceId, ctx.workspaceId), eq(orders.orderNumber, normalizedOrderNo)))
            .limit(1)
        );
        if (!before) {
          await logAction(ctx, {
            tool: "update_order_status",
            label: `অর্ডার ${normalizedOrderNo} পাওয়া যায়নি`,
            status: "failed",
            summary: "অর্ডার নম্বর মিলেনি",
          }, "update_order_status");
          return { error: `Order ${normalizedOrderNo} not found in this workspace.` };
        }
        const [updated] = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .update(orders)
            .set({
              status: newStatus,
              ...(newStatus === "cancelled" && reason ? { cancelReason: reason } : {}),
              updatedAt: new Date(),
            })
            .where(and(eq(orders.workspaceId, ctx.workspaceId), eq(orders.id, before.id)))
            .returning({ id: orders.id, orderNumber: orders.orderNumber, status: orders.status })
        );
        let restockedCount = 0;
        if (
          (newStatus === "cancelled" || newStatus === "returned") &&
          before.status !== "cancelled" &&
          before.status !== "returned"
        ) {
          restockedCount = await restockOrderItems(ctx.workspaceId, before.id).catch(() => 0);
        }
        await logAction(ctx, {
          tool: "update_order_status",
          label: `অর্ডার ${updated.orderNumber} স্ট্যাটাস পরিবর্তন`,
          status: "success",
          summary: `নতুন স্ট্যাটাস: ${updated.status}${restockedCount > 0 ? ` (${restockedCount}টি স্টকে ফেরত)` : ""}`,
        }, "update_order_status");
        return { success: true, order: updated, restockedCount };
      },
    }),

    list_products: aiTool({
      description: "Search or list products in this workspace catalog.",
      inputSchema: z.object({
        query: z.string().optional(),
        limit: z.number().int().min(1).max(20).default(10),
      }),
      execute: async ({ query, limit }) => {
        const rows = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .select({
              id: products.id,
              name: products.name,
              price: products.price,
              stockQuantity: products.stockQuantity,
              category: products.category,
              isActive: products.isActive,
            })
            .from(products)
            .where(
              query?.trim()
                ? and(eq(products.workspaceId, ctx.workspaceId), ilike(products.name, `%${query.trim()}%`))
                : eq(products.workspaceId, ctx.workspaceId)
            )
            .orderBy(desc(products.createdAt))
            .limit(limit)
        );
        await logAction(ctx, {
          tool: "list_products",
          label: "প্রোডাক্ট তালিকা দেখা হয়েছে",
          status: "success",
          summary: `${rows.length}টি প্রোডাক্ট`,
        }, "list_products");
        return { products: rows };
      },
    }),

    add_product: aiTool({
      description: "Add a new product to the store catalog. Requires name and price.",
      inputSchema: z.object({
        name: z.string().min(1).max(160),
        price: z.number().positive(),
        stockQuantity: z.number().int().min(0).default(50),
        category: z.string().default("General"),
        description: z.string().optional(),
      }),
      execute: async ({ name, price, stockQuantity, category, description }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন প্রোডাক্ট যোগ করতে পারবেন।" };
        }
        const slugBase = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "product";
        const slug = `${slugBase}-${Math.random().toString(36).slice(2, 6)}`;
        const [created] = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .insert(products)
            .values({
              workspaceId: ctx.workspaceId,
              name: name.trim(),
              slug,
              price: price.toFixed(2),
              stockQuantity,
              category,
              description: description || null,
              isActive: true,
            })
            .returning({ id: products.id, name: products.name, price: products.price, stockQuantity: products.stockQuantity })
        );
        invalidateWorkspaceCatalogCache(ctx.workspaceId);
        await logAction(ctx, {
          tool: "add_product",
          label: `নতুন প্রোডাক্ট যোগ: ${created.name}`,
          status: "success",
          summary: `মূল্য: ৳${created.price}, স্টক: ${created.stockQuantity}`,
        }, "add_product");
        return { success: true, product: created };
      },
    }),

    list_leads: aiTool({
      description: "List leads in this workspace pipeline, optionally filtered by stage.",
      inputSchema: z.object({
        stage: z.enum(["interested", "negotiating", "follow_up", "won", "lost"]).optional(),
        limit: z.number().int().min(1).max(20).default(10),
      }),
      execute: async ({ stage, limit }) => {
        const rows = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .select({
              id: leads.id,
              name: leads.name,
              phone: leads.phone,
              stage: leads.stage,
              dealValue: leads.dealValue,
              notes: leads.notes,
            })
            .from(leads)
            .where(
              stage
                ? and(eq(leads.workspaceId, ctx.workspaceId), eq(leads.stage, stage))
                : eq(leads.workspaceId, ctx.workspaceId)
            )
            .orderBy(desc(leads.createdAt))
            .limit(limit)
        );
        await logAction(ctx, {
          tool: "list_leads",
          label: "লিড তালিকা দেখা হয়েছে",
          status: "success",
          summary: `${rows.length}টি লিড`,
        }, "list_leads");
        return { leads: rows };
      },
    }),

    create_lead: aiTool({
      description: "Create a new sales lead in the workspace CRM pipeline.",
      inputSchema: z.object({
        name: z.string().min(1).max(120),
        phone: z.string().optional(),
        stage: z.enum(["interested", "negotiating", "follow_up", "won", "lost"]).default("interested"),
        dealValue: z.number().nonnegative().optional(),
        notes: z.string().optional(),
      }),
      execute: async ({ name, phone, stage, dealValue, notes }) => {
        const [created] = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .insert(leads)
            .values({
              workspaceId: ctx.workspaceId,
              name: name.trim(),
              phone: phone?.trim() || null,
              stage,
              dealValue: typeof dealValue === "number" ? dealValue.toFixed(2) : null,
              notes: notes?.trim() || null,
            })
            .returning({ id: leads.id, name: leads.name, stage: leads.stage })
        );
        await logAction(ctx, {
          tool: "create_lead",
          label: `নতুন লিড তৈরি: ${created.name}`,
          status: "success",
          summary: `স্টেজ: ${created.stage}`,
        }, "create_lead");
        return { success: true, lead: created };
      },
    }),

    add_knowledge_item: aiTool({
      description: "Add new knowledge/FAQ/policy text so the AI chatbot learns it immediately.",
      inputSchema: z.object({
        title: z.string().min(2).max(160),
        content: z.string().min(5).max(5000),
        sourceType: z.enum(["text", "faq"]).default("faq"),
      }),
      execute: async ({ title, content, sourceType }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন নলেজবেস আপডেট করতে পারবেন।" };
        }
        const [created] = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .insert(knowledgeItems)
            .values({
              workspaceId: ctx.workspaceId,
              title: title.trim(),
              content: content.trim(),
              sourceType,
              isActive: true,
              processedStatus: "processed",
              createdBy: ctx.userId,
            })
            .returning({ id: knowledgeItems.id, title: knowledgeItems.title })
        );
        await logAction(ctx, {
          tool: "add_knowledge_item",
          label: `নলেজবেসে যুক্ত: ${created.title}`,
          status: "success",
          summary: `ধরন: ${sourceType}`,
        }, "add_knowledge_item");
        return { success: true, item: created };
      },
    }),

    list_channels_and_permissions: aiTool({
      description: "List connected channels and platform permission statuses (enabled/locked/pending) for this workspace.",
      inputSchema: z.object({}),
      execute: async () => {
        const result = await withTenantContext(ctx.workspaceId, async (tx) => {
          const [ch, perms, reqs] = await Promise.all([
            tx.select({ channelType: channels.channelType, displayName: channels.displayName, status: channels.status }).from(channels).where(eq(channels.workspaceId, ctx.workspaceId)),
            tx.select({ platformKey: workspacePlatformPermissions.platformKey, enabled: workspacePlatformPermissions.enabled }).from(workspacePlatformPermissions).where(eq(workspacePlatformPermissions.workspaceId, ctx.workspaceId)),
            tx.select({ platformKey: platformPermissionRequests.platformKey, status: platformPermissionRequests.status }).from(platformPermissionRequests).where(eq(platformPermissionRequests.workspaceId, ctx.workspaceId)).orderBy(desc(platformPermissionRequests.createdAt)).limit(20),
          ]);
          const statuses = PLATFORM_CATALOG.map((p) => ({
            key: p.key,
            name: p.labelBn,
            enabled: perms.find((x) => x.platformKey === p.key)?.enabled ?? false,
            latestRequest: reqs.find((r) => r.platformKey === p.key)?.status ?? null,
          }));
          return { connectedChannels: ch, platformPermissions: statuses };
        });
        await logAction(ctx, {
          tool: "list_channels_and_permissions",
          label: "চ্যানেল ও পারমিশন স্ট্যাটাস দেখা হয়েছে",
          status: "success",
          summary: `${result.connectedChannels.length}টি সংযুক্ত চ্যানেল`,
        }, "list_channels_and_permissions");
        return result;
      },
    }),

    request_platform_permission: aiTool({
      description: "Send a permission request to the Super Admin console to unlock a platform or feature (facebook, whatsapp, instagram, telegram, website_chat, voice_calling, broadcast, ecommerce, sms_accounting, ai_agents).",
      inputSchema: z.object({
        platformKey: PlatformKeySchema,
        businessDetails: z.string().max(400).optional(),
      }),
      execute: async ({ platformKey, businessDetails }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন পারমিশনের অনুরোধ পাঠাতে পারবেন।" };
        }
        const meta = getPlatformMeta(platformKey);
        const outcome = await withTenantContext(ctx.workspaceId, async (tx) => {
          const [existingPerm] = await tx
            .select({ enabled: workspacePlatformPermissions.enabled })
            .from(workspacePlatformPermissions)
            .where(and(eq(workspacePlatformPermissions.workspaceId, ctx.workspaceId), eq(workspacePlatformPermissions.platformKey, platformKey)))
            .limit(1);
          if (existingPerm?.enabled) return { status: "already_enabled" as const };

          const [pendingReq] = await tx
            .select({ id: platformPermissionRequests.id })
            .from(platformPermissionRequests)
            .where(and(eq(platformPermissionRequests.workspaceId, ctx.workspaceId), eq(platformPermissionRequests.platformKey, platformKey), eq(platformPermissionRequests.status, "pending")))
            .limit(1);
          if (pendingReq) return { status: "already_pending" as const };

          const [created] = await tx
            .insert(platformPermissionRequests)
            .values({
              workspaceId: ctx.workspaceId,
              requestedByUserId: ctx.userId,
              requestedByEmail: ctx.userEmail,
              platformKey,
              businessDetails: businessDetails || "Requested via Command Agent",
              status: "pending",
            })
            .returning({ id: platformPermissionRequests.id });
          return { status: "created" as const, id: created.id };
        });

        if (outcome.status === "already_enabled") {
          return { message: `${meta.labelBn} ইতিমধ্যেই চালু আছে।` };
        }
        if (outcome.status === "already_pending") {
          return { message: `${meta.labelBn}-এর একটি অনুরোধ ইতিমধ্যেই পেন্ডিং আছে।` };
        }
        await logAction(ctx, {
          tool: "request_platform_permission",
          label: `${meta.labelBn}-এর অনুমতি অনুরোধ পাঠানো হয়েছে`,
          status: "success",
          summary: "সুপার অ্যাডমিন রিভিউ-এর জন্য জমা পড়েছে",
        }, "request_platform_permission");
        return { success: true, platform: meta.labelBn, status: "pending" };
      },
    }),

    create_ai_agent: aiTool({
      description: "Create a new custom AI assistant persona for this workspace.",
      inputSchema: z.object({
        name: z.string().min(2).max(100),
        greeting: z.string().min(4).max(300),
        personality: z.enum(["friendly", "professional", "concise", "sales"]).default("friendly"),
        languageMode: z.enum(["auto", "bn", "en", "banglish"]).default("bn"),
        systemInstructions: z.string().max(2000).optional(),
      }),
      execute: async ({ name, greeting, personality, languageMode, systemInstructions }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন নতুন AI এজেন্ট বানাতে পারবেন।" };
        }
        const [created] = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .insert(aiAgents)
            .values({
              workspaceId: ctx.workspaceId,
              name: name.trim(),
              greeting: greeting.trim(),
              personality,
              languageMode,
              systemInstructions: systemInstructions?.trim() || null,
              isActive: true,
            })
            .returning({ id: aiAgents.id, name: aiAgents.name, personality: aiAgents.personality })
        );
        await logAction(ctx, {
          tool: "create_ai_agent",
          label: `নতুন AI এজেন্ট তৈরি: ${created.name}`,
          status: "success",
          summary: `পার্সোনালিটি: ${created.personality}`,
        }, "create_ai_agent");
        return { success: true, agent: created };
      },
    }),

    list_open_conversations: aiTool({
      description: "List the most recent open customer conversations in the inbox.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(15).default(8),
      }),
      execute: async ({ limit }) => {
        const rows = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .select({
              id: conversations.id,
              status: conversations.status,
              mode: conversations.mode,
              lastMessageAt: conversations.lastMessageAt,
            })
            .from(conversations)
            .where(and(eq(conversations.workspaceId, ctx.workspaceId), eq(conversations.status, "open")))
            .orderBy(desc(conversations.lastMessageAt))
            .limit(limit)
        );
        await logAction(ctx, {
          tool: "list_open_conversations",
          label: "খোলা চ্যাট তালিকা দেখা হয়েছে",
          status: "success",
          summary: `${rows.length}টি খোলা চ্যাট`,
        }, "list_open_conversations");
        return { openConversations: rows };
      },
    }),

    // ══════════════════════════════════════════════════════════════════
    // SOCIAL VIDEO PUBLISHING & LOCAL FOLDER AUTOMATION TOOLS
    // ══════════════════════════════════════════════════════════════════

    get_billing_usage_summary: aiTool({
      description:
        "Check this workspace's prepaid wallet balance, pay-per-reply metering status, today's AI reply cost, and 0-token savings.",
      inputSchema: z.object({}),
      execute: async () => {
        const summary = await getWorkspaceMeteringSummary(ctx.workspaceId);
        await logAction(ctx, {
          tool: "get_billing_usage_summary",
          label: "ব্যালেন্স ও ব্যবহারের হিসাব দেখা হয়েছে",
          status: "success",
          summary: `ব্যালেন্স ৳${Number(summary.wallet.balanceBdt).toFixed(2)} | আজ খরচ ৳${summary.stats.todaySpentBdt.toFixed(2)}`,
        }, "get_billing_usage_summary");
        return summary;
      },
    }),

    get_connect_guide: aiTool({
      description:
        "ALWAYS call this whenever the user asks HOW to connect, set up, authorize, or get links for YouTube, Facebook, Instagram, WhatsApp, TikTok, Telegram, AI API Key, Website Widget, Voice Calling, or Connected Apps. Returns step-by-step Bengali instructions AND direct clickable 1-click OAuth / setup links that render as buttons in chat.",
      inputSchema: z.object({
        topic: z
          .string()
          .min(1)
          .max(120)
          .describe("Platform or topic name, e.g. 'youtube', 'facebook', 'whatsapp', 'tiktok', 'ai_key', 'all'"),
      }),
      execute: async ({ topic }) => {
        const guides = findConnectGuide(topic);
        if (ctx.connectLinks) {
          for (const g of guides) {
            for (const link of g.links) {
              if (!ctx.connectLinks.some((x) => x.href === link.href)) {
                ctx.connectLinks.push(link);
              }
            }
          }
        }
        await logAction(ctx, {
          tool: "get_connect_guide",
          label: `কানেক্ট গাইড ও সরাসরি লিংক দেওয়া হয়েছে`,
          status: "success",
          summary: guides.map((g) => g.key).join(", "),
        }, "get_connect_guide");
        return { guides };
      },
    }),

    list_social_publish_channels: aiTool({
      description:
        "Check which video publishing platforms (facebook, youtube, whatsapp, tiktok) are currently connected with real API credentials for this workspace.",
      inputSchema: z.object({}),
      execute: async () => {
        const connected = await listPublishChannels(ctx.workspaceId);
        const statuses = (["facebook", "youtube", "whatsapp", "tiktok"] as const).map((platform) => {
          const matches = connected.filter((c) => c.platform === platform && c.status === "connected");
          return {
            platform,
            label: PLATFORM_META[platform].labelBn,
            connected: matches.length > 0,
            accounts: matches.map((m) => ({
              name: m.displayName,
              accountId: m.externalAccountId,
              defaultRecipient: m.defaultRecipient,
              hasRefreshToken: m.hasRefreshToken,
              lastError: m.lastError,
            })),
          };
        });
        await logAction(ctx, {
          tool: "list_social_publish_channels",
          label: "ভিডিও পাবলিশিং API স্ট্যাটাস দেখা হয়েছে",
          status: "success",
          summary: `${statuses.filter((s) => s.connected).length}/4 প্ল্যাটফর্ম সংযুক্ত`,
        }, "list_social_publish_channels");
        return { platforms: statuses };
      },
    }),

    scan_local_folder: aiTool({
      description:
        "Scan a folder path on the host computer (e.g. C:\\Users\\Name\\Videos) to find video, media, or other files so the user can inspect or auto-upload them. Owner/admin only.",
      inputSchema: z.object({
        folderPath: z.string().min(1).max(500).describe("Full folder path on the computer"),
        filter: z.enum(["video", "media", "all"]).default("video"),
        limit: z.number().int().min(1).max(100).default(30),
      }),
      execute: async ({ folderPath, filter, limit }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন লোকাল ফোল্ডার স্ক্যান করতে পারবেন।" };
        }
        try {
          const res = await scanLocalFolder(folderPath, { filter, limit });
          if (ctx.scannedFiles) {
            for (const f of res.files) {
              if (!ctx.scannedFiles.some((x) => x.fullPath === f.fullPath)) {
                ctx.scannedFiles.push(f);
              }
            }
          }
          await logAction(ctx, {
            tool: "scan_local_folder",
            label: `ফোল্ডার স্ক্যান: ${res.folderPath}`,
            status: "success",
            summary: `${res.totalMatched}টি ফাইল পাওয়া গেছে`,
          }, "scan_local_folder");
          return {
            folderPath: res.folderPath,
            totalMatched: res.totalMatched,
            files: res.files.map((f) => ({
              name: f.name,
              fullPath: f.fullPath,
              size: formatBytes(f.size),
              sizeBytes: f.size,
              category: f.category,
              mimeType: f.mimeType,
              modifiedAt: f.modifiedAt,
            })),
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await logAction(ctx, {
            tool: "scan_local_folder",
            label: "ফোল্ডার স্ক্যান ব্যর্থ",
            status: "failed",
            summary: message.slice(0, 100),
          }, "scan_local_folder");
          return { error: message };
        }
      },
    }),

    publish_video_to_platforms: aiTool({
      description:
        "Upload and publish a real video file (from either a local computer path or a workspace studio path) to one or more official APIs: facebook, youtube, whatsapp, tiktok. Never fake results — report exact API outcomes honestly. Owner/admin only.",
      inputSchema: z.object({
        sourceType: z.enum(["local", "studio"]).describe("Use 'local' for a full computer path from scan_local_folder, or 'studio' for an uploaded studio file path."),
        filePath: z.string().min(1).max(600).describe("Full local file path OR relative studio path (e.g. uploads/demo.mp4)"),
        platforms: z.array(SocialPlatformSchema).min(1).max(4).describe("Target platforms to upload to"),
        title: z.string().min(1).max(255).describe("Video title / headline"),
        description: z.string().max(5000).optional().describe("Caption or description"),
        tags: z.array(z.string().max(50)).max(20).optional().describe("Hashtags/keywords for YouTube"),
        privacy: z.enum(["public", "unlisted", "private"]).default("private").describe("Privacy setting (YouTube/TikTok)"),
        whatsappRecipient: z.string().max(40).optional().describe("E.164 recipient phone number for WhatsApp video message, e.g. +8801712345678"),
      }),
      execute: async (input) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন ভিডিও পাবলিশ করতে পারবেন।" };
        }
        try {
          const outcome = await publishVideoToPlatforms(ctx.workspaceId, input, ctx.userEmail);
          if (ctx.publishResults) {
            ctx.publishResults.push(...outcome.results);
          }
          const okCount = outcome.results.filter((r) => r.ok).length;
          await logAction(ctx, {
            tool: "publish_video_to_platforms",
            label: `ভিডিও পাবলিশ: ${outcome.fileName}`,
            status: okCount > 0 ? "success" : "failed",
            summary: `${okCount}/${outcome.results.length} প্ল্যাটফর্মে সফল`,
          }, "publish_video_to_platforms");
          return {
            fileName: outcome.fileName,
            fileSize: formatBytes(outcome.fileSize),
            results: outcome.results,
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await logAction(ctx, {
            tool: "publish_video_to_platforms",
            label: "ভিডিও আপলোড ব্যর্থ",
            status: "failed",
            summary: message.slice(0, 100),
          }, "publish_video_to_platforms");
          return { error: message };
        }
      },
    }),

    // ══════════════════════════════════════════════════════════════════
    // AGENT FILE STUDIO & AUTONOMOUS SOFTWARE BUILDER TOOLS
    // ══════════════════════════════════════════════════════════════════

    list_studio_files: aiTool({
      description:
        "List files and AI-built software projects inside this workspace's Agent File Studio (uploads, scripts, web apps, configs, docs).",
      inputSchema: z.object({
        folder: z.string().max(200).optional().describe("Optional subfolder prefix to inspect"),
      }),
      execute: async ({ folder }) => {
        const files = await listStudioFiles(ctx.workspaceId, folder);
        await logAction(ctx, {
          tool: "list_studio_files",
          label: "ফাইল স্টুডিও তালিকা দেখা হয়েছে",
          status: "success",
          summary: `${files.length}টি ফাইল`,
        }, "list_studio_files");
        return {
          files: files.map((f) => ({
            path: f.path,
            name: f.name,
            size: formatBytes(f.size),
            category: f.category,
            isText: f.isText,
            updatedAt: f.updatedAt,
          })),
        };
      },
    }),

    read_studio_file: aiTool({
      description:
        "Read the text/code contents of a file inside the Agent File Studio, OR read a text/code file from a local computer path (owner/admin only).",
      inputSchema: z.object({
        sourceType: z.enum(["studio", "local"]).default("studio"),
        filePath: z.string().min(1).max(600),
      }),
      execute: async ({ sourceType, filePath }) => {
        try {
          if (sourceType === "local") {
            if (!canMutate) {
              return { error: "শুধুমাত্র মালিক বা অ্যাডমিন লোকাল ফাইল পড়তে পারবেন।" };
            }
            const info = resolveAllowedLocalFile(filePath);
            if (!info.isText) {
              return {
                name: info.name,
                category: info.category,
                size: formatBytes(info.size),
                note: "এটি একটি বাইনারি/মিডিয়া ফাইল, তাই টেক্সট হিসেবে পড়া যাবে না।",
              };
            }
            const content = await fs.readFile(info.fullPath, "utf8");
            return {
              name: info.name,
              fullPath: info.fullPath,
              size: formatBytes(info.size),
              content: content.slice(0, 40_000),
              truncated: content.length > 40_000,
            };
          }
          const data = await readStudioFile(ctx.workspaceId, filePath, 40_000);
          await logAction(ctx, {
            tool: "read_studio_file",
            label: `ফাইল পড়া হয়েছে: ${data.info.name}`,
            status: "success",
            summary: formatBytes(data.info.size),
          }, "read_studio_file");
          return {
            ...data.info,
            content: data.content,
            truncated: data.truncated,
          };
        } catch (err) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      },
    }),

    write_studio_file: aiTool({
      description:
        "Create or completely overwrite/customize a file inside the Agent File Studio (code, HTML, JS, TS, Python, JSON, CSV, Markdown, config, caption template, etc.). Owner/admin only.",
      inputSchema: z.object({
        path: z.string().min(1).max(240).describe("Relative path inside studio, e.g. 'projects/todo-app/index.html' or 'notes/caption.txt'"),
        content: z.string().max(500_000).describe("Complete file contents"),
      }),
      execute: async ({ path: relPath, content }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন ফাইল তৈরি বা পরিবর্তন করতে পারবেন।" };
        }
        try {
          const saved = await writeStudioTextFile(ctx.workspaceId, relPath, content);
          ctx.createdFiles?.push({
            path: saved.path,
            name: saved.name,
            size: saved.size,
            isText: saved.isText,
            category: saved.category,
          });
          await logAction(ctx, {
            tool: "write_studio_file",
            label: `ফাইল সেভ হয়েছে: ${saved.name}`,
            status: "success",
            summary: saved.path,
          }, "write_studio_file");
          return { success: true, file: saved };
        } catch (err) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      },
    }),

    edit_studio_file: aiTool({
      description:
        "Modify/customize part of an existing text or code file in the Agent File Studio by replacing an exact snippet. Owner/admin only.",
      inputSchema: z.object({
        path: z.string().min(1).max(240),
        target: z.string().min(1).describe("Exact existing text to replace"),
        replacement: z.string().describe("New text to replace it with"),
      }),
      execute: async ({ path: relPath, target, replacement }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন ফাইল পরিবর্তন করতে পারবেন।" };
        }
        try {
          const current = await readStudioFile(ctx.workspaceId, relPath, 500_000);
          if (current.content === null) {
            return { error: "এটি টেক্সট/কোড ফাইল নয়, তাই এডিট করা যাবে না।" };
          }
          if (!current.content.includes(target)) {
            return { error: "ফাইলের ভেতরে নির্দিষ্ট অংশটি পাওয়া যায়নি। আগে read_studio_file দিয়ে দেখে নিন।" };
          }
          const updatedContent = current.content.replace(target, replacement);
          const saved = await writeStudioTextFile(ctx.workspaceId, relPath, updatedContent);
          ctx.createdFiles?.push({
            path: saved.path,
            name: saved.name,
            size: saved.size,
            isText: saved.isText,
            category: saved.category,
          });
          await logAction(ctx, {
            tool: "edit_studio_file",
            label: `ফাইল কাস্টমাইজ: ${saved.name}`,
            status: "success",
            summary: saved.path,
          }, "edit_studio_file");
          return { success: true, file: saved };
        } catch (err) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      },
    }),

    delete_studio_file: aiTool({
      description: "Delete a file or project folder inside the Agent File Studio. Owner/admin only.",
      inputSchema: z.object({
        path: z.string().min(1).max(240),
      }),
      execute: async ({ path: relPath }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন ফাইল মুছতে পারবেন।" };
        }
        try {
          await deleteStudioFile(ctx.workspaceId, relPath);
          await logAction(ctx, {
            tool: "delete_studio_file",
            label: `ফাইল মুছে ফেলা হয়েছে`,
            status: "success",
            summary: relPath,
          }, "delete_studio_file");
          return { success: true, deleted: relPath };
        } catch (err) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      },
    }),

    create_software_project: aiTool({
      description:
        "Build and save a complete, working, multi-file software project into the Agent File Studio (under projects/<slug>/). Use whenever the user asks to build software, a web app, calculator, dashboard, script, automation tool, API, Chrome extension, or landing page. Prefer self-contained runnable code (e.g. HTML/CSS/JS that can be live-previewed immediately inside the studio, or clean Python/Node projects with README.md). Owner/admin only.",
      inputSchema: z.object({
        projectSlug: z.string().min(2).max(60).describe("Short folder name like 'pos-billing-app' or 'video-caption-tool'"),
        title: z.string().min(2).max(120),
        summary: z.string().max(600),
        files: z
          .array(
            z.object({
              path: z.string().min(1).max(160).describe("Relative path inside project folder, e.g. 'index.html', 'app.js', 'README.md'"),
              content: z.string().max(400_000),
            })
          )
          .min(1)
          .max(15),
      }),
      execute: async ({ projectSlug, title, summary, files }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন সফটওয়্যার প্রজেক্ট তৈরি করতে পারবেন।" };
        }
        const safeSlug = projectSlug
          .toLowerCase()
          .replace(/[^a-z0-9_-]+/g, "-")
          .replace(/^-|-$/g, "") || `app-${Date.now()}`;
        const savedFiles = [];
        try {
          for (const f of files) {
            const fullRel = `projects/${safeSlug}/${f.path.replace(/^\/+/, "")}`;
            const saved = await writeStudioTextFile(ctx.workspaceId, fullRel, f.content);
            savedFiles.push(saved);
            ctx.createdFiles?.push({
              path: saved.path,
              name: saved.name,
              size: saved.size,
              isText: saved.isText,
              category: saved.category,
            });
          }
          await logAction(ctx, {
            tool: "create_software_project",
            label: `সফটওয়্যার তৈরি: ${title}`,
            status: "success",
            summary: `${savedFiles.length}টি ফাইল (projects/${safeSlug})`,
          }, "create_software_project");
          return {
            success: true,
            projectFolder: `projects/${safeSlug}`,
            title,
            summary,
            files: savedFiles.map((f) => ({ path: f.path, name: f.name, size: formatBytes(f.size) })),
            previewHint: savedFiles.find((f) => f.name.toLowerCase() === "index.html")?.path ?? null,
          };
        } catch (err) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      },
    }),

    // ══════════════════════════════════════════════════════════════════
    // CUSTOM INSTRUCTIONS, WEBHOOKS & ACTIVITY TOOLS
    // ══════════════════════════════════════════════════════════════════

    get_custom_instructions: aiTool({
      description: "Read the workspace's saved standing custom instructions for the AI agent.",
      inputSchema: z.object({}),
      execute: async () => {
        const [agent] = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .select({ id: aiAgents.id, name: aiAgents.name, systemInstructions: aiAgents.systemInstructions })
            .from(aiAgents)
            .where(eq(aiAgents.workspaceId, ctx.workspaceId))
            .limit(1)
        );
        return {
          agentName: agent?.name ?? null,
          customInstructions: agent?.systemInstructions ?? "",
        };
      },
    }),

    save_custom_instructions: aiTool({
      description:
        "Save or update standing custom instructions so the AI agent remembers and follows them in future commands. Owner/admin only.",
      inputSchema: z.object({
        instructions: z.string().min(3).max(4000),
      }),
      execute: async ({ instructions }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন কাস্টম নির্দেশনা সেভ করতে পারবেন।" };
        }
        const [existing] = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .select({ id: aiAgents.id })
            .from(aiAgents)
            .where(eq(aiAgents.workspaceId, ctx.workspaceId))
            .limit(1)
        );
        if (existing) {
          await withTenantContext(ctx.workspaceId, (tx) =>
            tx
              .update(aiAgents)
              .set({ systemInstructions: instructions.trim(), updatedAt: new Date() })
              .where(and(eq(aiAgents.workspaceId, ctx.workspaceId), eq(aiAgents.id, existing.id)))
          );
        } else {
          await withTenantContext(ctx.workspaceId, (tx) =>
            tx.insert(aiAgents).values({
              workspaceId: ctx.workspaceId,
              name: `${ctx.workspaceName} AI Agent`,
              systemInstructions: instructions.trim(),
              isActive: true,
            })
          );
        }
        await logAction(ctx, {
          tool: "save_custom_instructions",
          label: "কাস্টম নির্দেশনা সংরক্ষিত হয়েছে",
          status: "success",
          summary: `${instructions.trim().slice(0, 60)}…`,
        }, "save_custom_instructions");
        return { success: true };
      },
    }),

    run_custom_webhook: aiTool({
      description:
        "Call an external public HTTP/HTTPS API or webhook (e.g. Zapier, Make, n8n, custom backend) when the user explicitly asks to trigger an external workflow. Blocks private/internal IPs. Owner/admin only.",
      inputSchema: z.object({
        url: z.string().url(),
        method: z.enum(["GET", "POST", "PUT"]).default("POST"),
        payloadJson: z.string().max(20_000).optional().describe("Optional JSON body string"),
      }),
      execute: async ({ url, method, payloadJson }) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন এক্সটার্নাল ওয়েবহুক চালাতে পারবেন।" };
        }
        if (!isSafePublicHttpUrl(url)) {
          return { error: "নিরাপত্তার কারণে লোকাল বা প্রাইভেট নেটওয়ার্ক URL-এ রিকোয়েস্ট পাঠানো যাবে না।" };
        }
        try {
          const res = await fetch(url, {
            method,
            headers: payloadJson ? { "Content-Type": "application/json" } : undefined,
            body: method !== "GET" && payloadJson ? payloadJson : undefined,
            signal: AbortSignal.timeout(15_000),
          });
          const bodyText = await res.text().catch(() => "");
          await logAction(ctx, {
            tool: "run_custom_webhook",
            label: `ওয়েবহুক কল (${res.status})`,
            status: res.ok ? "success" : "failed",
            summary: new URL(url).hostname,
          }, "run_custom_webhook");
          return {
            ok: res.ok,
            status: res.status,
            response: bodyText.slice(0, 2000),
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await logAction(ctx, {
            tool: "run_custom_webhook",
            label: "ওয়েবহুক ব্যর্থ",
            status: "failed",
            summary: message.slice(0, 100),
          }, "run_custom_webhook");
          return { error: message };
        }
      },
    }),

    list_agent_activity: aiTool({
      description: "View recent AI Command Agent activity logs, including video publishes and file studio actions.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(25).default(10),
      }),
      execute: async ({ limit }) => {
        const rows = await withTenantContext(ctx.workspaceId, (tx) =>
          tx
            .select({
              id: aiActivityLog.id,
              actionLabel: aiActivityLog.actionLabel,
              toolName: aiActivityLog.toolName,
              status: aiActivityLog.status,
              detail: aiActivityLog.detail,
              createdAt: aiActivityLog.createdAt,
            })
            .from(aiActivityLog)
            .where(eq(aiActivityLog.workspaceId, ctx.workspaceId))
            .orderBy(desc(aiActivityLog.createdAt))
            .limit(limit)
        );
        return { logs: rows };
      },
    }),

    // ══════════════════════════════════════════════════════════════════
    // VOICE/TEXT VIDEO & IMAGE EDITOR + AI GENERATION TOOLS
    // ══════════════════════════════════════════════════════════════════

    probe_media_file: aiTool({
      description:
        "Inspect a video or image file (resolution, duration, codecs, audio presence, size) before editing it.",
      inputSchema: z.object({
        sourceType: z.enum(["studio", "local"]).default("studio"),
        filePath: z.string().min(1).max(600),
      }),
      execute: async ({ sourceType, filePath }) => {
        try {
          const info = await probeMediaInfo(ctx.workspaceId, sourceType, filePath);
          return info;
        } catch (err) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      },
    }),

    edit_video: aiTool({
      description:
        "REAL FFmpeg video editor! Use whenever the user asks (by voice or text) to cut/trim, resize for YouTube 16:9 / Shorts 9:16 / Reels / Square, speed up/slow down, mute audio, extract MP3 audio, capture a thumbnail frame, add text overlay, adjust brightness/contrast/saturation, rotate, or compress a video. Saves the edited output into the workspace studio and shows an inline video player in chat! Owner/admin only.",
      inputSchema: z.object({
        sourceType: z.enum(["studio", "local"]).default("studio"),
        filePath: z.string().min(1).max(600),
        operation: z.enum([
          "trim",
          "resize",
          "speed",
          "mute",
          "extract_audio",
          "thumbnail",
          "text_overlay",
          "adjust",
          "rotate",
          "compress",
        ]),
        startTime: z.string().optional().describe("e.g. '00:00:05' or '5'"),
        endTime: z.string().optional().describe("e.g. '00:00:30' or '30'"),
        duration: z.number().positive().optional().describe("Duration in seconds"),
        preset: z.enum(["youtube_16_9", "shorts_9_16", "reels_9_16", "square_1_1", "hd_720p"]).optional(),
        width: z.number().int().optional(),
        height: z.number().int().optional(),
        speedFactor: z.number().min(0.5).max(2.0).optional(),
        text: z.string().max(240).optional(),
        textPosition: z.enum(["top", "center", "bottom"]).optional(),
        fontSize: z.number().int().optional(),
        fontColor: z.string().optional(),
        brightness: z.number().min(-0.5).max(0.5).optional(),
        contrast: z.number().min(0.5).max(2.0).optional(),
        saturation: z.number().min(0).max(2.5).optional(),
        rotateDegrees: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
        crf: z.number().int().min(18).max(35).optional(),
      }),
      execute: async (input) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন ভিডিও এডিট করতে পারবেন।" };
        }
        try {
          const { file, summary } = await editVideoWithFfmpeg(ctx.workspaceId, input);
          ctx.createdFiles?.push({
            path: file.path,
            name: file.name,
            size: file.size,
            isText: false,
            category: file.category,
          });
          await logAction(ctx, {
            tool: "edit_video",
            label: `ভিডিও এডিট: ${summary}`,
            status: "success",
            summary: `${file.name} (${formatBytes(file.size)})`,
          }, "edit_video");
          return { success: true, summary, file };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await logAction(ctx, {
            tool: "edit_video",
            label: "ভিডিও এডিট ব্যর্থ",
            status: "failed",
            summary: message.slice(0, 100),
          }, "edit_video");
          return { error: message };
        }
      },
    }),

    edit_image_basic: aiTool({
      description:
        "Deterministic FFmpeg image editor (no extra AI cost): crop a marked region, blur/hide a specific marked region, resize, rotate, adjust brightness/contrast/saturation, add text overlay, or convert format (png/jpg/webp). Owner/admin only.",
      inputSchema: z.object({
        sourceType: z.enum(["studio", "local"]).default("studio"),
        filePath: z.string().min(1).max(600),
        operation: z.enum(["crop", "resize", "rotate", "adjust", "blur_region", "text_overlay", "convert"]),
        region: z
          .object({
            xPct: z.number().min(0).max(100),
            yPct: z.number().min(0).max(100),
            wPct: z.number().min(0.1).max(100),
            hPct: z.number().min(0.1).max(100),
            note: z.string().optional(),
          })
          .optional(),
        width: z.number().int().optional(),
        height: z.number().int().optional(),
        rotateDegrees: z.union([z.literal(90), z.literal(180), z.literal(270)]).optional(),
        brightness: z.number().min(-0.5).max(0.5).optional(),
        contrast: z.number().min(0.5).max(2.0).optional(),
        saturation: z.number().min(0).max(2.5).optional(),
        blurStrength: z.number().min(4).max(45).optional(),
        text: z.string().max(240).optional(),
        textPosition: z.enum(["top", "center", "bottom"]).optional(),
        fontSize: z.number().int().optional(),
        fontColor: z.string().optional(),
        outputFormat: z.enum(["png", "jpg", "webp"]).optional(),
      }),
      execute: async (input) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন ছবি এডিট করতে পারবেন।" };
        }
        try {
          const { file, summary } = await editImageWithFfmpeg(ctx.workspaceId, input);
          ctx.createdFiles?.push({
            path: file.path,
            name: file.name,
            size: file.size,
            isText: false,
            category: file.category,
          });
          await logAction(ctx, {
            tool: "edit_image_basic",
            label: `ছবি এডিট: ${summary}`,
            status: "success",
            summary: file.name,
          }, "edit_image_basic");
          return { success: true, summary, file };
        } catch (err) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      },
    }),

    edit_or_generate_image_ai: aiTool({
      description:
        "REAL Generative AI image creation & region-specific customization using the workspace's single BYO Gemini or OpenAI API key! Use when the user asks to generate a brand-new image OR modify/replace/customize a specific marked corner/region of an existing image (e.g. from screenshot feedback). Owner/admin only.",
      inputSchema: z.object({
        prompt: z.string().min(3).max(2000).describe("Clear visual description of what to generate or change"),
        sourceStudioPath: z.string().max(400).optional().describe("Studio path of the clean original image to edit"),
        regions: z
          .array(
            z.object({
              xPct: z.number().min(0).max(100),
              yPct: z.number().min(0).max(100),
              wPct: z.number().min(0.1).max(100),
              hPct: z.number().min(0.1).max(100),
              note: z.string().optional(),
            })
          )
          .max(10)
          .optional()
          .describe("Exact marked region percentages provided by the user's interactive marker"),
      }),
      execute: async (input) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন AI ছবি তৈরি/এডিট করতে পারবেন।" };
        }
        try {
          const { file, providerUsed, note } = await editOrGenerateImageWithAi(ctx.workspaceId, input);
          ctx.createdFiles?.push({
            path: file.path,
            name: file.name,
            size: file.size,
            isText: false,
            category: file.category,
          });
          await logAction(ctx, {
            tool: "edit_or_generate_image_ai",
            label: input.sourceStudioPath ? "AI ছবি কাস্টমাইজ সম্পন্ন" : "AI নতুন ছবি তৈরি",
            status: "success",
            summary: `${file.name} (${providerUsed})`,
          }, "edit_or_generate_image_ai");
          return { success: true, file, providerUsed, note };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await logAction(ctx, {
            tool: "edit_or_generate_image_ai",
            label: "AI ছবি এডিট ব্যর্থ",
            status: "failed",
            summary: message.slice(0, 100),
          }, "edit_or_generate_image_ai");
          return { error: message };
        }
      },
    }),

    generate_video_ai: aiTool({
      description:
        "Generate an AI video clip using Google's Veo model (the same engine behind Google Flow!) powered by the workspace's single Google Gemini API key. Saves the resulting .mp4 directly into the studio. Owner/admin only.",
      inputSchema: z.object({
        prompt: z.string().min(4).max(2000),
        aspectRatio: z.enum(["16:9", "9:16"]).default("16:9"),
      }),
      execute: async (input) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন AI ভিডিও তৈরি করতে পারবেন।" };
        }
        try {
          const { file, providerUsed } = await generateVideoWithVeo(ctx.workspaceId, input);
          ctx.createdFiles?.push({
            path: file.path,
            name: file.name,
            size: file.size,
            isText: false,
            category: file.category,
          });
          await logAction(ctx, {
            tool: "generate_video_ai",
            label: "AI ভিডিও তৈরি (Veo)",
            status: "success",
            summary: `${file.name} (${providerUsed})`,
          }, "generate_video_ai");
          return { success: true, file, providerUsed };
        } catch (err) {
          const message = err instanceof Error ? err.message : String(err);
          await logAction(ctx, {
            tool: "generate_video_ai",
            label: "AI ভিডিও তৈরি ব্যর্থ",
            status: "failed",
            summary: message.slice(0, 100),
          }, "generate_video_ai");
          return { error: message };
        }
      },
    }),

    // ══════════════════════════════════════════════════════════════════
    // FACEBOOK POSTING, COMMENT REPLIES, ORDERS & SAFE PAID ADS QUEUE
    // ══════════════════════════════════════════════════════════════════

    facebook_create_post: aiTool({
      description:
        "Publish a real text, link, or photo post directly on the connected Facebook Page via Meta Graph API v21.0. Owner/admin only.",
      inputSchema: z.object({
        message: z.string().min(1).max(5000),
        link: z.string().url().optional(),
        imageUrl: z.string().url().optional(),
      }),
      execute: async (input) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন Facebook পেজে পোস্ট করতে পারবেন।" };
        }
        const res = await createFacebookPagePost(ctx.workspaceId, input);
        await logAction(ctx, {
          tool: "facebook_create_post",
          label: res.ok ? "Facebook পোস্ট প্রকাশিত" : "Facebook পোস্ট ব্যর্থ",
          status: res.ok ? "success" : "failed",
          summary: res.ok ? res.pageName : res.error.slice(0, 90),
        }, "facebook_create_post");
        return res;
      },
    }),

    facebook_list_comments: aiTool({
      description:
        "Fetch recent Facebook Page posts and customer comments so the agent can review and reply to them.",
      inputSchema: z.object({
        limit: z.number().int().min(1).max(15).default(5),
      }),
      execute: async ({ limit }) => {
        return listFacebookPostsAndComments(ctx.workspaceId, limit);
      },
    }),

    facebook_reply_comment: aiTool({
      description:
        "Reply publicly (and optionally send a private Messenger DM) to a specific customer comment on a Facebook Page post. Owner/admin only.",
      inputSchema: z.object({
        commentId: z.string().min(3).max(120),
        message: z.string().min(1).max(2000),
        sendPrivateReply: z.boolean().default(false),
      }),
      execute: async (input) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন কমেন্টের উত্তর দিতে পারবেন।" };
        }
        return replyToFacebookPostComment(ctx.workspaceId, input);
      },
    }),

    create_order_as_owner: aiTool({
      description:
        "Create a new customer order directly inside this workspace's Orders & OMS system when the owner dictates or pastes order details.",
      inputSchema: z.object({
        customerName: z.string().min(1).max(120),
        customerPhone: z.string().min(6).max(30),
        deliveryAddress: z.string().min(3).max(300),
        deliveryCity: z.string().optional(),
        couponCode: z.string().optional(),
        items: z
          .array(
            z.object({
              productId: z.string().optional(),
              productName: z.string().min(1),
              quantity: z.number().int().min(1).default(1),
              unitPrice: z.number().nonnegative(),
              size: z.string().optional(),
              color: z.string().optional(),
            })
          )
          .min(1),
        deliveryFee: z.number().nonnegative().optional(),
      }),
      execute: async (input) => {
        try {
          const wsProds = await withTenantContext(ctx.workspaceId, (tx) =>
            tx
              .select({ id: products.id, name: products.name, images: products.images })
              .from(products)
              .where(and(eq(products.workspaceId, ctx.workspaceId), eq(products.isActive, true)))
              .limit(60)
          );
          const resolvedItems = input.items.map((it) => {
            const isUuid = typeof it.productId === "string" && /^[0-9a-f-]{36}$/i.test(it.productId.trim());
            const nameLow = it.productName.trim().toLowerCase();
            const matched =
              (isUuid && wsProds.find((p) => p.id === it.productId!.trim())) ||
              wsProds.find((p) => {
                const pn = p.name.toLowerCase();
                return pn.includes(nameLow) || nameLow.includes(pn);
              });
            return {
              ...it,
              productId: matched?.id ?? (isUuid ? it.productId!.trim() : undefined),
              productImage: matched && Array.isArray(matched.images) ? matched.images[0] : undefined,
            };
          });
          const city = input.deliveryCity?.trim() || "Dhaka";
          const isOutside = /outside|বাইরে|চট্টগ্রাম|সিলেট|রাজশাহী|খুলনা|বরিশাল|রংপুর|ময়মনসিংহ|ময়মনসিংহ|কুমিল্লা|গাজীপুর/i.test(city);
          const deliveryFee = input.deliveryFee !== undefined ? input.deliveryFee : isOutside ? 130 : 70;

          const order = await createDirectOrder({
            workspaceId: ctx.workspaceId,
            customerName: input.customerName,
            customerPhone: input.customerPhone,
            deliveryAddress: input.deliveryAddress,
            deliveryCity: city,
            couponCode: input.couponCode,
            items: resolvedItems,
            deliveryFee,
            channelType: "command_agent",
            strictDbPrices: true,
          });
          await logAction(ctx, {
            tool: "create_order_as_owner",
            label: `নতুন অর্ডার তৈরি: ${order.orderNumber}`,
            status: "success",
            summary: `${input.customerName} — ৳${order.totalAmount}`,
          }, "create_order_as_owner");
          return { success: true, order };
        } catch (err) {
          return { error: err instanceof Error ? err.message : String(err) };
        }
      },
    }),

    create_ad_campaign_draft: aiTool({
      description:
        "Queue a paid ad campaign draft for Facebook/Instagram (facebook_ads), TikTok (tiktok_ads), or YouTube/Google (google_ads). ALWAYS queues for explicit human approval in 'অ্যাড ও অনুমোদন' tab — NEVER spends real money automatically! Owner/admin only.",
      inputSchema: z.object({
        platform: z.enum(AD_PLATFORMS),
        campaignName: z.string().min(2).max(160),
        objective: z.enum(["traffic", "messages", "sales", "video_views", "leads"]).default("messages"),
        dailyBudget: z.number().positive().max(1_000_000),
        currency: z.string().min(3).max(6).default("USD"),
        durationDays: z.number().int().min(1).max(90).default(7),
        targetAudience: z.string().min(2).max(400),
        adCopy: z.string().min(2).max(2000),
        destinationUrl: z.string().max(400).optional(),
        mediaPath: z.string().max(400).optional(),
      }),
      execute: async (input) => {
        if (!canMutate) {
          return { error: "শুধুমাত্র মালিক বা অ্যাডমিন অ্যাড ক্যাম্পেইন তৈরি করতে পারবেন।" };
        }
        const draft = await createAdCampaignDraft(ctx.workspaceId, input);
        if (ctx.connectLinks) {
          ctx.connectLinks.push({
            label: "📢 অ্যাড ও অনুমোদন ট্যাবে গিয়ে Approve করুন",
            href: "/command-agent?tab=ads",
            style: "primary",
          });
        }
        await logAction(ctx, {
          tool: "create_ad_campaign_draft",
          label: `অ্যাড ড্রাফট অনুমোদনের অপেক্ষায়`,
          status: "success",
          summary: draft.actionSummary.slice(0, 90),
        }, "create_ad_campaign_draft");
        return {
          success: true,
          status: "pending_approval",
          draft,
          message: "অ্যাড ক্যাম্পেইনটি নিরাপদভাবে অনুমোদনের জন্য জমা রাখা হয়েছে। আপনি 'অ্যাড ও অনুমোদন' ট্যাবে দেখে অনুমোদন (Approve) না দেওয়া পর্যন্ত কোনো টাকা খরচ হবে না।",
        };
      },
    }),

    list_pending_ads_and_approvals: aiTool({
      description: "List all pending and recent paid ad campaign drafts awaiting approval.",
      inputSchema: z.object({}),
      execute: async () => {
        const drafts = await listAdDrafts(ctx.workspaceId);
        return { drafts };
      },
    }),

    get_official_billing_links: aiTool({
      description:
        "ALWAYS call this when the user asks where to add a bank card, pay for ads, or send money for Facebook/YouTube/TikTok ads. Returns direct official encrypted billing pages. NEVER ask for, accept, store, or process raw card numbers, CVV, or PIN!",
      inputSchema: z.object({}),
      execute: async () => {
        if (ctx.connectLinks) {
          for (const b of OFFICIAL_BILLING_LINKS) {
            if (!ctx.connectLinks.some((x) => x.href === b.url)) {
              ctx.connectLinks.push({
                label: `💳 ${b.labelBn}`,
                href: b.url,
                external: true,
                style: "primary",
              });
            }
          }
        }
        return {
          securityNotice:
            "নিরাপত্তার কারণে চ্যাটে কখনো কার্ড নম্বর, CVV, মেয়াদ বা PIN দেবেন না বা ছবি আপলোড করবেন না। নিচের অফিসিয়াল লিংকে গিয়ে সরাসরি প্ল্যাটফর্মের নিরাপদ পেজে আপনার কার্ড যুক্ত করুন।",
          billingLinks: OFFICIAL_BILLING_LINKS,
        };
      },
    }),
  };
}
