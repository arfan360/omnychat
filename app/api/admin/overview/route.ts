import { NextRequest, NextResponse } from "next/server";
import { requireSuperAdmin, isSuperAdminEmail } from "@/lib/auth/super-admin";
import {
  workspaces,
  workspaceMembers,
  workspacePlatformPermissions,
  platformPermissionRequests,
  superAdminAuditLogs,
} from "@/db/schema.core";
import { users } from "@/db/schema.auth";
import { channels, conversations, messages, contacts } from "@/db/schema.channels";
import { aiCalls } from "@/db/schema.voice";
import { knowledgeItems, aiAgents } from "@/db/schema.ai";
import { broadcastCampaigns } from "@/db/schema.broadcast";
import { orders, leads, products } from "@/db/schema.ecommerce";
import { smsTransactions } from "@/db/schema.sms";
import { withSystemContext } from "@/lib/db/rls-context";
import { PLATFORM_CATALOG } from "@/lib/auth/platform-permissions";
import { count, desc, eq, and, sql } from "drizzle-orm";

/**
 * Super Admin 360° Platform Overview API.
 * Strictly gated by requireSuperAdmin() — never exposes password hashes or channel secrets.
 */
export async function GET(req: NextRequest) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  try {
    const data = await withSystemContext(async (tx) => {
      const [
        storeRows,
        allUsersRows,
        allMemberships,
        channelRows,
        permRows,
        requestRows,
        auditRows,
        memberCounts,
        channelCounts,
        conversationCounts,
        messageCounts,
        callCounts,
        orderStats,
        leadCounts,
        productCounts,
        knowledgeCounts,
        agentCounts,
        campaignCounts,
        smsCounts,
        contactTotalRow,
        globalRevenueRow,
      ] = await Promise.all([
        tx
          .select({
            id: workspaces.id,
            name: workspaces.name,
            slug: workspaces.slug,
            status: workspaces.status,
            plan: workspaces.plan,
            businessType: workspaces.businessType,
            defaultLocale: workspaces.defaultLocale,
            createdAt: workspaces.createdAt,
            updatedAt: workspaces.updatedAt,
            ownerEmail: users.email,
          })
          .from(workspaces)
          .leftJoin(
            workspaceMembers,
            and(eq(workspaces.id, workspaceMembers.workspaceId), eq(workspaceMembers.role, "owner"))
          )
          .leftJoin(users, eq(workspaceMembers.userId, users.id))
          .orderBy(desc(workspaces.createdAt)),
        // Safe user projection — NEVER return passwordHash
        tx
          .select({
            id: users.id,
            email: users.email,
            createdAt: users.createdAt,
          })
          .from(users)
          .orderBy(desc(users.createdAt)),
        tx
          .select({
            userId: workspaceMembers.userId,
            workspaceId: workspaceMembers.workspaceId,
            role: workspaceMembers.role,
            workspaceName: workspaces.name,
            workspaceStatus: workspaces.status,
          })
          .from(workspaceMembers)
          .innerJoin(workspaces, eq(workspaceMembers.workspaceId, workspaces.id)),
        // Safe channel projection — NEVER return encryptedCredentials/iv/tag
        tx
          .select({
            id: channels.id,
            workspaceId: channels.workspaceId,
            workspaceName: workspaces.name,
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
          .innerJoin(workspaces, eq(channels.workspaceId, workspaces.id))
          .orderBy(desc(channels.createdAt)),
        tx
          .select({
            workspaceId: workspacePlatformPermissions.workspaceId,
            platformKey: workspacePlatformPermissions.platformKey,
            enabled: workspacePlatformPermissions.enabled,
          })
          .from(workspacePlatformPermissions),
        tx
          .select({
            id: platformPermissionRequests.id,
            workspaceId: platformPermissionRequests.workspaceId,
            workspaceName: workspaces.name,
            workspaceStatus: workspaces.status,
            requestedByEmail: platformPermissionRequests.requestedByEmail,
            platformKey: platformPermissionRequests.platformKey,
            businessDetails: platformPermissionRequests.businessDetails,
            status: platformPermissionRequests.status,
            adminNote: platformPermissionRequests.adminNote,
            decidedByEmail: platformPermissionRequests.decidedByEmail,
            decidedAt: platformPermissionRequests.decidedAt,
            createdAt: platformPermissionRequests.createdAt,
          })
          .from(platformPermissionRequests)
          .innerJoin(workspaces, eq(platformPermissionRequests.workspaceId, workspaces.id))
          .orderBy(desc(platformPermissionRequests.createdAt))
          .limit(200),
        tx
          .select()
          .from(superAdminAuditLogs)
          .orderBy(desc(superAdminAuditLogs.createdAt))
          .limit(80),
        tx.select({ workspaceId: workspaceMembers.workspaceId, value: count() }).from(workspaceMembers).groupBy(workspaceMembers.workspaceId),
        tx.select({ workspaceId: channels.workspaceId, value: count() }).from(channels).groupBy(channels.workspaceId),
        tx.select({ workspaceId: conversations.workspaceId, value: count() }).from(conversations).groupBy(conversations.workspaceId),
        tx.select({ workspaceId: messages.workspaceId, value: count() }).from(messages).groupBy(messages.workspaceId),
        tx.select({ workspaceId: aiCalls.workspaceId, value: count() }).from(aiCalls).groupBy(aiCalls.workspaceId),
        tx
          .select({
            workspaceId: orders.workspaceId,
            value: count(),
            revenue: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
          })
          .from(orders)
          .groupBy(orders.workspaceId),
        tx.select({ workspaceId: leads.workspaceId, value: count() }).from(leads).groupBy(leads.workspaceId),
        tx.select({ workspaceId: products.workspaceId, value: count() }).from(products).groupBy(products.workspaceId),
        tx.select({ workspaceId: knowledgeItems.workspaceId, value: count() }).from(knowledgeItems).groupBy(knowledgeItems.workspaceId),
        tx.select({ workspaceId: aiAgents.workspaceId, value: count() }).from(aiAgents).groupBy(aiAgents.workspaceId),
        tx.select({ workspaceId: broadcastCampaigns.workspaceId, value: count() }).from(broadcastCampaigns).groupBy(broadcastCampaigns.workspaceId),
        tx.select({ workspaceId: smsTransactions.workspaceId, value: count() }).from(smsTransactions).groupBy(smsTransactions.workspaceId),
        tx.select({ value: count() }).from(contacts),
        tx.select({ value: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text` }).from(orders),
      ]);

      // Deduplicate store rows if multiple owners exist
      const seenStores = new Set<string>();
      const uniqueStoreRows = storeRows.filter((s) => {
        if (seenStores.has(s.id)) return false;
        seenStores.add(s.id);
        return true;
      });

      const toMap = (rows: Array<{ workspaceId: string; value: number }>) =>
        new Map(rows.map((r) => [r.workspaceId, Number(r.value)]));

      const memberMap = toMap(memberCounts);
      const channelMap = toMap(channelCounts);
      const convMap = toMap(conversationCounts);
      const msgMap = toMap(messageCounts);
      const callMap = toMap(callCounts);
      const orderMap = new Map(orderStats.map((o) => [o.workspaceId, { count: Number(o.value), revenue: o.revenue }]));
      const leadMap = toMap(leadCounts);
      const productMap = toMap(productCounts);
      const knowledgeMap = toMap(knowledgeCounts);
      const agentMap = toMap(agentCounts);
      const campaignMap = toMap(campaignCounts);
      const smsMap = toMap(smsCounts);

      // Permission map per workspace
      const permByWorkspace = new Map<string, Record<string, boolean>>();
      for (const r of permRows) {
        const curr = permByWorkspace.get(r.workspaceId) ?? {};
        curr[r.platformKey] = r.enabled;
        permByWorkspace.set(r.workspaceId, curr);
      }

      const pendingReqCountByWorkspace = new Map<string, number>();
      for (const r of requestRows) {
        if (r.status === "pending") {
          pendingReqCountByWorkspace.set(
            r.workspaceId,
            (pendingReqCountByWorkspace.get(r.workspaceId) ?? 0) + 1
          );
        }
      }

      const stores = uniqueStoreRows.map((s) => {
        const permMap: Record<string, boolean> = {};
        for (const p of PLATFORM_CATALOG) permMap[p.key] = false;
        Object.assign(permMap, permByWorkspace.get(s.id) ?? {});
        const orderInfo = orderMap.get(s.id) ?? { count: 0, revenue: "0" };
        return {
          ...s,
          permissions: permMap,
          pendingPermissionRequests: pendingReqCountByWorkspace.get(s.id) ?? 0,
          metrics: {
            members: memberMap.get(s.id) ?? 0,
            channels: channelMap.get(s.id) ?? 0,
            conversations: convMap.get(s.id) ?? 0,
            messages: msgMap.get(s.id) ?? 0,
            calls: callMap.get(s.id) ?? 0,
            orders: orderInfo.count,
            revenue: orderInfo.revenue,
            leads: leadMap.get(s.id) ?? 0,
            products: productMap.get(s.id) ?? 0,
            knowledge: knowledgeMap.get(s.id) ?? 0,
            agents: agentMap.get(s.id) ?? 0,
            campaigns: campaignMap.get(s.id) ?? 0,
            smsTransactions: smsMap.get(s.id) ?? 0,
          },
        };
      });

      // Users directory enriched with memberships
      const membershipsByUser = new Map<string, typeof allMemberships>();
      for (const m of allMemberships) {
        const list = membershipsByUser.get(m.userId) ?? [];
        list.push(m);
        membershipsByUser.set(m.userId, list);
      }

      const usersDirectory = allUsersRows.map((u) => ({
        id: u.id,
        email: u.email,
        createdAt: u.createdAt,
        isSuperAdmin: isSuperAdminEmail(u.email),
        workspaces: (membershipsByUser.get(u.id) ?? []).map((m) => ({
          id: m.workspaceId,
          name: m.workspaceName,
          role: m.role,
          status: m.workspaceStatus,
        })),
      }));

      // Channel breakdown by type
      const channelBreakdown: Record<string, { total: number; connected: number; error: number }> = {};
      for (const ch of channelRows) {
        const entry = channelBreakdown[ch.channelType] ?? { total: 0, connected: 0, error: 0 };
        entry.total += 1;
        if (ch.status === "connected") entry.connected += 1;
        if (ch.status === "error") entry.error += 1;
        channelBreakdown[ch.channelType] = entry;
      }

      // Plan breakdown
      const planBreakdown: Record<string, number> = { free: 0, pro: 0, enterprise: 0 };
      for (const s of stores) {
        planBreakdown[s.plan] = (planBreakdown[s.plan] ?? 0) + 1;
      }

      const summary = {
        totalStores: stores.length,
        activeStores: stores.filter((s) => s.status === "active").length,
        pendingStores: stores.filter((s) => s.status === "pending").length,
        suspendedStores: stores.filter((s) => s.status === "suspended").length,
        totalUsers: usersDirectory.length,
        totalChannels: channelRows.length,
        totalConversations: stores.reduce((a, s) => a + s.metrics.conversations, 0),
        totalMessages: stores.reduce((a, s) => a + s.metrics.messages, 0),
        totalCalls: stores.reduce((a, s) => a + s.metrics.calls, 0),
        totalOrders: stores.reduce((a, s) => a + s.metrics.orders, 0),
        totalRevenue: globalRevenueRow[0]?.value ?? "0",
        totalLeads: stores.reduce((a, s) => a + s.metrics.leads, 0),
        totalProducts: stores.reduce((a, s) => a + s.metrics.products, 0),
        totalContacts: Number(contactTotalRow[0]?.value ?? 0),
        totalKnowledge: stores.reduce((a, s) => a + s.metrics.knowledge, 0),
        totalAgents: stores.reduce((a, s) => a + s.metrics.agents, 0),
        totalCampaigns: stores.reduce((a, s) => a + s.metrics.campaigns, 0),
        totalSmsTransactions: stores.reduce((a, s) => a + s.metrics.smsTransactions, 0),
        pendingPermissionRequests: requestRows.filter((r) => r.status === "pending").length,
        channelBreakdown,
        planBreakdown,
      };

      return {
        summary,
        stores,
        permissionRequests: requestRows,
        users: usersDirectory,
        channels: channelRows,
        auditLogs: auditRows,
        platformCatalog: PLATFORM_CATALOG,
      };
    });

    return NextResponse.json(data);
  } catch (err) {
    console.error("Super Admin overview error:", err);
    return NextResponse.json({ error: "Failed to load 360° platform overview." }, { status: 500 });
  }
}
