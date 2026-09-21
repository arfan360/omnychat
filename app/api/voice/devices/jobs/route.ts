import { NextRequest, NextResponse } from "next/server";
import { authenticateCallingDevice } from "@/lib/voice/device-auth";
import { db } from "@/db";
import { aiCalls, aiCallSchedules } from "@/db/schema.voice";
import { aiAgents } from "@/db/schema.ai";
import { eq, and } from "drizzle-orm";
import { claimNextScheduledJob, updateJobStatus } from "@/lib/voice/scheduler";
import { z } from "zod";

const JobUpdateSchema = z.object({
  jobId: z.string().uuid(),
  callId: z.string().uuid().optional(),
  status: z.enum([
    "initiating",
    "ringing",
    "connected",
    "ai_active",
    "completed",
    "no_answer",
    "busy",
    "failed",
  ]),
  durationSeconds: z.number().int().min(0).optional(),
  errorMessage: z.string().optional(),
});

/**
 * Android Device Gateway — Poll / Claim Job.
 * Works independently of whether the Computer is ON or OFF.
 * Authenticated via X-Device-Token.
 */
export async function GET(request: NextRequest) {
  let authDevice;
  try {
    authDevice = await authenticateCallingDevice(request);
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Device authentication failed" },
      { status: 401 }
    );
  }

  // Claim next eligible scheduled call for this Android device
  const claimedJob = await claimNextScheduledJob({
    workspaceId: authDevice.workspaceId,
    deviceType: authDevice.deviceType,
    deviceId: authDevice.deviceId,
  });

  if (!claimedJob) {
    return NextResponse.json({ job: null });
  }

  // Create corresponding ai_calls tracking record
  let agentGreeting = "Hello, thanks for taking my call.";
  let agentName = "Assistant";

  if (claimedJob.agentId) {
    const [agent] = await db
      .select({ name: aiAgents.name, greeting: aiAgents.greeting })
      .from(aiAgents)
      .where(eq(aiAgents.id, claimedJob.agentId))
      .limit(1);

    if (agent) {
      agentName = agent.name;
      agentGreeting = agent.greeting || `Hello, I'm ${agent.name} calling on behalf of our team.`;
    }
  }

  const [callRecord] = await db
    .insert(aiCalls)
    .values({
      workspaceId: authDevice.workspaceId,
      agentId: claimedJob.agentId,
      source: "android",
      callingMode: "android",
      deviceId: authDevice.deviceId,
      deviceName: authDevice.deviceName,
      scheduleId: claimedJob.id,
      direction: "outbound",
      status: "connecting",
    })
    .returning({ id: aiCalls.id });

  // Link call record back to schedule
  await db
    .update(aiCallSchedules)
    .set({ resultCallId: callRecord.id })
    .where(eq(aiCallSchedules.id, claimedJob.id));

  return NextResponse.json({
    job: {
      id: claimedJob.id,
      callId: callRecord.id,
      phoneNumber: claimedJob.phoneNumber,
      customerPhoneNumber: claimedJob.phoneNumber,
      customerName: claimedJob.customerName,
      customInstructions: claimedJob.customInstructions,
      callSettings: claimedJob.callSettings,
      lockToken: claimedJob.executionLock,
      agent: {
        id: claimedJob.agentId,
        name: agentName,
        greeting: agentGreeting,
      },
    },
  });
}

/**
 * Android Device Gateway — Report Job & Call Status.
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
  const parsed = JobUpdateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid status update payload", details: parsed.error }, { status: 400 });
  }

  const { jobId, callId, status, durationSeconds, errorMessage } = parsed.data;

  // Validate job belongs to this workspace and retrieve linked resultCallId
  const [job] = await db
    .select({ id: aiCallSchedules.id, resultCallId: aiCallSchedules.resultCallId })
    .from(aiCallSchedules)
    .where(and(eq(aiCallSchedules.id, jobId), eq(aiCallSchedules.workspaceId, authDevice.workspaceId)))
    .limit(1);

  if (!job) {
    return NextResponse.json({ error: "Job not found for this device's tenant" }, { status: 404 });
  }

  const effectiveCallId = callId || job.resultCallId;

  // Update schedule status
  await updateJobStatus({
    jobId,
    status,
    resultCallId: effectiveCallId ?? undefined,
    errorMessage,
  });

  // Map to aiCalls status
  if (effectiveCallId) {
    const callStatusMap: Record<string, "connecting" | "active" | "completed" | "failed" | "missed"> = {
      initiating: "connecting",
      ringing: "connecting",
      connected: "active",
      ai_active: "active",
      completed: "completed",
      no_answer: "missed",
      busy: "missed",
      failed: "failed",
    };

    const mappedCallStatus = callStatusMap[status] ?? "connecting";
    const callUpdates: Record<string, unknown> = {
      status: mappedCallStatus,
      errorMessage: errorMessage ?? null,
    };

    if (durationSeconds !== undefined) {
      callUpdates.durationSeconds = durationSeconds;
    }
    if (["completed", "no_answer", "busy", "failed"].includes(status)) {
      callUpdates.endedAt = new Date();
    }

    await db
      .update(aiCalls)
      .set(callUpdates)
      .where(and(eq(aiCalls.id, effectiveCallId), eq(aiCalls.workspaceId, authDevice.workspaceId)));
  }

  return NextResponse.json({ ok: true, status });
}
