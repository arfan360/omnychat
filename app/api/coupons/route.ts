import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { coupons } from "@/db/schema.ecommerce";

const CreateCouponSchema = z.object({
  code: z.string().trim().min(2).max(40),
  discountType: z.enum(["percentage", "fixed", "free_delivery"]),
  discountValue: z.coerce.number().min(0).max(100000),
  minOrderAmount: z.coerce.number().min(0).max(10000000).optional().default(0),
  maxDiscountAmount: z.coerce.number().min(0).max(10000000).optional().nullable(),
  expiryDate: z.string().max(64).optional().nullable(),
  usageLimit: z.coerce.number().int().min(1).max(1000000).optional().nullable(),
  isActive: z.boolean().optional().default(true),
});

const UpdateCouponSchema = CreateCouponSchema.partial().extend({
  id: z.string().uuid(),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin", "agent"]);

  const rows = await db
    .select()
    .from(coupons)
    .where(eq(coupons.workspaceId, workspaceId))
    .orderBy(desc(coupons.createdAt))
    .limit(100);

  return NextResponse.json({ coupons: rows });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const body = await req.json().catch(() => ({}));
  const parsed = CreateCouponSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "সঠিক কুপন তথ্য দিন।" }, { status: 400 });
  }

  const d = parsed.data;
  const code = d.code.toUpperCase().replace(/\s+/g, "");
  if (d.discountType === "percentage" && d.discountValue > 100) {
    return NextResponse.json({ error: "পার্সেন্টেজ ছাড় ১০০%-এর বেশি হতে পারবে না।" }, { status: 400 });
  }

  const expiry = d.expiryDate ? new Date(d.expiryDate) : null;
  if (expiry && Number.isNaN(expiry.getTime())) {
    return NextResponse.json({ error: "অবৈধ মেয়াদের তারিখ।" }, { status: 400 });
  }

  try {
    const [created] = await db
      .insert(coupons)
      .values({
        workspaceId,
        code,
        discountType: d.discountType,
        discountValue: (d.discountType === "free_delivery" ? 0 : d.discountValue).toFixed(2),
        minOrderAmount: d.minOrderAmount.toFixed(2),
        maxDiscountAmount: d.maxDiscountAmount != null ? d.maxDiscountAmount.toFixed(2) : null,
        expiryDate: expiry,
        usageLimit: d.usageLimit ?? null,
        isActive: d.isActive,
      })
      .returning();

    return NextResponse.json({ ok: true, coupon: created });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes("unique") || msg.toLowerCase().includes("duplicate")) {
      return NextResponse.json({ error: "এই কুপন কোডটি ইতিমধ্যে আছে।" }, { status: 409 });
    }
    return NextResponse.json({ error: msg }, { status: 500 });
  }
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const body = await req.json().catch(() => ({}));
  const parsed = UpdateCouponSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid coupon update payload" }, { status: 400 });
  }

  const d = parsed.data;
  const updateSet: Record<string, unknown> = {};
  if (d.discountType !== undefined) updateSet.discountType = d.discountType;
  if (d.discountValue !== undefined) updateSet.discountValue = d.discountValue.toFixed(2);
  if (d.minOrderAmount !== undefined) updateSet.minOrderAmount = d.minOrderAmount.toFixed(2);
  if (d.maxDiscountAmount !== undefined) {
    updateSet.maxDiscountAmount = d.maxDiscountAmount != null ? d.maxDiscountAmount.toFixed(2) : null;
  }
  if (d.usageLimit !== undefined) updateSet.usageLimit = d.usageLimit ?? null;
  if (d.isActive !== undefined) updateSet.isActive = d.isActive;
  if (d.expiryDate !== undefined) {
    updateSet.expiryDate = d.expiryDate ? new Date(d.expiryDate) : null;
  }

  const [updated] = await db
    .update(coupons)
    .set(updateSet)
    .where(and(eq(coupons.id, d.id), eq(coupons.workspaceId, workspaceId)))
    .returning();

  if (!updated) {
    return NextResponse.json({ error: "Coupon not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true, coupon: updated });
}

export async function DELETE(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const workspaceId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, workspaceId, ["owner", "admin"]);

  const id = new URL(req.url).searchParams.get("id") || "";
  if (!z.string().uuid().safeParse(id).success) {
    return NextResponse.json({ error: "Invalid coupon ID" }, { status: 400 });
  }

  const deleted = await db
    .delete(coupons)
    .where(and(eq(coupons.id, id), eq(coupons.workspaceId, workspaceId)))
    .returning({ id: coupons.id });

  if (deleted.length === 0) {
    return NextResponse.json({ error: "Coupon not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
