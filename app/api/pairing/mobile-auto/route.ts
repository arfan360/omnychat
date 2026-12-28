import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { aiCallingDevices } from "@/db/schema.voice";
import { withTenantContext } from "@/lib/db/rls-context";

const MobileAutoPairSchema = z.object({
  deviceName: z.string().trim().min(1).max(100).default("Android Phone"),
  simInfo: z.string().max(120).optional(),
});

/**
 * POST /api/pairing/mobile-auto
 * Zero-Token UX for the Hybrid Android APK:
 * Right after logging in with email + password (`POST /api/auth/login`),
 * the app calls this endpoint with its Bearer/Cookie session to automatically
 * register (or refresh) the Android calling gateway device and receive its token.
 */
export async function POST(request: NextRequest) {
  const session = await getSession(request);
  if (!session) return NextResponse.json({ error: "UNAUTHORIZED" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "NO_WORKSPACE" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const body = await request.json().catch(() => ({}));
  const parsed = MobileAutoPairSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "INVALID_INPUT" }, { status: 400 });
  }

  const device = await withTenantContext(workspaceId, async (tx) => {
    const [existing] = await tx
      .select()
      .from(aiCallingDevices)
      .where(
        and(
          eq(aiCallingDevices.workspaceId, workspaceId),
          eq(aiCallingDevices.deviceType, "android"),
          eq(aiCallingDevices.deviceName, parsed.data.deviceName)
        )
      )
      .limit(1);

    const freshToken = `dev_${crypto.randomBytes(32).toString("hex")}`;

    if (existing) {
      const [updated] = await tx
        .update(aiCallingDevices)
        .set({
          deviceToken: freshToken,
          simInfo: parsed.data.simInfo ?? existing.simInfo,
          isActive: true,
          updatedAt: new Date(),
        })
        .where(eq(aiCallingDevices.id, existing.id))
        .returning({
          id: aiCallingDevices.id,
          deviceName: aiCallingDevices.deviceName,
          deviceToken: aiCallingDevices.deviceToken,
          status: aiCallingDevices.status,
        });
      return updated;
    }

    const [created] = await tx
      .insert(aiCallingDevices)
      .values({
        workspaceId,
        deviceName: parsed.data.deviceName,
        deviceType: "android",
        deviceToken: freshToken,
        simInfo: parsed.data.simInfo ?? null,
        status: "offline",
        isActive: true,
      })
      .returning({
        id: aiCallingDevices.id,
        deviceName: aiCallingDevices.deviceName,
        deviceToken: aiCallingDevices.deviceToken,
        status: aiCallingDevices.status,
      });
    return created;
  });

  return NextResponse.json({
    ok: true,
    workspaceName: context.activeWorkspace.name,
    device,
  });
}
