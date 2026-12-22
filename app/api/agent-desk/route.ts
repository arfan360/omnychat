import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiAgents, knowledgeItems } from "@/db/schema.ai";
import { agentInstructionVersions, unansweredQuestions } from "@/db/schema.v4";
import { indexKnowledgeItem } from "@/lib/knowledge/rag";

const ActionSchema = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("save_draft"),
    instructionText: z.string().trim().min(5).max(4000),
  }),
  z.object({
    action: z.literal("approve"),
    versionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("rollback"),
    versionId: z.string().uuid(),
  }),
  z.object({
    action: z.literal("teach_question"),
    questionId: z.string().uuid(),
    answer: z.string().trim().min(2).max(2000),
  }),
]);

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const [versions, unanswered, agentRows] = await Promise.all([
    db
      .select()
      .from(agentInstructionVersions)
      .where(eq(agentInstructionVersions.workspaceId, wsId))
      .orderBy(desc(agentInstructionVersions.versionNumber))
      .limit(30),
    db
      .select()
      .from(unansweredQuestions)
      .where(and(eq(unansweredQuestions.workspaceId, wsId), eq(unansweredQuestions.resolved, false)))
      .orderBy(desc(unansweredQuestions.askCount))
      .limit(50),
    db
      .select({ id: aiAgents.id, name: aiAgents.name, systemPrompt: aiAgents.systemInstructions })
      .from(aiAgents)
      .where(eq(aiAgents.workspaceId, wsId))
      .limit(1),
  ]);

  return NextResponse.json({
    ok: true,
    agent: agentRows[0] || null,
    versions,
    unanswered,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = ActionSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid request" }, { status: 400 });

  const d = parsed.data;
  const [agent] = await db
    .select({ id: aiAgents.id })
    .from(aiAgents)
    .where(eq(aiAgents.workspaceId, wsId))
    .limit(1);

  if (d.action === "save_draft") {
    const existing = await db
      .select({ v: agentInstructionVersions.versionNumber })
      .from(agentInstructionVersions)
      .where(eq(agentInstructionVersions.workspaceId, wsId))
      .orderBy(desc(agentInstructionVersions.versionNumber))
      .limit(1);
    const nextVer = (existing[0]?.v ?? 0) + 1;

    const [created] = await db
      .insert(agentInstructionVersions)
      .values({
        workspaceId: wsId,
        agentId: agent?.id ?? null,
        versionNumber: nextVer,
        instructionText: d.instructionText,
        status: "draft",
        createdBy: session.userId,
      })
      .returning();

    return NextResponse.json({ ok: true, version: created }, { status: 201 });
  }

  if (d.action === "approve" || d.action === "rollback") {
    const [ver] = await db
      .select()
      .from(agentInstructionVersions)
      .where(and(eq(agentInstructionVersions.id, d.versionId), eq(agentInstructionVersions.workspaceId, wsId)))
      .limit(1);
    if (!ver) return NextResponse.json({ error: "Version not found" }, { status: 404 });

    if (agent) {
      await db
        .update(aiAgents)
        .set({ systemInstructions: ver.instructionText, updatedAt: new Date() })
        .where(and(eq(aiAgents.id, agent.id), eq(aiAgents.workspaceId, wsId)));
    }
    await db
      .update(agentInstructionVersions)
      .set({ status: d.action === "approve" ? "approved" : "rolled_back" })
      .where(and(eq(agentInstructionVersions.id, ver.id), eq(agentInstructionVersions.workspaceId, wsId)));

    return NextResponse.json({ ok: true, activeInstruction: ver.instructionText });
  }

  // teach_question: save answer directly to knowledgeItems & mark resolved
  const [q] = await db
    .select()
    .from(unansweredQuestions)
    .where(and(eq(unansweredQuestions.id, d.questionId), eq(unansweredQuestions.workspaceId, wsId)))
    .limit(1);
  if (!q) return NextResponse.json({ error: "Question not found" }, { status: 404 });

  const [item] = await db
    .insert(knowledgeItems)
    .values({
      workspaceId: wsId,
      title: `FAQ: ${q.questionText.slice(0, 80)}`,
      content: `প্রশ্ন: ${q.questionText}\nউত্তর: ${d.answer}`,
      sourceType: "faq",
      createdBy: session.userId,
      processedStatus: "pending",
    })
    .returning();

  if (item) {
    await indexKnowledgeItem(wsId, item.id, item.content, item.title).catch(() => {});
  }

  await db
    .update(unansweredQuestions)
    .set({ resolved: true })
    .where(and(eq(unansweredQuestions.id, q.id), eq(unansweredQuestions.workspaceId, wsId)));

  return NextResponse.json({ ok: true, knowledgeItem: item });
}
