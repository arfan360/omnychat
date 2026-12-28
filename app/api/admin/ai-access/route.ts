import { NextRequest, NextResponse } from "next/server";
import { and, desc, eq, sql } from "drizzle-orm";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { workspaces, workspaceMembers } from "@/db/schema.core";
import { users } from "@/db/schema.auth";
import { aiProviderKeys } from "@/db/schema.ai";
import { withSystemContext } from "@/lib/db/rls-context";
import { hasAnySystemAiKey } from "@/lib/ai/admin-api-access";

/**
 * GET /api/admin/ai-access
 * Returns live per-workspace Dual-API access state (never cached).
 */
export async function GET(req: NextRequest) {
  const host = req.headers.get("host");
  try {
    await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const data = await withSystemContext(async (tx) => {
    const wsRows = await tx
      .select({
        id: workspaces.id,
        name: workspaces.name,
        slug: workspaces.slug,
        status: workspaces.status,
        plan: workspaces.plan,
        allowAdminApi: workspaces.allowAdminApi,
        dailyAiQuota: workspaces.dailyAiQuota,
        ownerEmail: users.email,
      })
      .from(workspaces)
      .leftJoin(
        workspaceMembers,
        and(eq(workspaces.id, workspaceMembers.workspaceId), eq(workspaceMembers.role, "owner"))
      )
      .leftJoin(users, eq(workspaceMembers.userId, users.id))
      .orderBy(desc(workspaces.createdAt));

    const keyCounts = await tx
      .select({
        workspaceId: aiProviderKeys.workspaceId,
        count: sql<number>`count(*)::int`,
      })
      .from(aiProviderKeys)
      .groupBy(aiProviderKeys.workspaceId);

    const usageRowsRes = await tx.execute(sql`
      SELECT workspace_id, request_count
      FROM public.admin_api_daily_usage
      WHERE usage_date = CURRENT_DATE
    `);
    const usageRows = usageRowsRes as unknown as Array<{
      workspace_id: string;
      request_count: number;
    }>;

    const keyMap = new Map(keyCounts.map((k) => [k.workspaceId, Number(k.count)]));
    const usageMap = new Map(usageRows.map((u) => [u.workspace_id, Number(u.request_count)]));

    return wsRows.map((ws) => ({
      ...ws,
      byokKeyCount: keyMap.get(ws.id) ?? 0,
      usedToday: usageMap.get(ws.id) ?? 0,
    }));
  });

  return NextResponse.json({
    ok: true,
    hasSystemEnvKey: hasAnySystemAiKey(),
    workspaces: data,
  });
}
