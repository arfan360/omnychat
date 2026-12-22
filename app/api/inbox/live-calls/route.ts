import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { eq, and, desc, asc, notInArray, isNull, like, or } from "drizzle-orm";
import { z } from "zod";
import { deriveCallPhase, isTerminalStatus, reclaimStaleTransfer } from "@/lib/voice/call-state";

const ENDED_STATUSES = ["completed", "failed", "missed"] as const;

const ActionSchema = z.object({
  callId: z.string().uuid(),
  action: z.enum(["accept", "decline", "speak", "speak_audio", "end"]),
  text: z.string().optional(),
  audioBase64: z.string().optional(),
});

/**
 * Dashboard Live Incoming Call Queue, Ringing & Intercom Voice API.
 * Enforces strict multi-tenant workspace isolation.
 * Allows human agents to accept calls, speak directly to the customer, and monitor live transcripts.
 */
export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  const url = new URL(req.url);
  const callId = url.searchParams.get("callId");

  // If a specific call ID is requested, return its live messages for the agent intercom
  if (callId) {
    const messages = await db
      .select({
        id: aiCallMessages.id,
        speaker: aiCallMessages.speaker,
        transcriptText: aiCallMessages.transcriptText,
        createdAt: aiCallMessages.createdAt,
      })
      .from(aiCallMessages)
      .where(and(eq(aiCallMessages.callId, callId), eq(aiCallMessages.workspaceId, workspaceId)))
      .orderBy(asc(aiCallMessages.createdAt));

    const [call] = await db
      .select({
        status: aiCalls.status,
        transferredTo: aiCalls.transferredTo,
        startedAt: aiCalls.startedAt,
      })
      .from(aiCalls)
      .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
      .limit(1);

    return NextResponse.json({
      status: call?.status,
      transferredTo: call?.transferredTo,
      messages,
      workspaceId,
    });
  }

  // Fetch calls currently waiting for human answer (ringing)
  const candidates = await db
    .select({
      id: aiCalls.id,
      startedAt: aiCalls.startedAt,
      status: aiCalls.status,
      source: aiCalls.source,
      transferredTo: aiCalls.transferredTo,
      durationSeconds: aiCalls.durationSeconds,
    })
    .from(aiCalls)
    .where(
      and(
        eq(aiCalls.workspaceId, workspaceId),
        eq(aiCalls.status, "transferring")
      )
    )
    .orderBy(desc(aiCalls.startedAt))
    .limit(20);

  // A transfer nobody picked up must not keep ringing forever.
  const ringingCalls: typeof candidates = [];
  for (const call of candidates) {
    if (call.transferredTo) {
      ringingCalls.push(call);
      continue;
    }
    const reverted = await reclaimStaleTransfer(call.id, workspaceId);
    if (!reverted) {
      ringingCalls.push(call);
    }
    if (ringingCalls.length >= 5) break;
  }

  return NextResponse.json({
    calls: ringingCalls.slice(0, 5).map((call) => ({
      ...call,
      phase: deriveCallPhase(call.status, call.transferredTo),
    })),
    workspaceId,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  const body = await req.json().catch(() => ({}));
  const parsed = ActionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid action parameters" }, { status: 400 });
  }

  const { callId, action, text } = parsed.data;
  const agentDisplayName = session.email ? session.email.split("@")[0] : "সাপোর্ট এজেন্ট";

  if (action === "accept") {
    // ATOMIC CLAIM: Only one dashboard agent can successfully claim the call
    const [claimed] = await db
      .update(aiCalls)
      .set({
        status: "active",
        transferredTo: agentDisplayName,
      })
      .where(
        and(
          eq(aiCalls.id, callId),
          eq(aiCalls.workspaceId, workspaceId),
          eq(aiCalls.status, "transferring")
        )
      )
      .returning({ id: aiCalls.id, transferredTo: aiCalls.transferredTo });

    if (!claimed) {
      return NextResponse.json({
        accepted: false,
        message: "অন্য একজন প্রতিনিধি ইতিমধ্যে কলটি রিসিভ করেছেন।",
      });
    }

    await db.insert(aiCallMessages).values({
      callId,
      workspaceId,
      speaker: "system",
      transcriptText: `${agentDisplayName} কলটি রিসিভ করে যুক্ত হয়েছেন।`,
    });

    return NextResponse.json({
      accepted: true,
      callId,
      agentName: agentDisplayName,
      workspaceId,
    });
  }

  if (action === "speak" || action === "speak_audio") {
    const { audioBase64 } = parsed.data;
    const content = audioBase64
      ? `AUDIO_BASE64:${audioBase64}`
      : text?.trim();

    if (!content) {
      return NextResponse.json({ error: "Text or audio required to speak" }, { status: 400 });
    }

    // Never append audio/text to a call that has already ended.
    const [liveCall] = await db
      .select({ status: aiCalls.status })
      .from(aiCalls)
      .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
      .limit(1);

    if (!liveCall) {
      return NextResponse.json({ error: "Call not found" }, { status: 404 });
    }
    if (isTerminalStatus(liveCall.status)) {
      return NextResponse.json({ error: "Call has already ended" }, { status: 410 });
    }

    const [msg] = await db
      .insert(aiCallMessages)
      .values({
        callId,
        workspaceId,
        speaker: "human",
        transcriptText: content,
      })
      .returning();

    return NextResponse.json({ success: true, message: msg });
  }

  if (action === "end") {
    const [ended] = await db
      .update(aiCalls)
      .set({
        status: "completed",
        endedAt: new Date(),
      })
      .where(
        and(
          eq(aiCalls.id, callId),
          eq(aiCalls.workspaceId, workspaceId),
          notInArray(aiCalls.status, [...ENDED_STATUSES])
        )
      )
      .returning({ id: aiCalls.id });

    if (!ended) {
      return NextResponse.json({ success: true, ended: true, alreadyEnded: true });
    }

    await db.insert(aiCallMessages).values({
      callId,
      workspaceId,
      speaker: "system",
      transcriptText: "প্রতিনিধি কলটি শেষ করেছেন।",
    });

    // Clean up temporary raw base64 audio relay chunks to prevent DB bloat
    await db
      .delete(aiCallMessages)
      .where(
        and(
          eq(aiCallMessages.callId, callId),
          eq(aiCallMessages.workspaceId, workspaceId),
          or(
            like(aiCallMessages.transcriptText, "AUDIO_BASE64:%"),
            like(aiCallMessages.transcriptText, "CUSTOMER_AUDIO_BASE64:%")
          )
        )
      )
      .catch(() => {});

    return NextResponse.json({ success: true, ended: true });
  }

  if (action === "decline") {
    // Decline reverts to AI voice assistant only if the call is still unclaimed & transferring
    const [reverted] = await db
      .update(aiCalls)
      .set({
        status: "active",
      })
      .where(
        and(
          eq(aiCalls.id, callId),
          eq(aiCalls.workspaceId, workspaceId),
          eq(aiCalls.status, "transferring"),
          isNull(aiCalls.transferredTo)
        )
      )
      .returning({ id: aiCalls.id });

    if (!reverted) {
      return NextResponse.json({ declined: false, message: "কলটি ইতিমধ্যে রিসিভ বা শেষ হয়ে গেছে।" });
    }

    await db.insert(aiCallMessages).values({
      callId,
      workspaceId,
      speaker: "system",
      transcriptText: "প্রতিনিধি ব্যস্ত থাকায় এআই সহকারী পুনরায় কথোপকথন চালাচ্ছে।",
    });

    return NextResponse.json({ declined: true });
  }

  return NextResponse.json({ error: "Unsupported action" }, { status: 400 });
}
