import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { featureRequests } from "@/db/schema.v4";
import { fireAndForget, notifySuperAdmins } from "@/lib/notifications/notify";

const CreateSchema = z.object({
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(5).max(2000),
  category: z.enum(["feature", "bug", "integration", "ui"]).default("feature"),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const rows = await db
    .select()
    .from(featureRequests)
    .where(eq(featureRequests.workspaceId, wsId))
    .orderBy(desc(featureRequests.createdAt));

  return NextResponse.json({ ok: true, requests: rows });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = CreateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক শিরোনাম ও বিবরণ দিন।" }, { status: 400 });

  const [created] = await db
    .insert(featureRequests)
    .values({
      workspaceId: wsId,
      userId: session.userId,
      title: parsed.data.title,
      description: parsed.data.description,
      category: parsed.data.category,
    })
    .returning();

  fireAndForget(
    notifySuperAdmins({
      type: "feature_request",
      title: `💡 নতুন ফিচার রিকোয়েস্ট: ${parsed.data.title}`,
      body: `${context.activeWorkspace.name}: ${parsed.data.description.slice(0, 180)}`,
      linkUrl: `/admin?tab=notices&replyWorkspace=${wsId}`,
    })
  );

  return NextResponse.json({ ok: true, request: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const body = (await req.json().catch(() => ({}))) as { id?: string; upvote?: boolean };
  if (!body.id || !z.string().uuid().safeParse(body.id).success) {
    return NextResponse.json({ error: "Invalid ID" }, { status: 400 });
  }

  const [updated] = await db
    .update(featureRequests)
    .set({ votesCount: sql`${featureRequests.votesCount} + 1` })
    .where(and(eq(featureRequests.id, body.id), eq(featureRequests.workspaceId, wsId)))
    .returning();

  if (!updated) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true, request: updated });
}
