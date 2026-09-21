import { NextRequest } from "next/server";
import { db } from "@/db";
import { aiCallingDevices } from "@/db/schema.voice";
import { eq, and } from "drizzle-orm";
import { TenantAccessError } from "@/lib/auth/tenant";

export interface AuthenticatedDevice {
  deviceId: string;
  workspaceId: string;
  deviceName: string;
  deviceType: "computer" | "android";
}

/**
 * Mandatory security choke point for all Android calling device requests.
 * Resolves tenant identity (workspaceId) and device identity exclusively
 * from the cryptographically verified X-Device-Token header.
 * 
 * Never trusts client-supplied workspaceId or deviceId in request bodies.
 */
export async function authenticateCallingDevice(
  request: NextRequest
): Promise<AuthenticatedDevice> {
  const authHeader = request.headers.get("x-device-token") || request.headers.get("authorization");
  if (!authHeader) {
    throw new TenantAccessError("Missing X-Device-Token or Authorization header");
  }

  const token = authHeader.startsWith("Bearer ") ? authHeader.substring(7).trim() : authHeader.trim();
  if (!token || token.length < 16) {
    throw new TenantAccessError("Invalid device authentication token");
  }

  const [device] = await db
    .select({
      id: aiCallingDevices.id,
      workspaceId: aiCallingDevices.workspaceId,
      deviceName: aiCallingDevices.deviceName,
      deviceType: aiCallingDevices.deviceType,
      isActive: aiCallingDevices.isActive,
      status: aiCallingDevices.status,
    })
    .from(aiCallingDevices)
    .where(and(eq(aiCallingDevices.deviceToken, token), eq(aiCallingDevices.isActive, true)))
    .limit(1);

  if (!device) {
    throw new TenantAccessError("Device token not recognized or device is deactivated");
  }

  // Update last seen timestamp asynchronously without blocking the request
  db.update(aiCallingDevices)
    .set({
      lastHeartbeatAt: new Date(),
      status: device.status === "offline" ? "online" : device.status,
      updatedAt: new Date(),
    })
    .where(eq(aiCallingDevices.id, device.id))
    .catch((err) => console.error("[device-auth] failed to touch heartbeat:", err));

  return {
    deviceId: device.id,
    workspaceId: device.workspaceId,
    deviceName: device.deviceName,
    deviceType: device.deviceType as "computer" | "android",
  };
}
