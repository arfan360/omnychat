import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiCallSchedules, aiCallingDevices, aiCalls } from "@/db/schema.voice";
import { aiAgents } from "@/db/schema.ai";
import { eq, and, desc } from "drizzle-orm";
import { z } from "zod";

const BulkRecipientSchema = z.object({
  phoneNumber: z.string().min(3).max(30),
  customerName: z.string().max(100).optional(),
  scheduledAt: z.string().optional(),
  customInstructions: z.string().max(2000).optional(),
});

const CreateScheduleSchema = z.object({
  phoneNumber: z.string().min(3).max(30).optional(),
  customerName: z.string().max(100).optional(),
  bulkRecipients: z.array(BulkRecipientSchema).optional(),
  intervalMinutes: z.number().min(0).max(60).default(2),
  scheduledAt: z.string().datetime().or(z.string().min(10)), // ISO or parseable datetime
  repeatInterval: z.enum(["none", "daily", "weekly", "custom"]).default("none"),
  callingMode: z.enum(["computer", "android", "both"]).default("computer"),
  assignedDeviceId: z.string().uuid().nullable().optional(),
  fallbackPolicy: z.enum(["none", "fallback_to_android", "fallback_to_computer", "smart_balance"]).default("none"),
  customInstructions: z.string().max(2000).optional(),
  agentId: z.string().uuid().optional(),
  callSettings: z
    .object({
      maxDurationSeconds: z.number().int().min(30).max(3600).default(300),
      bargeIn: z.boolean().default(true),
      languageMode: z.string().default("auto"),
    })
    .default({ maxDurationSeconds: 300, bargeIn: true, languageMode: "auto" }),
});

/**
 * Lists scheduled calls for the active workspace.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const schedules = await db
    .select({
      id: aiCallSchedules.id,
      phoneNumber: aiCallSchedules.phoneNumber,
      customerName: aiCallSchedules.customerName,
      callingMode: aiCallSchedules.callingMode,
      assignedDeviceId: aiCallSchedules.assignedDeviceId,
      deviceName: aiCallingDevices.deviceName,
      fallbackPolicy: aiCallSchedules.fallbackPolicy,
      scheduledAt: aiCallSchedules.scheduledAt,
      repeatInterval: aiCallSchedules.repeatInterval,
      customInstructions: aiCallSchedules.customInstructions,
      callSettings: aiCallSchedules.callSettings,
      status: aiCallSchedules.status,
      executionLock: aiCallSchedules.executionLock,
      errorMessage: aiCallSchedules.errorMessage,
      createdAt: aiCallSchedules.createdAt,
    })
    .from(aiCallSchedules)
    .leftJoin(aiCallingDevices, eq(aiCallSchedules.assignedDeviceId, aiCallingDevices.id))
    .where(eq(aiCallSchedules.workspaceId, workspaceId))
    .orderBy(desc(aiCallSchedules.scheduledAt))
    .limit(50);

  return NextResponse.json({ schedules });
}

/**
 * Creates a scheduled call job.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await request.json().catch(() => ({}));
  const parsed = CreateScheduleSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid schedule data", details: parsed.error }, { status: 400 });
  }

  // Resolve default agent if not provided
  let agentId = parsed.data.agentId ?? null;
  if (!agentId) {
    const [defaultAgent] = await db
      .select({ id: aiAgents.id })
      .from(aiAgents)
      .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.isActive, true)))
      .limit(1);
    agentId = defaultAgent?.id ?? null;
  }

  const scheduledDate = new Date(parsed.data.scheduledAt);
  if (isNaN(scheduledDate.getTime())) {
    return NextResponse.json({ error: "Invalid scheduledAt date format" }, { status: 400 });
  }

  // Bulk recipients handling
  if (parsed.data.bulkRecipients && parsed.data.bulkRecipients.length > 0) {
    const intervalMs = (parsed.data.intervalMinutes ?? 2) * 60 * 1000;
    const valuesToInsert = parsed.data.bulkRecipients.map((recipient, index) => {
      let callTime: Date;
      if (recipient.scheduledAt) {
        const parsedCustomDate = new Date(recipient.scheduledAt);
        callTime = isNaN(parsedCustomDate.getTime()) ? scheduledDate : parsedCustomDate;
      } else {
        callTime = new Date(scheduledDate.getTime() + index * intervalMs);
      }

      return {
        workspaceId,
        agentId,
        phoneNumber: recipient.phoneNumber,
        customerName: recipient.customerName ?? null,
        callingMode: parsed.data.callingMode,
        assignedDeviceId: parsed.data.assignedDeviceId ?? null,
        fallbackPolicy: parsed.data.fallbackPolicy,
        scheduledAt: callTime,
        repeatInterval: parsed.data.repeatInterval,
        customInstructions: recipient.customInstructions || parsed.data.customInstructions || null,
        callSettings: parsed.data.callSettings,
        status: "scheduled" as const,
      };
    });

    const inserted = await db.insert(aiCallSchedules).values(valuesToInsert).returning();
    return NextResponse.json({
      success: true,
      count: inserted.length,
      schedules: inserted,
      message: `${inserted.length} calls successfully queued!`,
    });
  }

  // Single recipient handling
  if (!parsed.data.phoneNumber) {
    return NextResponse.json({ error: "Please provide a phone number or bulk recipients" }, { status: 400 });
  }

  const [schedule] = await db
    .insert(aiCallSchedules)
    .values({
      workspaceId,
      agentId,
      phoneNumber: parsed.data.phoneNumber,
      customerName: parsed.data.customerName ?? null,
      callingMode: parsed.data.callingMode,
      assignedDeviceId: parsed.data.assignedDeviceId ?? null,
      fallbackPolicy: parsed.data.fallbackPolicy,
      scheduledAt: scheduledDate,
      repeatInterval: parsed.data.repeatInterval,
      customInstructions: parsed.data.customInstructions ?? null,
      callSettings: parsed.data.callSettings,
      status: "scheduled",
    })
    .returning();

  return NextResponse.json({ schedule, count: 1 });
}

/**
 * Executes or marks status of a scheduled call job (e.g. for Computer Mode live dial).
 */
export async function PATCH(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const body = await request.json().catch(() => ({}));
  const { scheduleId, action, durationSeconds } = body;

  if (!scheduleId) {
    return NextResponse.json({ error: "Missing scheduleId" }, { status: 400 });
  }

  const [schedule] = await db
    .select()
    .from(aiCallSchedules)
    .where(and(eq(aiCallSchedules.id, scheduleId), eq(aiCallSchedules.workspaceId, workspaceId)))
    .limit(1);

  if (!schedule) {
    return NextResponse.json({ error: "Schedule not found" }, { status: 404 });
  }

  // Action: Launch live browser call
  if (action === "execute") {
    // Resolve agent
    let agentGreeting = "Hello, thanks for taking my call.";
    let agentName = "Assistant";

    if (schedule.agentId) {
      const [agent] = await db
        .select({ name: aiAgents.name, greeting: aiAgents.greeting })
        .from(aiAgents)
        .where(eq(aiAgents.id, schedule.agentId))
        .limit(1);

      if (agent) {
        agentName = agent.name;
        agentGreeting = agent.greeting || `Hello, I'm ${agent.name} calling on behalf of our team.`;
      }
    }

    // Create active ai_calls entry
    const [callRecord] = await db
      .insert(aiCalls)
      .values({
        workspaceId,
        agentId: schedule.agentId,
        source: "browser",
        callingMode: "computer",
        scheduleId: schedule.id,
        direction: "outbound",
        status: "active",
      })
      .returning({ id: aiCalls.id });

    // Update schedule
    await db
      .update(aiCallSchedules)
      .set({
        status: "connected",
        resultCallId: callRecord.id,
        executedAt: new Date(),
        updatedAt: new Date(),
      })
      .where(eq(aiCallSchedules.id, schedule.id));

    return NextResponse.json({
      ok: true,
      callId: callRecord.id,
      schedule,
      agent: { name: agentName, greeting: agentGreeting },
    });
  }

  // Action: Complete the call
  if (action === "complete") {
    await db
      .update(aiCallSchedules)
      .set({
        status: "completed",
        completedAt: new Date(),
        executionLock: null,
        updatedAt: new Date(),
      })
      .where(eq(aiCallSchedules.id, schedule.id));

    if (schedule.resultCallId) {
      await db
        .update(aiCalls)
        .set({
          status: "completed",
          durationSeconds: durationSeconds ?? 30,
          endedAt: new Date(),
        })
        .where(and(eq(aiCalls.id, schedule.resultCallId), eq(aiCalls.workspaceId, workspaceId)));
    }

    return NextResponse.json({ ok: true, status: "completed" });
  }

  // Action: Redial (Duplicate schedule with current timestamp as scheduled)
  if (action === "redial") {
    const [newSchedule] = await db
      .insert(aiCallSchedules)
      .values({
        workspaceId,
        agentId: schedule.agentId,
        phoneNumber: schedule.phoneNumber,
        customerName: schedule.customerName,
        callingMode: schedule.callingMode,
        assignedDeviceId: schedule.assignedDeviceId,
        fallbackPolicy: schedule.fallbackPolicy,
        scheduledAt: new Date(),
        repeatInterval: "none",
        customInstructions: schedule.customInstructions,
        callSettings: schedule.callSettings,
        status: "scheduled",
      })
      .returning();

    return NextResponse.json({
      ok: true,
      schedule: newSchedule,
      message: "কল পুনরায় শিডিউলে যোগ করা হয়েছে",
    });
  }

  // Action: Update schedule details (edit phone, customer name, calling mode, time, notes, status)
  if (action === "update") {
    const {
      phoneNumber,
      customerName,
      callingMode,
      scheduledAt,
      customInstructions,
      status,
      assignedDeviceId,
    } = body;

    const updateData: Record<string, unknown> = {
      updatedAt: new Date(),
    };

    if (typeof phoneNumber === "string" && phoneNumber.trim().length > 0) {
      updateData.phoneNumber = phoneNumber.trim();
    }
    if (customerName !== undefined) {
      updateData.customerName = customerName ? String(customerName).trim() : null;
    }
    if (callingMode && ["computer", "android", "both"].includes(callingMode)) {
      updateData.callingMode = callingMode;
    }
    if (assignedDeviceId !== undefined) {
      updateData.assignedDeviceId = assignedDeviceId || null;
    }
    if (customInstructions !== undefined) {
      updateData.customInstructions = customInstructions ? String(customInstructions).trim() : null;
    }
    if (scheduledAt) {
      const parsedDate = new Date(scheduledAt);
      if (!isNaN(parsedDate.getTime())) {
        updateData.scheduledAt = parsedDate;
      }
    }
    if (status && ["scheduled", "queued", "completed", "failed", "cancelled"].includes(status)) {
      updateData.status = status;
      if (status === "scheduled") {
        updateData.executionLock = null;
        updateData.errorMessage = null;
        updateData.lockedAt = null;
      }
    }

    const [updated] = await db
      .update(aiCallSchedules)
      .set(updateData)
      .where(and(eq(aiCallSchedules.id, schedule.id), eq(aiCallSchedules.workspaceId, workspaceId)))
      .returning();

    return NextResponse.json({ ok: true, schedule: updated });
  }

  return NextResponse.json({ error: "Invalid action" }, { status: 400 });
}

/**
 * Cancels or deletes a scheduled call job.
 */
export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const { searchParams } = new URL(request.url);
  const scheduleId = searchParams.get("id");
  const permanent = searchParams.get("permanent") === "true";
  if (!scheduleId) return NextResponse.json({ error: "Missing schedule id" }, { status: 400 });

  if (permanent) {
    await db
      .delete(aiCallSchedules)
      .where(and(eq(aiCallSchedules.id, scheduleId), eq(aiCallSchedules.workspaceId, workspaceId)));
  } else {
    await db
      .update(aiCallSchedules)
      .set({ status: "cancelled", updatedAt: new Date() })
      .where(and(eq(aiCallSchedules.id, scheduleId), eq(aiCallSchedules.workspaceId, workspaceId)));
  }

  return NextResponse.json({ ok: true, permanent });
}
