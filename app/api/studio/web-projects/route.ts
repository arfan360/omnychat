import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { webProjects } from "@/db/schema.v5";
import { generateCatalogLandingPage } from "@/lib/ai/super-app-brain";

const CreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  prompt: z.string().trim().min(5).max(1500),
  slug: z.string().trim().min(2).max(80).regex(/^[a-z0-9-]+$/i).optional(),
});

const PatchSchema = z.object({
  id: z.string().uuid(),
  htmlCode: z.string().min(10).max(200_000).optional(),
  status: z.enum(["draft", "published"]).optional(),
  customDomain: z.string().trim().max(160).optional().nullable(),
});

function slugify(name: string): string {
  const base = name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);
  return `${base || "site"}-${Date.now().toString(36).slice(-4)}`;
}

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const projects = await db
    .select()
    .from(webProjects)
    .where(eq(webProjects.workspaceId, wsId))
    .orderBy(desc(webProjects.updatedAt))
    .limit(40);

  return NextResponse.json({ ok: true, projects });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = CreateSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক নাম ও প্রম্পট দিন।" }, { status: 400 });

  const d = parsed.data;
  const slug = d.slug ? d.slug.toLowerCase() : slugify(d.name);

  let htmlCode = "";
  let productsSynced = 0;
  try {
    const gen = await generateCatalogLandingPage({
      workspaceId: wsId,
      prompt: d.prompt,
      storeName: context.activeWorkspace.name,
    });
    htmlCode = gen.html;
    productsSynced = gen.productsSynced;
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "AI website generation failed" },
      { status: 500 }
    );
  }

  const [project] = await db
    .insert(webProjects)
    .values({
      workspaceId: wsId,
      name: d.name,
      slug,
      prompt: d.prompt,
      htmlCode,
      catalogSynced: productsSynced > 0,
      status: "draft",
      deployedUrl: `/sites/${slug}`,
      createdBy: session.userId,
    })
    .returning();

  return NextResponse.json({ ok: true, project, productsSynced }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = PatchSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });

  const d = parsed.data;
  const updateSet: Record<string, unknown> = { updatedAt: new Date() };
  if (d.htmlCode !== undefined) updateSet.htmlCode = d.htmlCode;
  if (d.status !== undefined) updateSet.status = d.status;
  if (d.customDomain !== undefined) updateSet.customDomain = d.customDomain || null;

  const [updated] = await db
    .update(webProjects)
    .set(updateSet)
    .where(and(eq(webProjects.id, d.id), eq(webProjects.workspaceId, wsId)))
    .returning();
  if (!updated) return NextResponse.json({ error: "Project not found" }, { status: 404 });
  return NextResponse.json({ ok: true, project: updated });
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
    .delete(webProjects)
    .where(and(eq(webProjects.id, id), eq(webProjects.workspaceId, wsId)))
    .returning({ id: webProjects.id });
  if (deleted.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
