import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { aiCallingDevices } from "@/db/schema.voice";
import { eq, and } from "drizzle-orm";
import { getDevicesLiveStatus } from "@/lib/voice/scheduler";
import crypto from "crypto";
import { z } from "zod";

const RegisterDeviceSchema = z.object({
  deviceName: z.string().min(1).max(100),
  deviceType: z.enum(["computer", "android"]).default("android"),
  simInfo: z.string().optional(),
});

/**
 * Lists registered calling devices and live status for current workspace.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  await requireWorkspaceRole(session.userId, membership.workspaceId, ["owner", "admin", "agent"]);

  const devices = await getDevicesLiveStatus(membership.workspaceId);
  return NextResponse.json({ devices });
}

/**
 * Registers a new calling device (Computer or Android Phone) and produces
 * a secure device token for device authentication.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  await requireWorkspaceRole(session.userId, membership.workspaceId, ["owner", "admin"]);

  const body = await request.json().catch(() => ({}));
  const parsed = RegisterDeviceSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid device data", details: parsed.error }, { status: 400 });
  }

  // Generate a cryptographically secure 64-character token
  const deviceToken = `dev_${crypto.randomBytes(32).toString("hex")}`;

  const [created] = await db
    .insert(aiCallingDevices)
    .values({
      workspaceId: membership.workspaceId,
      deviceName: parsed.data.deviceName,
      deviceType: parsed.data.deviceType,
      deviceToken,
      simInfo: parsed.data.simInfo ?? null,
      status: "offline",
      isActive: true,
    })
    .returning({
      id: aiCallingDevices.id,
      deviceName: aiCallingDevices.deviceName,
      deviceType: aiCallingDevices.deviceType,
      deviceToken: aiCallingDevices.deviceToken,
      status: aiCallingDevices.status,
    });

  return NextResponse.json({ device: created });
}

/**
 * Deletes or revokes a calling device.
 */
export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  await requireWorkspaceRole(session.userId, membership.workspaceId, ["owner", "admin"]);

  const { searchParams } = new URL(request.url);
  const deviceId = searchParams.get("deviceId");
  if (!deviceId) return NextResponse.json({ error: "Missing deviceId" }, { status: 400 });

  await db
    .delete(aiCallingDevices)
    .where(and(eq(aiCallingDevices.id, deviceId), eq(aiCallingDevices.workspaceId, membership.workspaceId)));

  return NextResponse.json({ ok: true });
}
