import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { scheduledPosts, socialAccounts } from "@/db/schema.v5";
import { listSocialPlatformStatuses } from "@/lib/social/adapter";

const PostSchema = z.object({
  title: z.string().trim().max(160).optional(),
  caption: z.string().trim().min(2).max(3000),
  mediaUrls: z.array(z.string().url().max(1000)).max(10).optional().default([]),
  platforms: z.array(z.string().min(1)).min(1),
  scheduledAt: z.string().min(8).max(64),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const [accounts, posts] = await Promise.all([
    db.select({
      id: socialAccounts.id,
      platform: socialAccounts.platform,
      accountName: socialAccounts.accountName,
      status: socialAccounts.status,
      scopes: socialAccounts.scopes,
      lastSyncedAt: socialAccounts.lastSyncedAt,
    }).from(socialAccounts).where(eq(socialAccounts.workspaceId, wsId)),
    db.select().from(scheduledPosts).where(eq(scheduledPosts.workspaceId, wsId)).orderBy(desc(scheduledPosts.scheduledAt)).limit(60),
  ]);

  return NextResponse.json({
    ok: true,
    platforms: listSocialPlatformStatuses(),
    accounts,
    posts,
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = PostSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক পোস্ট ও সময় দিন।" }, { status: 400 });

  const dt = new Date(parsed.data.scheduledAt);
  if (Number.isNaN(dt.getTime())) return NextResponse.json({ error: "অবৈধ তারিখ ও সময়।" }, { status: 400 });

  const [post] = await db
    .insert(scheduledPosts)
    .values({
      workspaceId: wsId,
      title: parsed.data.title || null,
      caption: parsed.data.caption,
      mediaUrls: parsed.data.mediaUrls,
      platforms: parsed.data.platforms,
      scheduledAt: dt,
      publishStatus: "scheduled",
      createdBy: session.userId,
    })
    .returning();

  return NextResponse.json({ ok: true, post }, { status: 201 });
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const id = new URL(req.url).searchParams.get("id") || "";
  if (!z.string().uuid().safeParse(id).success) return NextResponse.json({ error: "Invalid ID" }, { status: 400 });

  const deleted = await db
    .delete(scheduledPosts)
    .where(and(eq(scheduledPosts.id, id), eq(scheduledPosts.workspaceId, wsId)))
    .returning({ id: scheduledPosts.id });
  if (deleted.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
