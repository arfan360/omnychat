import { eq, sql } from "drizzle-orm";
import { workspaces, adminApiDailyUsage } from "@/db/schema.core";
import { aiProviderKeys } from "@/db/schema.ai";
import { withSystemContext } from "@/lib/db/rls-context";

/**
 * Zero-cache, immediate-effect Dual-API access control.
 *
 * NEVER caches `allow_admin_api` or `daily_ai_quota` in memory:
 * the instant a Super Admin toggles `allow_admin_api` OFF in the Admin Console,
 * the very next request from that workspace is blocked immediately.
 */

export interface WorkspaceAiAccessStatus {
  workspaceId: string;
  allowAdminApi: boolean;
  dailyAiQuota: number;
  usedToday: number;
  byokKeyCount: number;
  hasSystemEnvKey: boolean;
  effectiveSource: "workspace_byok" | "admin_system" | "blocked_no_key" | "blocked_quota";
}

export function hasAnySystemAiKey(): boolean {
  return Boolean(
    process.env.GEMINI_API_KEY ||
      process.env.GOOGLE_API_KEY ||
      process.env.OPENAI_API_KEY ||
      process.env.GROQ_API_KEY ||
      process.env.ANTHROPIC_API_KEY
  );
}

/** Always reads fresh state directly from Postgres (zero cache). */
export async function getWorkspaceAiAccessLive(
  workspaceId: string
): Promise<WorkspaceAiAccessStatus> {
  const hasSystem = hasAnySystemAiKey();

  return withSystemContext(async (tx) => {
    const [ws] = await tx
      .select({
        id: workspaces.id,
        allowAdminApi: workspaces.allowAdminApi,
        dailyAiQuota: workspaces.dailyAiQuota,
      })
      .from(workspaces)
      .where(eq(workspaces.id, workspaceId))
      .limit(1);

    const byokRows = await tx
      .select({ id: aiProviderKeys.id })
      .from(aiProviderKeys)
      .where(eq(aiProviderKeys.workspaceId, workspaceId));

    const usageRes = await tx.execute(sql`
      SELECT request_count
      FROM public.admin_api_daily_usage
      WHERE workspace_id = ${workspaceId}::uuid
        AND usage_date = CURRENT_DATE
      LIMIT 1
    `);

    const usageRows = usageRes as unknown as Array<{ request_count: number | string }>;
    const usedToday = Number(usageRows?.[0]?.request_count ?? 0);
    const allowAdminApi = Boolean(ws?.allowAdminApi);
    const dailyAiQuota = Number(ws?.dailyAiQuota ?? 50);
    const byokKeyCount = byokRows.length;

    let effectiveSource: WorkspaceAiAccessStatus["effectiveSource"];
    if (byokKeyCount > 0) {
      effectiveSource = "workspace_byok";
    } else if (allowAdminApi && hasSystem) {
      effectiveSource = usedToday < dailyAiQuota ? "admin_system" : "blocked_quota";
    } else {
      effectiveSource = "blocked_no_key";
    }

    return {
      workspaceId,
      allowAdminApi,
      dailyAiQuota,
      usedToday,
      byokKeyCount,
      hasSystemEnvKey: hasSystem,
      effectiveSource,
    };
  });
}

export type QuotaConsumeResult =
  | { allowed: true; usedToday: number; dailyQuota: number }
  | {
      allowed: false;
      reason: "ADMIN_API_DISABLED" | "DAILY_QUOTA_EXCEEDED" | "SYSTEM_KEY_UNCONFIGURED";
      usedToday: number;
      dailyQuota: number;
    };

/**
 * Atomically checks `workspaces.allow_admin_api = true` (live row lock / no cache)
 * and increments `admin_api_daily_usage.request_count` only when below `daily_ai_quota`.
 */
export async function consumeAdminApiQuotaAtomic(
  workspaceId: string
): Promise<QuotaConsumeResult> {
  if (!hasAnySystemAiKey()) {
    return {
      allowed: false,
      reason: "SYSTEM_KEY_UNCONFIGURED",
      usedToday: 0,
      dailyQuota: 0,
    };
  }

  return withSystemContext(async (tx) => {
    // Lock workspace row briefly to prevent race conditions during concurrent toggle-off
    const wsRes = await tx.execute(sql`
      SELECT allow_admin_api, daily_ai_quota
      FROM public.workspaces
      WHERE id = ${workspaceId}::uuid
      FOR SHARE
    `);
    const wsRows = wsRes as unknown as Array<{
      allow_admin_api: boolean;
      daily_ai_quota: number;
    }>;
    const ws = wsRows?.[0];

    if (!ws || !ws.allow_admin_api) {
      return {
        allowed: false,
        reason: "ADMIN_API_DISABLED" as const,
        usedToday: 0,
        dailyQuota: Number(ws?.daily_ai_quota ?? 0),
      };
    }

    const dailyQuota = Number(ws.daily_ai_quota ?? 50);

    // Ensure today's row exists
    await tx
      .insert(adminApiDailyUsage)
      .values({
        workspaceId,
        requestCount: 0,
      })
      .onConflictDoNothing();

    // Atomic conditional increment — never exceeds quota
    const incRes = await tx.execute(sql`
      UPDATE public.admin_api_daily_usage
      SET request_count = request_count + 1,
          updated_at = now()
      WHERE workspace_id = ${workspaceId}::uuid
        AND usage_date = CURRENT_DATE
        AND request_count < ${dailyQuota}
      RETURNING request_count
    `);
    const incRows = incRes as unknown as Array<{ request_count: number }>;

    if (incRows.length > 0) {
      return {
        allowed: true as const,
        usedToday: Number(incRows[0].request_count),
        dailyQuota,
      };
    }

    const curRes = await tx.execute(sql`
      SELECT request_count
      FROM public.admin_api_daily_usage
      WHERE workspace_id = ${workspaceId}::uuid
        AND usage_date = CURRENT_DATE
      LIMIT 1
    `);
    const curRows = curRes as unknown as Array<{ request_count: number }>;

    return {
      allowed: false as const,
      reason: "DAILY_QUOTA_EXCEEDED" as const,
      usedToday: Number(curRows?.[0]?.request_count ?? dailyQuota),
      dailyQuota,
    };
  });
}
