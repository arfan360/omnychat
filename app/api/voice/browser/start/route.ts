import { NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { aiAgents } from "@/db/schema.ai";
import { aiCalls } from "@/db/schema.voice";
import { and, eq } from "drizzle-orm";

/**
 * Browser Voice MVP — call start. Deliberately reuses the same
 * workspace/agent resolution as the messaging channels (no separate
 * "voice tenant" concept) and the same AI agent row (extended with
 * voice fields in schema.ai.ts) rather than a duplicate voice-agent
 * entity.
 */
export async function POST() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);
  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const [agent] = await db
    .select({ id: aiAgents.id, greeting: aiAgents.greeting, name: aiAgents.name })
    .from(aiAgents)
    .where(and(eq(aiAgents.workspaceId, membership.workspaceId), eq(aiAgents.isActive, true)))
    .limit(1);
  if (!agent) return NextResponse.json({ error: "No active AI agent configured for this workspace" }, { status: 400 });

  const [call] = await db
    .insert(aiCalls)
    .values({
      workspaceId: membership.workspaceId,
      agentId: agent.id,
      source: "browser",
      direction: "inbound",
      status: "active",
    })
    .returning({ id: aiCalls.id });

  if (!call) return NextResponse.json({ error: "Failed to start call" }, { status: 500 });

  return NextResponse.json({
    callId: call.id,
    agentId: agent.id,
    greeting: agent.greeting || `Hi, thanks for calling. I'm ${agent.name}, how can I help?`,
  });
}
