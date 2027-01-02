import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import {
  workspaces,
  workspacePlatformPermissions,
  platformPermissionRequests,
} from "@/db/schema.core";
import { withSystemContext } from "@/lib/db/rls-context";
import {
  PlatformKeySchema,
  getPlatformMeta,
  logSuperAdminAudit,
} from "@/lib/auth/platform-permissions";
import { fireAndForget, notifyWorkspace } from "@/lib/notifications/notify";

const TogglePermissionSchema = z.object({
  mode: z.literal("toggle"),
  workspaceId: z.string().uuid(),
  platformKey: PlatformKeySchema,
  enabled: z.boolean(),
  note: z.string().max(300).optional(),
});

const DecideRequestSchema = z.object({
  mode: z.literal("decide_request"),
  requestId: z.string().uuid(),
  decision: z.enum(["approved", "rejected"]),
  adminNote: z.string().max(500).optional(),
});

const PatchSchema = z.discriminatedUnion("mode", [
  TogglePermissionSchema,
  DecideRequestSchema,
]);

/**
 * Super Admin Platform Permissions & Request Decision API.
 */
export async function PATCH(req: NextRequest) {
  const host = req.headers.get("host");
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(host);
  } catch (err: unknown) {
    const error = err instanceof Error ? err.message : "Super Admin authorization required";
    return NextResponse.json({ error }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = PatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid request payload", details: parsed.error.flatten() }, { status: 400 });
  }

  try {
    if (parsed.data.mode === "toggle") {
      const { workspaceId, platformKey, enabled, note } = parsed.data;
      const meta = getPlatformMeta(platformKey);

      const wsName = await withSystemContext(async (tx) => {
        const [ws] = await tx
          .select({ id: workspaces.id, name: workspaces.name })
          .from(workspaces)
          .where(eq(workspaces.id, workspaceId))
          .limit(1);
        if (!ws) return null;

        await tx
          .insert(workspacePlatformPermissions)
          .values({
            workspaceId,
            platformKey,
            enabled,
            grantedByEmail: admin.email,
            note: note ?? null,
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [
              workspacePlatformPermissions.workspaceId,
              workspacePlatformPermissions.platformKey,
            ],
            set: {
              enabled,
              grantedByEmail: admin.email,
              note: note ?? null,
              updatedAt: new Date(),
            },
          });

        return ws.name;
      });

      if (!wsName) {
        return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
      }

      await logSuperAdminAudit({
        actorEmail: admin.email,
        action: enabled ? "permission.granted" : "permission.revoked",
        targetWorkspaceId: workspaceId,
        targetWorkspaceName: wsName,
        summary: `${wsName} — ${meta.labelBn} (${platformKey}) ${enabled ? "চালু (ON)" : "বন্ধ (OFF)"} করা হয়েছে`,
        meta: { platformKey, enabled, note: note ?? null },
      });

      return NextResponse.json({ success: true, workspaceId, platformKey, enabled });
    }

    // Decide a merchant's permission request
    const { requestId, decision, adminNote } = parsed.data;

    const decided = await withSystemContext(async (tx) => {
      const [reqRow] = await tx
        .select({
          id: platformPermissionRequests.id,
          workspaceId: platformPermissionRequests.workspaceId,
          platformKey: platformPermissionRequests.platformKey,
          status: platformPermissionRequests.status,
          requestedByEmail: platformPermissionRequests.requestedByEmail,
          workspaceName: workspaces.name,
        })
        .from(platformPermissionRequests)
        .innerJoin(workspaces, eq(platformPermissionRequests.workspaceId, workspaces.id))
        .where(eq(platformPermissionRequests.id, requestId))
        .limit(1);

      if (!reqRow) return null;

      await tx
        .update(platformPermissionRequests)
        .set({
          status: decision,
          adminNote: adminNote ?? null,
          decidedByEmail: admin.email,
          decidedAt: new Date(),
          updatedAt: new Date(),
        })
        .where(
          and(
            eq(platformPermissionRequests.id, requestId),
            eq(platformPermissionRequests.workspaceId, reqRow.workspaceId)
          )
        );

      // On approve, immediately enable the platform permission on that workspace
      if (decision === "approved") {
        await tx
          .insert(workspacePlatformPermissions)
          .values({
            workspaceId: reqRow.workspaceId,
            platformKey: reqRow.platformKey,
            enabled: true,
            grantedByEmail: admin.email,
            note: adminNote ?? "Approved via permission request",
            updatedAt: new Date(),
          })
          .onConflictDoUpdate({
            target: [
              workspacePlatformPermissions.workspaceId,
              workspacePlatformPermissions.platformKey,
            ],
            set: {
              enabled: true,
              grantedByEmail: admin.email,
              note: adminNote ?? "Approved via permission request",
              updatedAt: new Date(),
            },
          });
      }

      return reqRow;
    });

    if (!decided) {
      return NextResponse.json({ error: "Permission request not found" }, { status: 404 });
    }

    const meta = getPlatformMeta(decided.platformKey);
    const noteSuffix = adminNote?.trim() ? `\n\nঅ্যাডমিন বার্তা: ${adminNote.trim()}` : "";
    fireAndForget(
      notifyWorkspace({
        workspaceId: decided.workspaceId,
        type: decision === "approved" ? "permission_approved" : "permission_rejected",
        title:
          decision === "approved"
            ? `✅ ${meta.labelBn} অনুমতি চালু হয়েছে!`
            : `⚠️ ${meta.labelBn} অনুমতির অনুরোধ প্রত্যাখ্যাত`,
        body:
          decision === "approved"
            ? `আপনার "${meta.labelBn}" প্ল্যাটফর্ম অ্যাক্সেস অনুমোদন করা হয়েছে। এখনই ব্যবহার শুরু করতে পারেন।${noteSuffix}`
            : `আপনার "${meta.labelBn}" অনুমতির অনুরোধটি অনুমোদিত হয়নি।${noteSuffix}`,
        linkUrl: "/messages",
        urgent: true,
      })
    );

    await logSuperAdminAudit({
      actorEmail: admin.email,
      action: decision === "approved" ? "permission_request.approved" : "permission_request.rejected",
      targetWorkspaceId: decided.workspaceId,
      targetWorkspaceName: decided.workspaceName,
      summary: `${decided.workspaceName} (${decided.requestedByEmail})-এর ${meta.labelBn} অনুমোদন অনুরোধ ${decision === "approved" ? "অনুমোদিত" : "প্রত্যাখ্যাত"}`,
      meta: { requestId, platformKey: decided.platformKey, adminNote: adminNote ?? null },
    });

    return NextResponse.json({ success: true, requestId, status: decision });
  } catch (err) {
    console.error("Admin permissions PATCH error:", err);
    return NextResponse.json({ error: "Failed to update permission." }, { status: 500 });
  }
}
