import { NextRequest, NextResponse } from "next/server";
import { authenticateCallingDevice } from "@/lib/voice/device-auth";
import { db } from "@/db";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { aiAgents } from "@/db/schema.ai";
import { workspaces } from "@/db/schema.core";
import { eq, and } from "drizzle-orm";
import { z } from "zod";

const InboundStartSchema = z.object({
  callerNumber: z.string().optional(),
});

const InboundCompleteSchema = z.object({
  callId: z.string().uuid(),
  durationSeconds: z.number().int().min(0).default(0),
  status: z.enum(["completed", "failed", "missed"]).default("completed"),
});

/**
 * Android Device Gateway — Inbound (Incoming) Call Registration.
 * When an incoming call arrives at the phone's SIM card, this endpoint creates
 * an active incoming call record and returns the agent's greeting.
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
  const parsed = InboundStartSchema.safeParse(body);
  const callerNumber = parsed.success ? parsed.data.callerNumber || "Unknown Caller" : "Unknown Caller";

  // Resolve default agent
  const [defaultAgent] = await db
    .select()
    .from(aiAgents)
    .where(and(eq(aiAgents.workspaceId, authDevice.workspaceId), eq(aiAgents.isActive, true)))
    .limit(1);

  const [ws] = await db
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, authDevice.workspaceId))
    .limit(1);

  const businessName = ws?.name || "আমাদের প্রতিষ্ঠান";
  const agentGreeting =
    defaultAgent?.greeting ||
    `আসসালামু আলাইকুম, ${businessName}-এ আপনাকে স্বাগতম। আমি কীভাবে আপনাকে সাহায্য করতে পারি?`;

  const [callRecord] = await db
    .insert(aiCalls)
    .values({
      workspaceId: authDevice.workspaceId,
      agentId: defaultAgent?.id ?? null,
      source: "android",
      callingMode: "android",
      deviceId: authDevice.deviceId,
      deviceName: authDevice.deviceName,
      direction: "inbound",
      status: "active",
    })
    .returning({ id: aiCalls.id });

  // Record initial inbound greeting in aiCallMessages
  await db.insert(aiCallMessages).values({
    callId: callRecord.id,
    workspaceId: authDevice.workspaceId,
    speaker: "ai",
    transcriptText: agentGreeting,
  });

  return NextResponse.json({
    ok: true,
    callId: callRecord.id,
    greeting: agentGreeting,
    businessName,
  });
}

/**
 * Android Device Gateway — Inbound Call Completion.
 */
export async function PATCH(request: NextRequest) {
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
  const parsed = InboundCompleteSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid payload", details: parsed.error }, { status: 400 });
  }

  const { callId, durationSeconds, status } = parsed.data;

  await db
    .update(aiCalls)
    .set({
      durationSeconds,
      status,
      endedAt: new Date(),
    })
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, authDevice.workspaceId)));

  return NextResponse.json({ ok: true });
}
