import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { videoJobs } from "@/db/schema.v5";
import { generateCreatorVideoPackage } from "@/lib/ai/super-app-brain";

const CreateJobSchema = z.object({
  title: z.string().trim().min(2).max(200),
  topic: z.string().trim().min(3).max(500).optional(),
  jobType: z.enum(["auto_clip", "subtitle", "seo_package", "trim_merge"]).default("auto_clip"),
  platform: z.enum(["youtube", "tiktok", "facebook", "instagram"]).default("youtube"),
  aspectRatio: z.enum(["9:16", "16:9", "1:1"]).default("9:16"),
  subtitleLang: z.enum(["bn", "en", "both", "none"]).default("bn"),
  sourceUrl: z.string().url().max(1000).optional().or(z.literal("")),
  durationSec: z.coerce.number().int().min(0).max(14400).optional().default(0),
  generateAiSeo: z.boolean().optional().default(true),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const jobs = await db
    .select()
    .from(videoJobs)
    .where(eq(videoJobs.workspaceId, wsId))
    .orderBy(desc(videoJobs.createdAt))
    .limit(50);

  return NextResponse.json({ ok: true, jobs });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const parsed = CreateJobSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক ভিডিও জব তথ্য দিন।" }, { status: 400 });

  const d = parsed.data;
  let scriptAndSeo: Record<string, unknown> = {};
  if (d.generateAiSeo) {
    try {
      const seoPlatform = d.platform === "tiktok" ? "tiktok" : d.platform === "facebook" ? "facebook" : "youtube";
      const aiRes = await generateCreatorVideoPackage({
        workspaceId: wsId,
        topic: d.topic || d.title,
        platform: seoPlatform,
        language: d.subtitleLang === "en" ? "en" : "bn",
      });
      scriptAndSeo = (aiRes.data || {}) as Record<string, unknown>;
    } catch {
      scriptAndSeo = { note: "AI কী সেট না থাকায় SEO স্ক্রিপ্ট স্কিপ করা হয়েছে।" };
    }
  }

  const [job] = await db
    .insert(videoJobs)
    .values({
      workspaceId: wsId,
      title: d.title,
      jobType: d.jobType,
      platform: d.platform,
      aspectRatio: d.aspectRatio,
      subtitleLang: d.subtitleLang,
      sourceUrl: d.sourceUrl || null,
      durationSec: d.durationSec,
      scriptAndSeo,
      status: d.sourceUrl ? "queued" : "ready_draft",
      createdBy: session.userId,
    })
    .returning();

  return NextResponse.json({ ok: true, job }, { status: 201 });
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
    .delete(videoJobs)
    .where(and(eq(videoJobs.id, id), eq(videoJobs.workspaceId, wsId)))
    .returning({ id: videoJobs.id });
  if (deleted.length === 0) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true });
}
