import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { asc, eq } from "drizzle-orm";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { db } from "@/db";
import { subscriptionPlans } from "@/db/schema.growth";
import { logSuperAdminAudit } from "@/lib/auth/platform-permissions";

const CreatePlanSchema = z.object({
  slug: z.string().trim().min(2).max(40).regex(/^[a-z0-9_-]+$/i),
  name: z.string().trim().min(2).max(80),
  priceBdt: z.coerce.number().min(0).max(1_000_000),
  monthlyMessagesLimit: z.coerce.number().int().min(1).max(100_000_000),
  monthlyCallsLimit: z.coerce.number().int().min(0).max(1_000_000),
  maxChannels: z.coerce.number().int().min(1).max(500),
  maxAgents: z.coerce.number().int().min(1).max(500),
  description: z.string().trim().max(400).optional().default(""),
  sortOrder: z.coerce.number().int().min(0).max(100).optional().default(10),
});

const UpdatePlanSchema = z.object({
  id: z.string().uuid(),
  name: z.string().trim().min(2).max(80).optional(),
  priceBdt: z.coerce.number().min(0).max(1_000_000).optional(),
  monthlyMessagesLimit: z.coerce.number().int().min(1).max(100_000_000).optional(),
  monthlyCallsLimit: z.coerce.number().int().min(0).max(1_000_000).optional(),
  maxChannels: z.coerce.number().int().min(1).max(500).optional(),
  maxAgents: z.coerce.number().int().min(1).max(500).optional(),
  description: z.string().trim().max(400).optional(),
  isActive: z.boolean().optional(),
  sortOrder: z.coerce.number().int().min(0).max(100).optional(),
});

export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }

  const plans = await db
    .select()
    .from(subscriptionPlans)
    .orderBy(asc(subscriptionPlans.sortOrder), asc(subscriptionPlans.name));

  return NextResponse.json({ ok: true, plans });
}

export async function POST(req: NextRequest) {
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }

  const parsed = CreatePlanSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "সঠিক প্ল্যান তথ্য দিন।" }, { status: 400 });
  }

  const d = parsed.data;
  const [created] = await db
    .insert(subscriptionPlans)
    .values({
      slug: d.slug.toLowerCase(),
      name: d.name,
      priceBdt: d.priceBdt.toFixed(2),
      monthlyMessagesLimit: d.monthlyMessagesLimit,
      monthlyCallsLimit: d.monthlyCallsLimit,
      maxChannels: d.maxChannels,
      maxAgents: d.maxAgents,
      description: d.description,
      sortOrder: d.sortOrder,
      isActive: true,
    })
    .returning();

  await logSuperAdminAudit({
    actorEmail: admin.email,
    action: "plans.created",
    summary: `নতুন প্ল্যান তৈরি: ${created.name} (৳${created.priceBdt})`,
    meta: { planId: created.id, slug: created.slug },
  });

  return NextResponse.json({ ok: true, plan: created }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }

  const parsed = UpdatePlanSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) {
    return NextResponse.json({ error: "সঠিক আপডেট তথ্য দিন।" }, { status: 400 });
  }

  const d = parsed.data;
  const patch: Partial<typeof subscriptionPlans.$inferInsert> = {};
  if (d.name !== undefined) patch.name = d.name;
  if (d.priceBdt !== undefined) patch.priceBdt = d.priceBdt.toFixed(2);
  if (d.monthlyMessagesLimit !== undefined) patch.monthlyMessagesLimit = d.monthlyMessagesLimit;
  if (d.monthlyCallsLimit !== undefined) patch.monthlyCallsLimit = d.monthlyCallsLimit;
  if (d.maxChannels !== undefined) patch.maxChannels = d.maxChannels;
  if (d.maxAgents !== undefined) patch.maxAgents = d.maxAgents;
  if (d.description !== undefined) patch.description = d.description;
  if (d.isActive !== undefined) patch.isActive = d.isActive;
  if (d.sortOrder !== undefined) patch.sortOrder = d.sortOrder;

  const [updated] = await db
    .update(subscriptionPlans)
    .set(patch)
    .where(eq(subscriptionPlans.id, d.id))
    .returning();

  if (!updated) return NextResponse.json({ error: "Plan not found" }, { status: 404 });

  await logSuperAdminAudit({
    actorEmail: admin.email,
    action: "plans.updated",
    summary: `প্ল্যান আপডেট: ${updated.name} (৳${updated.priceBdt}, ${updated.isActive ? "চালু" : "বন্ধ"})`,
    meta: { planId: updated.id, slug: updated.slug },
  });

  return NextResponse.json({ ok: true, plan: updated });
}
