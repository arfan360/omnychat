import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { workspaces } from "@/db/schema.core";
import { withSystemContext } from "@/lib/db/rls-context";
import { logSuperAdminAudit } from "@/lib/auth/platform-permissions";

const UuidSchema = z.string().uuid();
const UpdateAiAccessSchema = z.object({
  allowAdminApi: z.boolean().optional(),
  dailyAiQuota: z.number().int().min(1).max(100000).optional(),
});

/**
 * PATCH /api/admin/workspaces/[id]/ai-access
 * Immediately updates `allow_admin_api` and/or `daily_ai_quota` directly in Postgres
 * with zero caching, so toggling OFF cuts off system API access on the very next call.
 */
export async function PATCH(
  req: NextRequest,
  context: { params: Promise<{ id: string }> }
) {
  const host = req.headers.get("host");
  let adminEmail = "";
  try {
    const admin = await requireSuperAdmin(host);
    adminEmail = admin.email;
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const { id } = await context.params;
  if (!UuidSchema.safeParse(id).success) {
    return NextResponse.json({ error: "Invalid workspace ID" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = UpdateAiAccessSchema.safeParse(body);
  if (!parsed.success || (parsed.data.allowAdminApi === undefined && parsed.data.dailyAiQuota === undefined)) {
    return NextResponse.json({ error: "Provide allowAdminApi or dailyAiQuota" }, { status: 400 });
  }

  const updated = await withSystemContext(async (tx) => {
    const patchValues: { allowAdminApi?: boolean; dailyAiQuota?: number; updatedAt: Date } = {
      updatedAt: new Date(),
    };
    if (parsed.data.allowAdminApi !== undefined) patchValues.allowAdminApi = parsed.data.allowAdminApi;
    if (parsed.data.dailyAiQuota !== undefined) patchValues.dailyAiQuota = parsed.data.dailyAiQuota;

    const [row] = await tx
      .update(workspaces)
      .set(patchValues)
      .where(eq(workspaces.id, id))
      .returning({
        id: workspaces.id,
        name: workspaces.name,
        allowAdminApi: workspaces.allowAdminApi,
        dailyAiQuota: workspaces.dailyAiQuota,
      });

    return row ?? null;
  });

  if (!updated) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }

  await logSuperAdminAudit({
    actorEmail: adminEmail,
    action: "workspace.ai_access.update",
    targetWorkspaceId: updated.id,
    summary: `allowAdminApi=${updated.allowAdminApi}, dailyAiQuota=${updated.dailyAiQuota}`,
  }).catch(() => {});

  return NextResponse.json({ ok: true, workspace: updated });
}
