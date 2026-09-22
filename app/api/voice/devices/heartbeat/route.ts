import { NextRequest, NextResponse } from "next/server";
import { authenticateCallingDevice } from "@/lib/voice/device-auth";
import { db } from "@/db";
import { aiCallingDevices } from "@/db/schema.voice";
import { eq } from "drizzle-orm";
import { z } from "zod";

const HeartbeatSchema = z.object({
  batteryLevel: z.number().int().min(0).max(100).optional(),
  networkType: z.string().max(50).optional(),
  // Accept both "simInfo" (new) and "carrier" (legacy Android app field)
  simInfo: z.string().max(100).optional(),
  carrier: z.string().max(100).optional(),
  // Accept "idle" as alias for "online" (legacy Android app sends "idle")
  status: z
    .enum(["online", "busy", "offline", "idle"])
    .default("online")
    .transform((s) => (s === "idle" ? "online" : s) as "online" | "busy" | "offline"),
  capabilities: z.record(z.string(), z.unknown()).optional(),
});

/**
 * Health check ping handler for Android app connection tests.
 */
export async function GET() {
  return NextResponse.json({
    ok: true,
    service: "Omnichat Gateway Heartbeat API",
    status: "healthy",
    timestamp: new Date().toISOString(),
  });
}

export async function HEAD() {
  return new Response(null, {
    status: 200,
    headers: {
      "X-Omnichat-Service": "Gateway-Heartbeat",
    },
  });
}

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
  // Accept "simInfo" or "carrier" (legacy Android app sends carrier)
  const simInfoValue = parsed.data.simInfo || parsed.data.carrier;
  if (simInfoValue) {
    updates.simInfo = simInfoValue;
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
