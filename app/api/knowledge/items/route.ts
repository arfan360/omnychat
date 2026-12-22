import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { knowledgeItems, knowledgeChunks } from "@/db/schema.ai";
import { eq, and, desc } from "drizzle-orm";
import { indexKnowledgeItem } from "@/lib/knowledge/rag";
import { z } from "zod";

const CreateItemSchema = z.object({
  title: z.string().min(1, "টাইটেল আবশ্যক"),
  content: z.string().min(1, "কনটেন্ট আবশ্যক"),
  sourceType: z.enum(["text", "faq", "pdf", "document", "url"]).default("text"),
  sourceUrl: z.string().optional(),
});

const UpdateItemSchema = z.object({
  id: z.string().uuid(),
  title: z.string().min(1, "টাইটেল আবশ্যক"),
  content: z.string().min(1, "কনটেন্ট আবশ্যক"),
});

/**
 * GET: Fetch all active knowledge items with full content for the workspace
 */
export async function GET() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace" }, { status: 404 });
  }
  await requireWorkspaceRole(session.userId, context.activeWorkspace.id);

  const items = await db
    .select({
      id: knowledgeItems.id,
      title: knowledgeItems.title,
      content: knowledgeItems.content,
      sourceType: knowledgeItems.sourceType,
      processedStatus: knowledgeItems.processedStatus,
      version: knowledgeItems.version,
      createdAt: knowledgeItems.createdAt,
      updatedAt: knowledgeItems.updatedAt,
    })
    .from(knowledgeItems)
    .where(and(eq(knowledgeItems.workspaceId, context.activeWorkspace.id), eq(knowledgeItems.isActive, true)))
    .orderBy(desc(knowledgeItems.createdAt));

  return NextResponse.json({ items });
}

/**
 * POST: Create a new knowledge item and index into RAG
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace" }, { status: 404 });
  }
  await requireWorkspaceRole(session.userId, context.activeWorkspace.id, ["owner", "admin"]);

  const body = await request.json().catch(() => ({}));
  const parsed = CreateItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }

  const { title, content, sourceType, sourceUrl } = parsed.data;
  const workspaceId = context.activeWorkspace.id;

  const fullContent = sourceUrl && sourceType === "url" && !content.includes(sourceUrl)
    ? `[উৎস লিংক: ${sourceUrl}]\n\n${content}`
    : content;

  const [inserted] = await db
    .insert(knowledgeItems)
    .values({
      workspaceId,
      title,
      content: fullContent,
      sourceType,
      createdBy: session.userId,
      processedStatus: "pending",
    })
    .returning();

  let chunksIndexed = 0;
  if (inserted) {
    chunksIndexed = await indexKnowledgeItem(workspaceId, inserted.id, fullContent, title);
  }

  return NextResponse.json({
    ok: true,
    item: inserted,
    chunksIndexed,
    message: "নলেজ আইটেমটি সফলভাবে সেভ ও আরএজি ইনডেক্স করা হয়েছে।",
  });
}

/**
 * PUT: Update an existing knowledge item and re-index into RAG
 */
export async function PUT(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace" }, { status: 404 });
  }
  await requireWorkspaceRole(session.userId, context.activeWorkspace.id, ["owner", "admin"]);

  const body = await request.json().catch(() => ({}));
  const parsed = UpdateItemSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }

  const { id, title, content } = parsed.data;
  const workspaceId = context.activeWorkspace.id;

  // Verify ownership
  const [existing] = await db
    .select()
    .from(knowledgeItems)
    .where(and(eq(knowledgeItems.id, id), eq(knowledgeItems.workspaceId, workspaceId)))
    .limit(1);

  if (!existing) {
    return NextResponse.json({ error: "Knowledge item not found" }, { status: 404 });
  }

  const [updated] = await db
    .update(knowledgeItems)
    .set({
      title,
      content,
      version: (existing.version || 1) + 1,
      processedStatus: "pending",
      updatedAt: new Date(),
    })
    .where(eq(knowledgeItems.id, id))
    .returning();

  const chunksIndexed = await indexKnowledgeItem(workspaceId, id, content, title);

  return NextResponse.json({
    ok: true,
    item: updated,
    chunksIndexed,
    message: "নলেজ আইটেমটি সফলভাবে আপডেট ও রি-ইনডেক্স করা হয়েছে।",
  });
}

/**
 * PATCH alias for UI compatibility (KnowledgeClient calls PATCH).
 */
export async function PATCH(request: NextRequest) {
  return PUT(request);
}

/**
 * DELETE: Delete a knowledge item and clean up chunks
 */
export async function DELETE(request: NextRequest) {
  const session = await getSession();
  if (!session) {
    return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  }

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) {
    return NextResponse.json({ error: "No workspace" }, { status: 404 });
  }
  await requireWorkspaceRole(session.userId, context.activeWorkspace.id, ["owner", "admin"]);

  const { searchParams } = new URL(request.url);
  const id = searchParams.get("id");
  if (!id) {
    return NextResponse.json({ error: "Missing id" }, { status: 400 });
  }

  const workspaceId = context.activeWorkspace.id;

  // Remove chunks first
  await db
    .delete(knowledgeChunks)
    .where(and(eq(knowledgeChunks.workspaceId, workspaceId), eq(knowledgeChunks.knowledgeItemId, id)));

  // Soft delete item
  await db
    .update(knowledgeItems)
    .set({ isActive: false, updatedAt: new Date() })
    .where(and(eq(knowledgeItems.id, id), eq(knowledgeItems.workspaceId, workspaceId)));

  return NextResponse.json({ ok: true, message: "নলেজ আইটেম মুছে ফেলা হয়েছে।" });
}
