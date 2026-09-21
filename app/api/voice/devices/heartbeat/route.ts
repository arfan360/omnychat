import { NextRequest, NextResponse } from "next/server";
import { authenticateCallingDevice } from "@/lib/voice/device-auth";
import { db } from "@/db";
import { aiCallingDevices } from "@/db/schema.voice";
import { eq } from "drizzle-orm";
import { z } from "zod";

const HeartbeatSchema = z.object({
  batteryLevel: z.number().int().min(0).max(100).optional(),
  networkType: z.string().max(50).optional(),
  simInfo: z.string().max(100).optional(),
  status: z.enum(["online", "busy", "offline"]).default("online"),
  capabilities: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Heartbeat ping from Android phone or background device worker.
 * Authenticated via X-Device-Token.
 */
export async function POST(request: NextRequest) {
  let authDevice;
  try {
    authDevice = await authenticateCallingDevice(request);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Device authentication failed" },
      { status: 401 }
    );
  }

  const body = await request.json().catch(() => ({}));
  const parsed = HeartbeatSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid heartbeat payload" }, { status: 400 });
  }

  const updates: Record<string, unknown> = {
    status: parsed.data.status,
    lastHeartbeatAt: new Date(),
    updatedAt: new Date(),
  };

  if (parsed.data.batteryLevel !== undefined) {
    updates.batteryLevel = parsed.data.batteryLevel;
  }
  if (parsed.data.networkType) {
    updates.networkType = parsed.data.networkType;
  }
  if (parsed.data.simInfo) {
    updates.simInfo = parsed.data.simInfo;
  }
  if (parsed.data.capabilities) {
    updates.capabilities = parsed.data.capabilities;
  }

  await db.update(aiCallingDevices).set(updates).where(eq(aiCallingDevices.id, authDevice.deviceId));

  return NextResponse.json({
    ok: true,
    deviceId: authDevice.deviceId,
    workspaceId: authDevice.workspaceId,
    timestamp: new Date().toISOString(),
  });
}
