import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { aiCalls } from "@/db/schema.voice";
import { and, eq } from "drizzle-orm";
import { z } from "zod";

const EndSchema = z.object({ callId: z.string().uuid(), status: z.enum(["completed", "failed"]).default("completed") });

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const parsed = EndSchema.safeParse(await request.json());
  if (!parsed.success) return NextResponse.json({ error: "Invalid input" }, { status: 400 });
  const { callId, status } = parsed.data;

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);
  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const [call] = await db
    .select({ id: aiCalls.id, startedAt: aiCalls.startedAt })
    .from(aiCalls)
    .where(and(eq(aiCalls.id, callId), eq(aiCalls.workspaceId, membership.workspaceId)))
    .limit(1);
  if (!call) return NextResponse.json({ error: "Call not found for this workspace" }, { status: 404 });

  const durationSeconds = Math.max(0, Math.round((Date.now() - call.startedAt.getTime()) / 1000));

  await db
    .update(aiCalls)
    .set({ status, endedAt: new Date(), durationSeconds })
    .where(eq(aiCalls.id, callId));

  return NextResponse.json({ ok: true, durationSeconds });
}
