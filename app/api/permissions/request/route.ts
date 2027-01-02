import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { isSuperAdminEmail } from "@/lib/auth/super-admin";
import {
  platformPermissionRequests,
  workspacePlatformPermissions,
} from "@/db/schema.core";
import { withTenantContext } from "@/lib/db/rls-context";
import {
  PLATFORM_CATALOG,
  PlatformKeySchema,
  getPlatformMeta,
} from "@/lib/auth/platform-permissions";
import { fireAndForget, notifySuperAdmins } from "@/lib/notifications/notify";

const RequestAccessSchema = z.object({
  platformKey: PlatformKeySchema,
  businessDetails: z.string().trim().max(500).optional(),
});

/**
 * Merchant-facing Platform Permissions API.
 * Strictly tenant-isolated — uses ONLY the authenticated user's active workspace from session.
 */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  }

  const workspaceId = context.activeWorkspace.id;
  const isSuper = isSuperAdminEmail(session.email);

  const { permRows, requestRows } = await withTenantContext(workspaceId, async (tx) => {
    const [p, r] = await Promise.all([
      tx
        .select({
          platformKey: workspacePlatformPermissions.platformKey,
          enabled: workspacePlatformPermissions.enabled,
          note: workspacePlatformPermissions.note,
          updatedAt: workspacePlatformPermissions.updatedAt,
        })
        .from(workspacePlatformPermissions)
        .where(eq(workspacePlatformPermissions.workspaceId, workspaceId)),
      tx
        .select({
          id: platformPermissionRequests.id,
          platformKey: platformPermissionRequests.platformKey,
          businessDetails: platformPermissionRequests.businessDetails,
          status: platformPermissionRequests.status,
          adminNote: platformPermissionRequests.adminNote,
          requestedByEmail: platformPermissionRequests.requestedByEmail,
          decidedAt: platformPermissionRequests.decidedAt,
          createdAt: platformPermissionRequests.createdAt,
        })
        .from(platformPermissionRequests)
        .where(eq(platformPermissionRequests.workspaceId, workspaceId))
        .orderBy(desc(platformPermissionRequests.createdAt))
        .limit(50),
    ]);
    return { permRows: p, requestRows: r };
  });

  const platforms = PLATFORM_CATALOG.map((item) => {
    const perm = permRows.find((p) => p.platformKey === item.key);
    const latestReq = requestRows.find((r) => r.platformKey === item.key) ?? null;
    return {
      ...item,
      enabled: isSuper ? true : perm?.enabled === true,
      note: perm?.note ?? null,
      updatedAt: perm?.updatedAt ?? null,
      latestRequest: latestReq,
    };
  });

  return NextResponse.json({
    workspace: context.activeWorkspace,
    isSuperAdmin: isSuper,
    platforms,
    requests: requestRows,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  }

  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json(
      { error: "শুধুমাত্র দোকানের মালিক বা অ্যাডমিন অনুমতির অনুরোধ পাঠাতে পারবেন।" },
      { status: 403 }
    );
  }

  const body = await req.json().catch(() => ({}));
  const parsed = RequestAccessSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid platform key or details" }, { status: 400 });
  }

  const { platformKey, businessDetails } = parsed.data;
  const workspaceId = context.activeWorkspace.id;

  const result = await withTenantContext(workspaceId, async (tx) => {
    // Check if already enabled
    const [existingPerm] = await tx
      .select({ enabled: workspacePlatformPermissions.enabled })
      .from(workspacePlatformPermissions)
      .where(
        and(
          eq(workspacePlatformPermissions.workspaceId, workspaceId),
          eq(workspacePlatformPermissions.platformKey, platformKey)
        )
      )
      .limit(1);

    if (existingPerm?.enabled) {
      return { conflict: "already_enabled" as const };
    }

    // Check duplicate pending request
    const [pendingReq] = await tx
      .select({ id: platformPermissionRequests.id })
      .from(platformPermissionRequests)
      .where(
        and(
          eq(platformPermissionRequests.workspaceId, workspaceId),
          eq(platformPermissionRequests.platformKey, platformKey),
          eq(platformPermissionRequests.status, "pending")
        )
      )
      .limit(1);

    if (pendingReq) {
      return { conflict: "already_pending" as const };
    }

    const [created] = await tx
      .insert(platformPermissionRequests)
      .values({
        workspaceId,
        requestedByUserId: session.userId,
        requestedByEmail: session.email,
        platformKey,
        businessDetails: businessDetails || null,
        status: "pending",
      })
      .returning();

    return { created };
  });

  if ("conflict" in result) {
    if (result.conflict === "already_enabled") {
      return NextResponse.json(
        { error: "এই প্ল্যাটফর্মটি ইতিমধ্যেই আপনার দোকানের জন্য চালু আছে।" },
        { status: 409 }
      );
    }
    return NextResponse.json(
      { error: "এই প্ল্যাটফর্মের জন্য একটি অনুরোধ ইতিমধ্যেই সুপার অ্যাডমিনের কাছে পেন্ডিং আছে।" },
      { status: 409 }
    );
  }

  const meta = getPlatformMeta(platformKey);
  fireAndForget(
    notifySuperAdmins({
      type: "permission_request",
      title: `🔐 নতুন অনুমতির অনুরোধ: ${meta.labelBn} (${context.activeWorkspace.name})`,
      body: businessDetails ? businessDetails.slice(0, 200) : `আবেদনকারী: ${session.email}`,
      linkUrl: `/admin?tab=requests&replyWorkspace=${workspaceId}`,
      urgent: true,
    })
  );

  return NextResponse.json({ success: true, request: result.created }, { status: 201 });
}
