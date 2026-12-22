import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { resellers } from "@/db/schema.v4";

const CreateResellerSchema = z.object({
  name: z.string().trim().min(2).max(120),
  phone: z.string().trim().min(8).max(24),
  email: z.string().trim().email().optional().or(z.literal("")),
  commissionPercent: z.coerce.number().min(0).max(80).default(10),
});

const PatchResellerSchema = z.object({
  id: z.string().uuid(),
  status: z.enum(["active", "suspended"]).optional(),
  commissionPercent: z.coerce.number().min(0).max(80).optional(),
  totalPaidBdt: z.coerce.number().min(0).optional(),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const rows = await db
    .select()
    .from(resellers)
    .where(eq(resellers.workspaceId, wsId))
    .orderBy(desc(resellers.createdAt));

  return NextResponse.json({ ok: true, resellers: rows });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = CreateResellerSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক রিসেলার তথ্য দিন।" }, { status: 400 });

  const [reseller] = await db
    .insert(resellers)
    .values({
      workspaceId: wsId,
      name: parsed.data.name,
      phone: parsed.data.phone,
      email: parsed.data.email || null,
      commissionPercent: parsed.data.commissionPercent.toFixed(2),
    })
    .returning();

  return NextResponse.json({ ok: true, reseller }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = PatchResellerSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

  const d = parsed.data;
  const updateSet: Record<string, unknown> = {};
  if (d.status !== undefined) updateSet.status = d.status;
  if (d.commissionPercent !== undefined) updateSet.commissionPercent = d.commissionPercent.toFixed(2);
  if (d.totalPaidBdt !== undefined) updateSet.totalPaidBdt = d.totalPaidBdt.toFixed(2);

  const [updated] = await db
    .update(resellers)
    .set(updateSet)
    .where(and(eq(resellers.id, d.id), eq(resellers.workspaceId, wsId)))
    .returning();

  if (!updated) return NextResponse.json({ error: "Not found" }, { status: 404 });
  return NextResponse.json({ ok: true, reseller: updated });
}
