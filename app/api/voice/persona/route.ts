import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { db } from "@/db";
import { aiAgents } from "@/db/schema.ai";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { eq, and } from "drizzle-orm";
import { z } from "zod";

const UpdatePersonaSchema = z.object({
  voiceId: z.string().nullable().optional(),
  greeting: z.string().min(1).max(300),
  personality: z.string().default("friendly"),
  languageMode: z.string().default("auto"),
});

export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace found" }, { status: 400 });
  }

  const [agent] = await db
    .select({
      id: aiAgents.id,
      name: aiAgents.name,
      voiceId: aiAgents.voiceId,
      greeting: aiAgents.greeting,
      personality: aiAgents.personality,
      languageMode: aiAgents.languageMode,
    })
    .from(aiAgents)
    .where(and(eq(aiAgents.workspaceId, context.activeWorkspace.id), eq(aiAgents.isActive, true)))
    .limit(1);

  return NextResponse.json({
    ok: true,
    agent: agent || null,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace found" }, { status: 400 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = UpdatePersonaSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.flatten() }, { status: 400 });
  }

  const { voiceId, greeting, personality, languageMode } = parsed.data;

  // Find agent
  const [existing] = await db
    .select({ id: aiAgents.id })
    .from(aiAgents)
    .where(and(eq(aiAgents.workspaceId, context.activeWorkspace.id), eq(aiAgents.isActive, true)))
    .limit(1);

  if (existing) {
    await db
      .update(aiAgents)
      .set({
        voiceId: voiceId ?? null,
        greeting,
        personality,
        languageMode,
        updatedAt: new Date(),
      })
      .where(eq(aiAgents.id, existing.id));
  } else {
    await db.insert(aiAgents).values({
      workspaceId: context.activeWorkspace.id,
      name: `${context.activeWorkspace.name} AI`,
      voiceId: voiceId ?? null,
      greeting,
      personality,
      languageMode,
    });
  }

  return NextResponse.json({ ok: true });
}
