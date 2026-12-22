import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq, sql } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders } from "@/db/schema.ecommerce";
import { productReviews, customerProfiles, loyaltyLedger } from "@/db/schema.v4";
import { throttle } from "@/lib/rate-limit";

const SubmitReviewSchema = z.object({
  orderNumber: z.string().trim().min(4).max(40),
  customerPhone: z.string().trim().min(8).max(24),
  rating: z.coerce.number().int().min(1).max(5),
  comment: z.string().trim().max(1000).optional(),
  photoUrls: z.array(z.string().url().max(1000)).max(5).optional().default([]),
});

const ApproveReviewSchema = z.object({
  id: z.string().uuid(),
  isApproved: z.boolean(),
  rewardPoints: z.coerce.number().int().min(0).max(5000).optional().default(50),
});

export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const rows = await db
    .select()
    .from(productReviews)
    .where(eq(productReviews.workspaceId, wsId))
    .orderBy(desc(productReviews.createdAt))
    .limit(100);

  return NextResponse.json({ ok: true, reviews: rows });
}

export async function POST(req: NextRequest) {
  const throttled = throttle(req, "reviews:public", 10, 60_000);
  if (throttled) return throttled;

  const parsed = SubmitReviewSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "সঠিক রেটিং ও অর্ডার তথ্য দিন।" }, { status: 400 });

  const d = parsed.data;
  const [order] = await db
    .select()
    .from(orders)
    .where(eq(orders.orderNumber, d.orderNumber.toUpperCase()))
    .limit(1);

  if (!order) return NextResponse.json({ error: "অর্ডারটি পাওয়া যায়নি।" }, { status: 404 });
  if (order.customerPhone.replace(/\D/g, "").slice(-8) !== d.customerPhone.replace(/\D/g, "").slice(-8)) {
    return NextResponse.json({ error: "ফোন নম্বর মিলছে না।" }, { status: 403 });
  }

  const [review] = await db
    .insert(productReviews)
    .values({
      workspaceId: order.workspaceId,
      orderId: order.id,
      customerName: order.customerName,
      rating: d.rating,
      comment: d.comment || null,
      photoUrls: d.photoUrls,
      isVerified: order.status === "delivered",
      isApproved: false,
    })
    .returning();

  return NextResponse.json({ ok: true, review }, { status: 201 });
}

export async function PATCH(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin"]);

  const parsed = ApproveReviewSchema.safeParse(await req.json().catch(() => ({})));
  if (!parsed.success) return NextResponse.json({ error: "Invalid payload" }, { status: 400 });

  const [review] = await db
    .select()
    .from(productReviews)
    .where(and(eq(productReviews.id, parsed.data.id), eq(productReviews.workspaceId, wsId)))
    .limit(1);
  if (!review) return NextResponse.json({ error: "Review not found" }, { status: 404 });

  const awardNow = parsed.data.isApproved && review.rewardPointsAwarded === 0 && parsed.data.rewardPoints > 0;
  const [updated] = await db
    .update(productReviews)
    .set({
      isApproved: parsed.data.isApproved,
      ...(awardNow ? { rewardPointsAwarded: parsed.data.rewardPoints } : {}),
    })
    .where(and(eq(productReviews.id, review.id), eq(productReviews.workspaceId, wsId)))
    .returning();

  if (awardNow && review.orderId) {
    const [ord] = await db
      .select({ phone: orders.customerPhone })
      .from(orders)
      .where(and(eq(orders.id, review.orderId), eq(orders.workspaceId, wsId)))
      .limit(1);
    const cleanPhone = ord?.phone?.replace(/\D/g, "") || "";
    if (cleanPhone.length >= 8) {
      const [profile] = await db
        .select({ id: customerProfiles.id })
        .from(customerProfiles)
        .where(and(eq(customerProfiles.workspaceId, wsId), eq(customerProfiles.primaryPhone, cleanPhone)))
        .limit(1);
      if (profile) {
        await db
          .update(customerProfiles)
          .set({ loyaltyPoints: sql`${customerProfiles.loyaltyPoints} + ${parsed.data.rewardPoints}` })
          .where(eq(customerProfiles.id, profile.id));
        await db.insert(loyaltyLedger).values({
          workspaceId: wsId,
          customerProfileId: profile.id,
          orderId: review.orderId,
          pointsDelta: parsed.data.rewardPoints,
          reason: `ভেরিফায়েড রিভিউ রিওয়ার্ড (+${parsed.data.rewardPoints})`,
        });
      }
    }
  }

  return NextResponse.json({ ok: true, review: updated, pointsAwarded: awardNow ? parsed.data.rewardPoints : 0 });
}
