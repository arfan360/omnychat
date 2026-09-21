import { NextRequest, NextResponse } from "next/server";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { aiPhoneNumbers } from "@/db/schema.voice";
import { eq } from "drizzle-orm";
import { z } from "zod";

const SavePhoneNumberSchema = z.object({
  phoneNumber: z.string().min(5).max(30),
  inboundEnabled: z.boolean().default(true),
  outboundEnabled: z.boolean().default(true),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  const [record] = await db
    .select()
    .from(aiPhoneNumbers)
    .where(eq(aiPhoneNumbers.workspaceId, workspaceId))
    .limit(1);

  return NextResponse.json({ phoneNumber: record?.phoneNumber || null, record: record || null });
}

export async function POST(request: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Not authenticated" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  const workspaceId = context.activeWorkspace.id;

  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const body = await request.json().catch(() => ({}));
  const parsed = SavePhoneNumberSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid phone number" }, { status: 400 });
  }

  // Delete existing and insert fresh
  await db.delete(aiPhoneNumbers).where(eq(aiPhoneNumbers.workspaceId, workspaceId));

  const [inserted] = await db
    .insert(aiPhoneNumbers)
    .values({
      workspaceId,
      phoneNumber: parsed.data.phoneNumber.trim(),
      status: "connected",
      inboundEnabled: parsed.data.inboundEnabled,
      outboundEnabled: parsed.data.outboundEnabled,
    })
    .returning();

  return NextResponse.json({ success: true, record: inserted });
}
