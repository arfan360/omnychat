import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { cannedReplies } from "@/db/schema.growth";
import { invalidateWorkspaceCatalogCache } from "@/lib/ai/memory-cache";

const CreateSchema = z.object({
  shortcut: z.string().trim().min(1).max(32).regex(/^[a-z0-9_-]+$/i, "শুধু ইংরেজি অক্ষর, সংখ্যা, - বা _ দিন"),
  title: z.string().trim().min(1).max(100),
  body: z.string().trim().min(1).max(2000),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const items = await db
    .select()
    .from(cannedReplies)
    .where(eq(cannedReplies.workspaceId, context.activeWorkspace.id))
    .orderBy(desc(cannedReplies.createdAt));

  return NextResponse.json({ items });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const body = await req.json().catch(() => ({}));
  const parsed = CreateSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: parsed.error.issues[0]?.message || "Invalid input" }, { status: 400 });
  }

  const shortcut = parsed.data.shortcut.toLowerCase();
  const [item] = await db
    .insert(cannedReplies)
    .values({
      workspaceId: context.activeWorkspace.id,
      shortcut,
      title: parsed.data.title,
      body: parsed.data.body,
    })
    .onConflictDoUpdate({
      target: [cannedReplies.workspaceId, cannedReplies.shortcut],
      set: { title: parsed.data.title, body: parsed.data.body },
    })
    .returning();

  invalidateWorkspaceCatalogCache(context.activeWorkspace.id);
  return NextResponse.json({ success: true, item }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const id = new URL(req.url).searchParams.get("id");
  if (!id || !z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid id" }, { status: 400 });
  }

  const deleted = await db
    .delete(cannedReplies)
    .where(and(eq(cannedReplies.id, id), eq(cannedReplies.workspaceId, workspaceId)))
    .returning({ id: cannedReplies.id });

  if (deleted.length === 0) {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }
  invalidateWorkspaceCatalogCache(workspaceId);
  return NextResponse.json({ success: true });
}
