import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { workspaceMembers } from "@/db/schema.core";
import { aiCalls, aiCallMessages, aiCallSchedules } from "@/db/schema.voice";
import { eq } from "drizzle-orm";
import { z } from "zod";

const CleanupSchema = z.object({
  target: z.enum(["calls", "transcripts", "schedules", "all"]),
});

/**
 * Bulk storage cleaner & data purge endpoint.
 * Allows the owner/admin to free up storage and keep the platform ultra-fast.
 */
export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const [membership] = await db
    .select({ workspaceId: workspaceMembers.workspaceId, role: workspaceMembers.role })
    .from(workspaceMembers)
    .where(eq(workspaceMembers.userId, session.userId))
    .limit(1);

  if (!membership) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  await requireWorkspaceRole(session.userId, membership.workspaceId, ["owner", "admin"]);
  const workspaceId = membership.workspaceId;

  const body = await request.json().catch(() => ({}));
  const parsed = CleanupSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid cleanup target" }, { status: 400 });
  }

  const { target } = parsed.data;

  try {
    let deletedCount = 0;

    if (target === "transcripts") {
      const res = await db.delete(aiCallMessages).where(eq(aiCallMessages.workspaceId, workspaceId)).returning({ id: aiCallMessages.id });
      deletedCount = res.length;
      return NextResponse.json({
        success: true,
        target,
        deletedCount,
        message: `✓ ${deletedCount}টি অডিও ট্রানস্ক্রিপ্ট সফলভাবে মুছে স্টোরেজ খালি করা হয়েছে।`,
      });
    }

    if (target === "calls") {
      // Deleting calls automatically cascades and deletes their messages too
      const res = await db.delete(aiCalls).where(eq(aiCalls.workspaceId, workspaceId)).returning({ id: aiCalls.id });
      deletedCount = res.length;
      return NextResponse.json({
        success: true,
        target,
        deletedCount,
        message: `✓ ${deletedCount}টি কল হিস্টোরি ও সমস্ত কথোপকথন সফলভাবে মুছে ফেলা হয়েছে।`,
      });
    }

    if (target === "schedules") {
      const res = await db.delete(aiCallSchedules).where(eq(aiCallSchedules.workspaceId, workspaceId)).returning({ id: aiCallSchedules.id });
      deletedCount = res.length;
      return NextResponse.json({
        success: true,
        target,
        deletedCount,
        message: `✓ ${deletedCount}টি শিডিউল কল জব সফলভাবে মুছে ফেলা হয়েছে।`,
      });
    }

    if (target === "all") {
      const delMessages = await db.delete(aiCallMessages).where(eq(aiCallMessages.workspaceId, workspaceId)).returning({ id: aiCallMessages.id });
      const delCalls = await db.delete(aiCalls).where(eq(aiCalls.workspaceId, workspaceId)).returning({ id: aiCalls.id });
      const delSchedules = await db.delete(aiCallSchedules).where(eq(aiCallSchedules.workspaceId, workspaceId)).returning({ id: aiCallSchedules.id });
      
      deletedCount = delCalls.length + delSchedules.length + delMessages.length;
      return NextResponse.json({
        success: true,
        target,
        deletedCount,
        message: `✓ সম্পূর্ণ কল ডেটা (${delCalls.length}টি কল, ${delMessages.length}টি মেসেজ, ${delSchedules.length}টি শিডিউল) মুছে ডেটাবেস সম্পূর্ণ খালি করা হয়েছে!`,
      });
    }

    return NextResponse.json({ success: true, deletedCount: 0 });
  } catch (err) {
    console.error("Cleanup error:", err);
    return NextResponse.json({ error: "Failed to purge data" }, { status: 500 });
  }
}
