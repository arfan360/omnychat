import { db } from "@/db";
import {
  aiCallSchedules,
  aiCallingDevices,
  aiCallingSettings,
  aiCalls,
  scheduleStatusEnum,
} from "@/db/schema.voice";
import { and, eq, lte, lt, isNull, isNotNull, desc, inArray, notInArray } from "drizzle-orm";
import crypto from "crypto";

const ENDED_CALL_STATUSES = ["completed", "failed", "missed"] as const;

export type ScheduleStatus = (typeof scheduleStatusEnum.enumValues)[number];

export interface CallingSettings {
  autoCallingEnabled: boolean;
  defaultCallingMode: "computer" | "android" | "both";
  defaultDeviceId: string | null;
  fallbackPolicy: string;
  concurrencyLimit: number;
}

export interface DeviceLiveInfo {
  id: string;
  deviceName: string;
  deviceType: "computer" | "android";
  status: "online" | "offline" | "busy";
  isOnline: boolean;
  batteryLevel: number | null;
  networkType: string | null;
  simInfo: string | null;
  lastHeartbeatAt: Date | null;
  deviceToken: string | null;
}

/**
 * Retrieves or initializes workspace calling settings.
 */
export async function getCallingSettings(workspaceId: string): Promise<CallingSettings> {
  const [existing] = await db
    .select()
    .from(aiCallingSettings)
    .where(eq(aiCallingSettings.workspaceId, workspaceId))
    .limit(1);

  if (existing) {
    return {
      autoCallingEnabled: existing.autoCallingEnabled,
      defaultCallingMode: existing.defaultCallingMode as "computer" | "android" | "both",
      defaultDeviceId: existing.defaultDeviceId,
      fallbackPolicy: existing.fallbackPolicy,
      concurrencyLimit: existing.concurrencyLimit,
    };
  }

  // Initialize with defaults if not yet created
  const [created] = await db
    .insert(aiCallingSettings)
    .values({
      workspaceId,
      autoCallingEnabled: true,
      defaultCallingMode: "computer",
      fallbackPolicy: "none",
      concurrencyLimit: 2,
    })
    .returning();

  return {
    autoCallingEnabled: created.autoCallingEnabled,
    defaultCallingMode: created.defaultCallingMode as "computer" | "android" | "both",
    defaultDeviceId: created.defaultDeviceId,
    fallbackPolicy: created.fallbackPolicy,
    concurrencyLimit: created.concurrencyLimit,
  };
}

/**
 * Returns live status of all registered calling devices for a workspace.
 * Uses a strict 60-second heartbeat window: devices that have not reported
 * within 60 seconds are computed as offline.
 */
export async function getDevicesLiveStatus(workspaceId: string): Promise<DeviceLiveInfo[]> {
  const devices = await db
    .select()
    .from(aiCallingDevices)
    .where(and(eq(aiCallingDevices.workspaceId, workspaceId), eq(aiCallingDevices.isActive, true)))
    .orderBy(desc(aiCallingDevices.createdAt));

  const now = Date.now();
  const HEARTBEAT_TIMEOUT_MS = 90 * 1000; // 90 seconds (tolerant of mobile network radio transitions)

  return devices.map((d) => {
    const lastPing = d.lastHeartbeatAt ? new Date(d.lastHeartbeatAt).getTime() : 0;
    const isRecentlyActive = lastPing > 0 && now - lastPing < HEARTBEAT_TIMEOUT_MS;
    const computedStatus = isRecentlyActive ? (d.status === "busy" ? "busy" : "online") : "offline";

    return {
      id: d.id,
      deviceName: d.deviceName,
      deviceType: d.deviceType as "computer" | "android",
      status: computedStatus,
      isOnline: computedStatus !== "offline",
      batteryLevel: d.batteryLevel,
      networkType: d.networkType,
      simInfo: d.simInfo,
      lastHeartbeatAt: d.lastHeartbeatAt ? new Date(d.lastHeartbeatAt) : null,
      deviceToken: d.deviceToken,
    };
  });
}

/**
 * Atomic reservation lock for a scheduled call job.
 * Guarantees that even if both Computer and Android poll simultaneously,
 * exactly ONE device acquires the job.
 */
export async function claimNextScheduledJob(params: {
  workspaceId: string;
  deviceType: "computer" | "android";
  deviceId?: string;
}) {
  const settings = await getCallingSettings(params.workspaceId);

  // Requirement: If Automatic Calling is OFF, no scheduled calls start
  if (!settings.autoCallingEnabled) {
    return null;
  }

  const now = new Date();

  // Reclaim jobs whose device took the lock but died before dialing.
  // `releaseJobLock` is never called on hard device failure, and status only
  // leaves 'assigned' once the device reports 'initiating' — without this the
  // job would stay locked forever and never be retried.
  const STALE_LOCK_MS = 5 * 60 * 1000;
  const reclaimed = await db
    .update(aiCallSchedules)
    .set({
      status: "scheduled",
      executionLock: null,
      lockedAt: null,
      errorMessage: "Reclaimed stale execution lock (device never started the call)",
      updatedAt: now,
    })
    .where(
      and(
        eq(aiCallSchedules.workspaceId, params.workspaceId),
        eq(aiCallSchedules.status, "assigned"),
        isNotNull(aiCallSchedules.executionLock),
        lt(aiCallSchedules.lockedAt, new Date(now.getTime() - STALE_LOCK_MS))
      )
    )
    .returning({ id: aiCallSchedules.id, resultCallId: aiCallSchedules.resultCallId });

  // The job row created when the dead device claimed the lock must not be left
  // as a permanent "connecting" call in the history.
  const orphanCallIds = reclaimed
    .map((row) => row.resultCallId)
    .filter((id): id is string => !!id);
  if (orphanCallIds.length > 0) {
    await db
      .update(aiCalls)
      .set({
        status: "failed",
        endedAt: new Date(),
        errorMessage: "Device never started the call (stale execution lock reclaimed)",
      })
      .where(and(inArray(aiCalls.id, orphanCallIds), notInArray(aiCalls.status, [...ENDED_CALL_STATUSES])));
  }

  // Find candidate scheduled jobs that are due
  const candidates = await db
    .select()
    .from(aiCallSchedules)
    .where(
      and(
        eq(aiCallSchedules.workspaceId, params.workspaceId),
        eq(aiCallSchedules.status, "scheduled"),
        lte(aiCallSchedules.scheduledAt, now),
        isNull(aiCallSchedules.executionLock)
      )
    )
    .orderBy(aiCallSchedules.scheduledAt)
    .limit(10);

  for (const job of candidates) {
    // Mode compatibility check
    const mode = job.callingMode;
    let isEligible = false;

    if (mode === "both") {
      isEligible = true;
    } else if (mode === "computer" && params.deviceType === "computer") {
      isEligible = true;
    } else if (mode === "android" && params.deviceType === "android") {
      // If a specific Android phone is required, ensure deviceId matches
      if (!job.assignedDeviceId || job.assignedDeviceId === params.deviceId) {
        isEligible = true;
      }
    } else if (job.fallbackPolicy === "fallback_to_android" && params.deviceType === "android") {
      isEligible = true;
    } else if (job.fallbackPolicy === "fallback_to_computer" && params.deviceType === "computer") {
      isEligible = true;
    }

    if (!isEligible) continue;

    // Attempt atomic lock
    const lockToken = `lock_${Date.now()}_${crypto.randomUUID()}`;
    const [claimed] = await db
      .update(aiCallSchedules)
      .set({
        status: "assigned",
        executionLock: lockToken,
        lockedAt: now,
        assignedDeviceId: params.deviceId ?? job.assignedDeviceId,
        updatedAt: now,
      })
      .where(
        and(
          eq(aiCallSchedules.id, job.id),
          eq(aiCallSchedules.status, "scheduled"),
          isNull(aiCallSchedules.executionLock)
        )
      )
      .returning();

    if (claimed) {
      return claimed;
    }
    // If another device raced and claimed it first, loop continues to next candidate
  }

  return null;
}

/**
 * Releases an atomic execution lock in case of network loss or execution failure.
 */
export async function releaseJobLock(jobId: string, lockToken: string, errorMessage?: string) {
  return db
    .update(aiCallSchedules)
    .set({
      status: "scheduled",
      executionLock: null,
      lockedAt: null,
      errorMessage: errorMessage ?? null,
      updatedAt: new Date(),
    })
    .where(and(eq(aiCallSchedules.id, jobId), eq(aiCallSchedules.executionLock, lockToken)));
}

/**
 * Updates call schedule status through its lifecycle.
 */
export async function updateJobStatus(params: {
  jobId: string;
  status: ScheduleStatus;
  resultCallId?: string;
  errorMessage?: string;
}) {
  const updates: Record<string, unknown> = {
    status: params.status,
    updatedAt: new Date(),
  };

  if (params.resultCallId) {
    updates.resultCallId = params.resultCallId;
  }
  if (params.errorMessage) {
    updates.errorMessage = params.errorMessage;
  }
  if (params.status === "completed" || params.status === "failed" || params.status === "no_answer" || params.status === "busy") {
    updates.completedAt = new Date();
    updates.executionLock = null;
  } else if (params.status === "initiating" || params.status === "connected") {
    updates.executedAt = new Date();
  }

  return db.update(aiCallSchedules).set(updates).where(eq(aiCallSchedules.id, params.jobId));
}
