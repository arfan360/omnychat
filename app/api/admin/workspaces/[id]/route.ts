import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { desc, eq, count, sql } from "drizzle-orm";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import {
  workspaces,
  workspaceMembers,
  workspacePlatformPermissions,
  platformPermissionRequests,
  superAdminAuditLogs,
} from "@/db/schema.core";
import { users } from "@/db/schema.auth";
import { channels, conversations, messages, contacts, aiActivityLog } from "@/db/schema.channels";
import { aiCalls } from "@/db/schema.voice";
import { aiAgents, knowledgeItems } from "@/db/schema.ai";
import { broadcastCampaigns } from "@/db/schema.broadcast";
import { orders, leads, products } from "@/db/schema.ecommerce";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { smsTransactions } from "@/db/schema.sms";
import { withSystemContext } from "@/lib/db/rls-context";
import { PLATFORM_CATALOG } from "@/lib/auth/platform-permissions";

const UuidSchema = z.string().uuid();

/**
 * 360° Single-Workspace Drilldown API for Super Admin.
 * Never returns password hashes or decrypted/encrypted channel tokens.
 */
export async function GET(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid workspace ID" }, { status: 400 });
  }

  try {
    const detail = await withSystemContext(async (tx) => {
      const [ws] = await tx.select().from(workspaces).where(eq(workspaces.id, id)).limit(1);
      if (!ws) return null;

      const [
        members,
        permRows,
        requests,
        channelRows,
        recentConversations,
        recentOrders,
        recentCalls,
        recentActivity,
        auditRows,
        msgCountRow,
        contactCountRow,
        convCountRow,
        orderStatsRow,
        leadCountRow,
        productCountRow,
        knowledgeCountRow,
        agentCountRow,
        campaignCountRow,
        smsCountRow,
        callCountRow,
        pendingAiRow,
      ] = await Promise.all([
        tx
          .select({
            id: workspaceMembers.id,
            userId: workspaceMembers.userId,
            email: users.email,
            role: workspaceMembers.role,
            joinedAt: workspaceMembers.createdAt,
          })
          .from(workspaceMembers)
          .innerJoin(users, eq(workspaceMembers.userId, users.id))
          .where(eq(workspaceMembers.workspaceId, id)),
        tx
          .select({
            platformKey: workspacePlatformPermissions.platformKey,
            enabled: workspacePlatformPermissions.enabled,
            grantedByEmail: workspacePlatformPermissions.grantedByEmail,
            note: workspacePlatformPermissions.note,
            updatedAt: workspacePlatformPermissions.updatedAt,
          })
          .from(workspacePlatformPermissions)
          .where(eq(workspacePlatformPermissions.workspaceId, id)),
        tx
          .select()
          .from(platformPermissionRequests)
          .where(eq(platformPermissionRequests.workspaceId, id))
          .orderBy(desc(platformPermissionRequests.createdAt))
          .limit(30),
        tx
          .select({
            id: channels.id,
            channelType: channels.channelType,
            displayName: channels.displayName,
            externalAccountId: channels.externalAccountId,
            status: channels.status,
            lastError: channels.lastError,
            lastSyncedAt: channels.lastSyncedAt,
            aiReplyEnabled: channels.aiReplyEnabled,
            humanHandoffEnabled: channels.humanHandoffEnabled,
            createdAt: channels.createdAt,
          })
          .from(channels)
          .where(eq(channels.workspaceId, id))
          .orderBy(desc(channels.createdAt)),
        tx
          .select({
            id: conversations.id,
            status: conversations.status,
            mode: conversations.mode,
            lastMessageAt: conversations.lastMessageAt,
          })
          .from(conversations)
          .where(eq(conversations.workspaceId, id))
          .orderBy(desc(conversations.lastMessageAt))
          .limit(8),
        tx
          .select({
            id: orders.id,
            orderNumber: orders.orderNumber,
            customerName: orders.customerName,
            status: orders.status,
            totalAmount: orders.totalAmount,
            channelType: orders.channelType,
            createdAt: orders.createdAt,
          })
          .from(orders)
          .where(eq(orders.workspaceId, id))
          .orderBy(desc(orders.createdAt))
          .limit(8),
        tx
          .select({
            id: aiCalls.id,
            direction: aiCalls.direction,
            status: aiCalls.status,
            transferredTo: aiCalls.transferredTo,
            createdAt: aiCalls.createdAt,
          })
          .from(aiCalls)
          .where(eq(aiCalls.workspaceId, id))
          .orderBy(desc(aiCalls.createdAt))
          .limit(8),
        tx
          .select({
            id: aiActivityLog.id,
            actionLabel: aiActivityLog.actionLabel,
            toolName: aiActivityLog.toolName,
            status: aiActivityLog.status,
            createdAt: aiActivityLog.createdAt,
          })
          .from(aiActivityLog)
          .where(eq(aiActivityLog.workspaceId, id))
          .orderBy(desc(aiActivityLog.createdAt))
          .limit(12),
        tx
          .select()
          .from(superAdminAuditLogs)
          .where(eq(superAdminAuditLogs.targetWorkspaceId, id))
          .orderBy(desc(superAdminAuditLogs.createdAt))
          .limit(20),
        tx.select({ value: count() }).from(messages).where(eq(messages.workspaceId, id)),
        tx.select({ value: count() }).from(contacts).where(eq(contacts.workspaceId, id)),
        tx.select({ value: count() }).from(conversations).where(eq(conversations.workspaceId, id)),
        tx
          .select({
            value: count(),
            revenue: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
          })
          .from(orders)
          .where(eq(orders.workspaceId, id)),
        tx.select({ value: count() }).from(leads).where(eq(leads.workspaceId, id)),
        tx.select({ value: count() }).from(products).where(eq(products.workspaceId, id)),
        tx.select({ value: count() }).from(knowledgeItems).where(eq(knowledgeItems.workspaceId, id)),
        tx.select({ value: count() }).from(aiAgents).where(eq(aiAgents.workspaceId, id)),
        tx.select({ value: count() }).from(broadcastCampaigns).where(eq(broadcastCampaigns.workspaceId, id)),
        tx.select({ value: count() }).from(smsTransactions).where(eq(smsTransactions.workspaceId, id)),
        tx.select({ value: count() }).from(aiCalls).where(eq(aiCalls.workspaceId, id)),
        tx.select({ value: count() }).from(pendingAiActions).where(eq(pendingAiActions.workspaceId, id)),
      ]);

      const permDetails = PLATFORM_CATALOG.map((item) => {
        const match = permRows.find((p) => p.platformKey === item.key);
        return {
          ...item,
          enabled: match?.enabled ?? false,
          grantedByEmail: match?.grantedByEmail ?? null,
          note: match?.note ?? null,
          updatedAt: match?.updatedAt ?? null,
        };
      });

      return {
        workspace: ws,
        members,
        permissions: permDetails,
        requests,
        channels: channelRows,
        recentConversations,
        recentOrders,
        recentCalls,
        recentActivity,
        auditLogs: auditRows,
        metrics: {
          messages: Number(msgCountRow[0]?.value ?? 0),
          contacts: Number(contactCountRow[0]?.value ?? 0),
          conversations: Number(convCountRow[0]?.value ?? 0),
          orders: Number(orderStatsRow[0]?.value ?? 0),
          revenue: orderStatsRow[0]?.revenue ?? "0",
          leads: Number(leadCountRow[0]?.value ?? 0),
          products: Number(productCountRow[0]?.value ?? 0),
          knowledge: Number(knowledgeCountRow[0]?.value ?? 0),
          agents: Number(agentCountRow[0]?.value ?? 0),
          campaigns: Number(campaignCountRow[0]?.value ?? 0),
          smsTransactions: Number(smsCountRow[0]?.value ?? 0),
          calls: Number(callCountRow[0]?.value ?? 0),
          pendingAiActions: Number(pendingAiRow[0]?.value ?? 0),
        },
      };
    });

    if (!detail) {
      return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
    }

    return NextResponse.json(detail);
  } catch (err) {
    console.error("Admin workspace 360 error:", err);
    return NextResponse.json({ error: "Failed to load workspace details." }, { status: 500 });
  }
}
