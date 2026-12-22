import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { featureRequests, notifications } from "@/db/schema.v4";
import { logSuperAdminAudit } from "@/lib/auth/platform-permissions";

const SendNoticeSchema = z.object({
  targetWorkspaceId: z.string().uuid().or(z.literal("all")),
  title: z.string().trim().min(2).max(160),
  body: z.string().trim().min(2).max(1000),
  linkUrl: z.string().trim().max(200).optional(),
});

const UpdateFeatureSchema = z.object({
  requestId: z.string().uuid(),
  status: z.enum(["submitted", "planned", "in_progress", "done"]),
  replyNote: z.string().trim().max(400).optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }

  const [reqs, recentNotices, storeList] = await Promise.all([
    db
      .select({
        id: featureRequests.id,
        workspaceId: featureRequests.workspaceId,
        workspaceName: workspaces.name,
        title: featureRequests.title,
        description: featureRequests.description,
        category: featureRequests.category,
        status: featureRequests.status,
        votesCount: featureRequests.votesCount,
        createdAt: featureRequests.createdAt,
      })
      .from(featureRequests)
      .innerJoin(workspaces, eq(featureRequests.workspaceId, workspaces.id))
      .orderBy(desc(featureRequests.createdAt))
      .limit(100),
    db
      .select({
        id: notifications.id,
        workspaceName: workspaces.name,
        type: notifications.type,
        title: notifications.title,
        body: notifications.body,
        createdAt: notifications.createdAt,
      })
      .from(notifications)
      .innerJoin(workspaces, eq(notifications.workspaceId, workspaces.id))
      .where(eq(notifications.type, "admin_notice"))
      .orderBy(desc(notifications.createdAt))
      .limit(40),
    db
      .select({ id: workspaces.id, name: workspaces.name, status: workspaces.status })
      .from(workspaces)
      .orderBy(desc(workspaces.createdAt)),
  ]);

  return NextResponse.json({ ok: true, featureRequests: reqs, recentNotices, stores: storeList });
}

export async function POST(req: NextRequest) {
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }

  const parsed = SendNoticeSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "সঠিক শিরোনাম ও মেসেজ লিখুন।" }, { status: 400 });
  }

  const d = parsed.data;
  let targets: Array<{ id: string; name: string }> = [];
  if (d.targetWorkspaceId === "all") {
    targets = await db.select({ id: workspaces.id, name: workspaces.name }).from(workspaces);
  } else {
    targets = await db
      .select({ id: workspaces.id, name: workspaces.name })
      .from(workspaces)
      .where(eq(workspaces.id, d.targetWorkspaceId));
  }

  if (targets.length === 0) {
    return NextResponse.json({ error: "কোনো দোকান পাওয়া যায়নি।" }, { status: 404 });
  }

  await db.insert(notifications).values(
    targets.map((t) => ({
      workspaceId: t.id,
      type: "admin_notice",
      title: d.title,
      body: d.body,
      linkUrl: d.linkUrl?.trim() || "/dashboard",
    }))
  );

  await logSuperAdminAudit({
    actorEmail: admin.email,
    action: "notice.sent",
    targetWorkspaceId: d.targetWorkspaceId === "all" ? null : d.targetWorkspaceId,
    targetWorkspaceName: d.targetWorkspaceId === "all" ? "সকল দোকান" : targets[0].name,
    summary: `নোটিস পাঠানো হয়েছে (${targets.length}টি দোকান): ${d.title}`,
  });

  return NextResponse.json({ ok: true, sentCount: targets.length }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }

  const parsed = UpdateFeatureSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid feature update payload" }, { status: 400 });
  }

  const [updated] = await db
    .update(featureRequests)
    .set({ status: parsed.data.status })
    .where(eq(featureRequests.id, parsed.data.requestId))
    .returning();

  if (!updated) return NextResponse.json({ error: "Feature request not found" }, { status: 404 });

  await db.insert(notifications).values({
    workspaceId: updated.workspaceId,
    type: "admin_notice",
    title: `💡 ফিচার রিকোয়েস্ট আপডেট: ${updated.title}`,
    body: `অবস্থা: ${parsed.data.status.toUpperCase()}${parsed.data.replyNote ? ` — ${parsed.data.replyNote}` : ""}`,
    linkUrl: "/feature-requests",
  }).catch(() => {});

  await logSuperAdminAudit({
    actorEmail: admin.email,
    action: "feature_request.updated",
    targetWorkspaceId: updated.workspaceId,
    summary: `ফিচার রিকোয়েস্ট "${updated.title}" → ${parsed.data.status}`,
  });

  return NextResponse.json({ ok: true, featureRequest: updated });
}
