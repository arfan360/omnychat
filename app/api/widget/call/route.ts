import { NextRequest, NextResponse } from "next/server";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { aiAgents } from "@/db/schema.ai";
import { aiCalls, aiCallMessages } from "@/db/schema.voice";
import { eq, and } from "drizzle-orm";
import { z } from "zod";
import { throttle } from "@/lib/rate-limit";

const StartCallSchema = z.object({
  workspaceId: z.string().uuid(),
  customerName: z.string().optional(),
});

/**
 * Public Web-to-Web Voice Call Start API for Website Visitors.
 * Starts a live voice session directly in the visitor's browser without requiring an APK.
 */
export async function POST(req: NextRequest) {
  const body = await req.json().catch(() => ({}));
  const parsed = StartCallSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid workspace ID" }, { status: 400 });
  }

  const { workspaceId } = parsed.data;

  // Call creation writes an ai_calls row — throttle it per caller so a script
  // cannot mint unlimited call rows against a workspace it discovered.
  const throttled = throttle(req, "widget:call", 10, 60_000, workspaceId);
  if (throttled) return throttled;

  // 1. Verify workspace exists
  const [workspace] = await db
    .select({ id: workspaces.id, name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, workspaceId))
    .limit(1);

  if (!workspace) {
    return NextResponse.json({ error: "Workspace not found" }, { status: 404 });
  }

  // 2. Find or auto-create active AI agent so fresh workspaces work out-of-the-box
  let [agent] = await db
    .select()
    .from(aiAgents)
    .where(and(eq(aiAgents.workspaceId, workspaceId), eq(aiAgents.isActive, true)))
    .limit(1);

  if (!agent) {
    [agent] = await db
      .insert(aiAgents)
      .values({ workspaceId, name: `${workspace.name} AI Assistant`, isActive: true })
      .returning();
  }

  // 3. Create active inbound browser call
  const [call] = await db
    .insert(aiCalls)
    .values({
      workspaceId,
      agentId: agent.id,
      source: "browser",
      direction: "inbound",
      status: "active",
      callingMode: "computer",
      startedAt: new Date(),
    })
    .returning({ id: aiCalls.id });

  if (!call) {
    return NextResponse.json({ error: "Failed to initialize call" }, { status: 500 });
  }

  const businessName = workspace.name || "আমাদের শপ";
  const agentName = agent.name || "AI Assistant";
  const greeting =
    agent.greeting ||
    `আসসালামু আলাইকুম! ${businessName}-এ আপনাকে স্বাগতম। আমি কীভাবে আপনাকে সাহায্য করতে পারি?`;

  // 4. Save initial greeting message to transcript
  await db.insert(aiCallMessages).values({
    callId: call.id,
    workspaceId,
    speaker: "ai",
    transcriptText: greeting,
  });

  return NextResponse.json({
    callId: call.id,
    agentId: agent.id,
    agentName,
    businessName,
    greeting,
    status: "active",
  });
}
