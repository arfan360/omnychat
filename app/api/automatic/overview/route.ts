import { NextResponse } from "next/server";
import { and, count, desc, eq, inArray, sql } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { withTenantContext } from "@/lib/db/rls-context";
import { aiAgents, aiBusinessRules, knowledgeItems } from "@/db/schema.ai";
import { aiActivityLog, channels, contacts, conversations } from "@/db/schema.channels";
import { leads, orders, products } from "@/db/schema.ecommerce";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { getMediaCapabilities } from "@/lib/ai/media-intake";

export const runtime = "nodejs";

/**
 * Real tenant-isolated overview API for the dedicated `/automatic` control plane.
 * Aggregates actual live metrics from Postgres — zero fabricated numbers.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;

  try {
    const data = await withTenantContext(workspaceId, async (tx) => {
      const [
        totalConvRow,
        aiConvRow,
        humanConvRow,
        openConvRow,
        resolvedConvRow,
        orderStatsRow,
        pendingOrderRow,
        leadCountRow,
        productCountRow,
        channelRows,
        knowledgeCountRow,
        pendingApprovalRow,
        agentRows,
        recentOrders,
        recentProducts,
        abandonedLeads,
        escalations,
        alerts,
        rules,
      ] = await Promise.all([
        tx.select({ v: count() }).from(conversations).where(eq(conversations.workspaceId, workspaceId)),
        tx
          .select({ v: count() })
          .from(conversations)
          .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.mode, "ai"))),
        tx
          .select({ v: count() })
          .from(conversations)
          .where(and(eq(conversations.workspaceId, workspaceId), inArray(conversations.mode, ["human", "ai_and_human"]))),
        tx
          .select({ v: count() })
          .from(conversations)
          .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.status, "open"))),
        tx
          .select({ v: count() })
          .from(conversations)
          .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.status, "resolved"))),
        tx
          .select({
            v: count(),
            rev: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
          })
          .from(orders)
          .where(eq(orders.workspaceId, workspaceId)),
        tx
          .select({ v: count() })
          .from(orders)
          .where(and(eq(orders.workspaceId, workspaceId), eq(orders.status, "pending"))),
        tx.select({ v: count() }).from(leads).where(eq(leads.workspaceId, workspaceId)),
        tx.select({ v: count() }).from(products).where(eq(products.workspaceId, workspaceId)),
        tx
          .select({
            id: channels.id,
            channelType: channels.channelType,
            displayName: channels.displayName,
            status: channels.status,
            aiReplyEnabled: channels.aiReplyEnabled,
          })
          .from(channels)
          .where(eq(channels.workspaceId, workspaceId)),
        tx.select({ v: count() }).from(knowledgeItems).where(eq(knowledgeItems.workspaceId, workspaceId)),
        tx
          .select({ v: count() })
          .from(pendingAiActions)
          .where(and(eq(pendingAiActions.workspaceId, workspaceId), eq(pendingAiActions.status, "pending"))),
        tx
          .select({
            id: aiAgents.id,
            name: aiAgents.name,
            isActive: aiAgents.isActive,
            allowActions: aiAgents.allowActions,
            personality: aiAgents.personality,
            languageMode: aiAgents.languageMode,
          })
          .from(aiAgents)
          .where(eq(aiAgents.workspaceId, workspaceId))
          .limit(1),
        tx
          .select({
            id: orders.id,
            orderNumber: orders.orderNumber,
            customerName: orders.customerName,
            customerPhone: orders.customerPhone,
            status: orders.status,
            totalAmount: orders.totalAmount,
            courierTrackingCode: orders.courierTrackingCode,
            createdAt: orders.createdAt,
          })
          .from(orders)
          .where(eq(orders.workspaceId, workspaceId))
          .orderBy(desc(orders.createdAt))
          .limit(12),
        tx
          .select({
            id: products.id,
            name: products.name,
            slug: products.slug,
            price: products.price,
            stockQuantity: products.stockQuantity,
            isActive: products.isActive,
          })
          .from(products)
          .where(eq(products.workspaceId, workspaceId))
          .orderBy(desc(products.createdAt))
          .limit(12),
        tx
          .select({
            id: leads.id,
            name: leads.name,
            phone: leads.phone,
            stage: leads.stage,
            dealValue: leads.dealValue,
            notes: leads.notes,
            createdAt: leads.createdAt,
          })
          .from(leads)
          .where(
            and(
              eq(leads.workspaceId, workspaceId),
              inArray(leads.stage, ["interested", "negotiating", "follow_up"])
            )
          )
          .orderBy(desc(leads.createdAt))
          .limit(15),
        tx
          .select({
            id: conversations.id,
            status: conversations.status,
            mode: conversations.mode,
            lastMessageAt: conversations.lastMessageAt,
            contactName: contacts.displayName,
            contactRef: contacts.externalContactId,
          })
          .from(conversations)
          .leftJoin(contacts, eq(conversations.contactId, contacts.id))
          .where(
            and(
              eq(conversations.workspaceId, workspaceId),
              inArray(conversations.mode, ["human", "paused"])
            )
          )
          .orderBy(desc(conversations.lastMessageAt))
          .limit(12),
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
          .where(eq(aiActivityLog.workspaceId, workspaceId))
          .orderBy(desc(aiActivityLog.createdAt))
          .limit(15),
        tx
          .select({
            id: aiBusinessRules.id,
            ruleText: aiBusinessRules.ruleText,
            ruleType: aiBusinessRules.ruleType,
            isActive: aiBusinessRules.isActive,
          })
          .from(aiBusinessRules)
          .where(eq(aiBusinessRules.workspaceId, workspaceId))
          .orderBy(desc(aiBusinessRules.createdAt))
          .limit(15),
      ]);

      const totalConv = Number(totalConvRow[0]?.v ?? 0);
      const aiHandled = Number(aiConvRow[0]?.v ?? 0);
      const humanStepped = Number(humanConvRow[0]?.v ?? 0);
      const aiOnlyPercent = totalConv > 0 ? Math.round((aiHandled / totalConv) * 100) : 0;

      const primaryAgent = agentRows[0] ?? null;
      const mediaCapabilities = await getMediaCapabilities(workspaceId);

      return {
        workspace: {
          id: context.activeWorkspace.id,
          name: context.activeWorkspace.name,
          role: context.activeWorkspace.role,
        },
        agent: primaryAgent,
        mode: primaryAgent?.isActive ? "live" : "practice",
        mediaCapabilities,
        stats: {
          totalConversations: totalConv,
          aiHandled,
          humanStepped,
          aiOnlyPercent,
          openConversations: Number(openConvRow[0]?.v ?? 0),
          resolvedConversations: Number(resolvedConvRow[0]?.v ?? 0),
          totalOrders: Number(orderStatsRow[0]?.v ?? 0),
          pendingOrders: Number(pendingOrderRow[0]?.v ?? 0),
          totalRevenue: orderStatsRow[0]?.rev ?? "0",
          totalLeads: Number(leadCountRow[0]?.v ?? 0),
          totalProducts: Number(productCountRow[0]?.v ?? 0),
          connectedChannels: channelRows.filter((c) => c.status === "connected").length,
          knowledgeItems: Number(knowledgeCountRow[0]?.v ?? 0),
          pendingApprovals: Number(pendingApprovalRow[0]?.v ?? 0),
        },
        channels: channelRows,
        recentOrders,
        recentProducts,
        abandonedLeads,
        escalations,
        alerts,
        rules,
      };
    });

    return NextResponse.json(data);
  } catch (err) {
    return NextResponse.json(
      { error: "overview_failed", message: err instanceof Error ? err.message : "ডাটা লোড করা যায়নি।" },
      { status: 500 }
    );
  }
}
