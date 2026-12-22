/**
 * POST /api/sms/import/start
 *
 * Creates a new SMS import session and returns its ID.
 * The Android app calls this once before submitting batches.
 *
 * Body: { workspaceId: string, totalFound: number, deviceId?: string }
 */

import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { smsImportSessions } from "@/db/schema.sms";
import { z } from "zod";

import { authenticateCallingDevice } from "@/lib/voice/device-auth";

const bodySchema = z.object({
  workspaceId: z.string().uuid().optional(),
  totalFound: z.number().int().min(0).default(0),
  deviceId: z.string().optional(),
});

export async function POST(req: NextRequest) {
  try {
    let resolvedWorkspaceId: string | null = null;
    let resolvedDeviceId: string | null = null;
    let totalFound = 0;

    const session = await getSession();
    if (session) {
      const raw = await req.json();
      const parsed = bodySchema.safeParse(raw);
      if (!parsed.success || !parsed.data.workspaceId) {
        return NextResponse.json({ error: "Invalid request body or workspaceId missing" }, { status: 400 });
      }
      resolvedWorkspaceId = parsed.data.workspaceId;
      resolvedDeviceId = parsed.data.deviceId ?? null;
      totalFound = parsed.data.totalFound;
      await requireWorkspaceRole(session.userId, resolvedWorkspaceId, ["owner", "admin", "agent"]);
    } else {
      // Authenticate via X-Device-Token
      try {
        const device = await authenticateCallingDevice(req);
        resolvedWorkspaceId = device.workspaceId;
        resolvedDeviceId = device.deviceId;
        const raw = await req.json();
        const parsed = bodySchema.safeParse(raw);
        totalFound = parsed.success ? parsed.data.totalFound : 0;
      } catch {
        return NextResponse.json({ error: "Unauthorized: session or device token required" }, { status: 401 });
      }
    }

    const [session_] = await db
      .insert(smsImportSessions)
      .values({
        workspaceId: resolvedWorkspaceId!,
        totalFound,
        deviceId: resolvedDeviceId,
        status: "running",
        startedAt: new Date(),
        updatedAt: new Date(),
      })
      .returning({ id: smsImportSessions.id });

    return NextResponse.json({ importSessionId: session_.id }, { status: 201 });
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Internal error";
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}
