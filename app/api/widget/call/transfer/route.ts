import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { eq, and } from "drizzle-orm";
import { z } from "zod";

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
    .select({ id: aiCalls.id, status: aiCalls.status })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, workspaceId)))
    .limit(1);

  if (!call) {
    return NextResponse.json({ error: "Call not found" }, { status: 404 });
  }

  // Update status to transferring so all agent dashboards start ringing
  await db
    .update(aiCalls)
    .set({
      status: "transferring",
    })
    .where(eq(aiCalls.id, callId));

  await db.insert(aiCallMessages).values({
    callId,
    workspaceId,
    speaker: "system",
    transcriptText: "গ্রাহক প্রতিনিধির সাথে কথা বলতে চেয়েছেন (ড্যাশবোর্ডে কল ট্রান্সফার রিং হচ্ছে...)",
  });

  return NextResponse.json({
    success: true,
    status: "transferring",
    message: "দয়া করে লাইনে থাকুন, আমাদের সাপোর্ট টিমকে কলটি ট্রান্সফার করা হচ্ছে...",
  });
}
