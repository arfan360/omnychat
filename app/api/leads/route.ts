import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { leads } from "@/db/schema.ecommerce";
import { and, eq, desc } from "drizzle-orm";
import { fireAndForget, notifyWorkspace } from "@/lib/notifications/notify";

const LeadMutationSchema = z.object({
  id: z.string().uuid().optional(),
  name: z.string().trim().min(1).max(160).optional(),
  phone: z.string().trim().max(40).optional().nullable(),
  stage: z.enum(["interested", "negotiating", "follow_up", "won", "lost"]).optional(),
  dealValue: z.union([z.number().min(0), z.string().max(32)]).optional().nullable(),
  followUpDate: z.string().max(64).optional().nullable(),
  lostReason: z.string().trim().max(300).optional().nullable(),
  notes: z.string().trim().max(1000).optional().nullable(),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const wsId = context.activeWorkspace.id;

  const leadRows = await db
    .select()
    .from(leads)
    .where(eq(leads.workspaceId, wsId))
    .orderBy(desc(leads.createdAt))
    .limit(100);

  return NextResponse.json({ leads: leadRows });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const rawBody = await req.json().catch(() => ({}));
  const parsed = LeadMutationSchema.safeParse(rawBody);
  if (!parsed.success) {
    return NextResponse.json({ error: "অবৈধ লিড তথ্য।" }, { status: 400 });
  }
  const body = parsed.data;

  const parsedDate = body.followUpDate ? new Date(body.followUpDate) : null;
  if (parsedDate && Number.isNaN(parsedDate.getTime())) {
    return NextResponse.json({ error: "অবৈধ ফলো-আপ তারিখ।" }, { status: 400 });
  }

  if (body.id) {
    // Update existing lead (supports clearing followUpDate to null and editing name/phone/dealValue)
    const updateData: Record<string, unknown> = { updatedAt: new Date() };
    if (body.name !== undefined) updateData.name = body.name;
    if (body.phone !== undefined) updateData.phone = body.phone || null;
    if (body.dealValue !== undefined) {
      updateData.dealValue = body.dealValue !== null && String(body.dealValue).trim() !== "" ? String(body.dealValue) : null;
    }
    if (body.stage) updateData.stage = body.stage;
    if (body.lostReason !== undefined) updateData.lostReason = body.lostReason;
    if (body.followUpDate !== undefined) updateData.followUpDate = parsedDate;
    if (body.notes !== undefined) updateData.notes = body.notes;

    const updated = await db
      .update(leads)
      .set(updateData)
      .where(and(eq(leads.id, body.id), eq(leads.workspaceId, context.activeWorkspace.id)))
      .returning();

    if (updated.length === 0) {
      return NextResponse.json({ error: "Lead not found" }, { status: 404 });
    }
    return NextResponse.json({ success: true, lead: updated[0] });
  }

  if (!body.name) {
    return NextResponse.json({ error: "লিডের নাম আবশ্যক।" }, { status: 400 });
  }

  // Create new lead
  const [created] = await db
    .insert(leads)
    .values({
      workspaceId: context.activeWorkspace.id,
      name: body.name,
      phone: body.phone || null,
      stage: body.stage || "interested",
      dealValue: body.dealValue !== undefined && body.dealValue !== null ? String(body.dealValue) : null,
      followUpDate: parsedDate,
      notes: body.notes || null,
    })
    .returning();

  fireAndForget(
    notifyWorkspace({
      workspaceId: context.activeWorkspace.id,
      type: "lead",
      title: `🎯 নতুন লিড: ${body.name}`,
      body: body.phone ? `ফোন: ${body.phone}${body.dealValue ? ` · ৳${body.dealValue}` : ""}` : body.notes?.slice(0, 140) || "নতুন গ্রাহক অনুসন্ধান",
      linkUrl: "/leads",
    })
  );

  return NextResponse.json({ success: true, lead: created });
}
