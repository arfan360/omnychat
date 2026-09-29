import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { eq, and, isNull } from "drizzle-orm";
import { z } from "zod";
import { deriveCallPhase, isTerminalStatus } from "@/lib/voice/call-state";

const TransferSchema = z.object({
  callId: z.string().uuid(),
  workspaceId: z.string().uuid(),
});

/**
 * Public Web Voice Transfer to Human Agent API.
 * Sets the call status to 'transferring' so all open dashboards for this store will ring.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = TransferSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid transfer parameters" }, { status: 400 });
  }

  const { callId, workspaceId } = parsed.data;

  const [call] = await db
    .select({ id: aiCalls.id, status: aiCalls.status, transferredTo: aiCalls.transferredTo })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call) {
    return NextResponse.json({ error: "Call not found" }, { status: 404 });
  }

  // GUARDED TRANSITION: only an AI-phase call may request a transfer.
  // Blocks ended calls being resurrected, double-firing while already
  // transferring, and re-ringing a call a human already accepted.
  const [updated] = await db
    .update(aiCalls)
    .set({ status: "transferring" })
    .where(
      and(
        eq(aiCalls.id, callId),
        eq(aiCalls.workspaceId, workspaceId),
        eq(aiCalls.status, "active"),
        isNull(aiCalls.transferredTo)
      )
    )
    .returning({ id: aiCalls.id });

  if (!updated) {
    const phase = deriveCallPhase(call.status, call.transferredTo);
    return NextResponse.json(
      {
        success: false,
        error: isTerminalStatus(call.status)
          ? "Call has already ended"
          : "Call is not in a transferable state",
        status: call.status,
        phase,
      },
      { status: 409 }
    );
  }

  await db.insert(aiCallMessages).values({
    callId,
    workspaceId,
    speaker: "system",
    transcriptText: "গ্রাহক প্রতিনিধির সাথে কথা বলতে চেয়েছেন (ড্যাশবোর্ডে কল ট্রান্সফার রিং হচ্ছে...)",
  });

  return NextResponse.json({
    success: true,
    status: "transferring",
    message: "দয়া করে লাইনে থাকুন, আমাদের সাপোর্ট টিমকে কলটি ট্রান্সফার করা হচ্ছে...",
  });
}
