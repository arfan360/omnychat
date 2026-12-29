import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext, requireWorkspaceRole } from "@/lib/auth/tenant";
import { db } from "@/db";
import { orders, orderItems } from "@/db/schema.ecommerce";
import { and, eq, desc, inArray } from "drizzle-orm";
import { createDirectOrder } from "@/lib/ecommerce/orders";
import { evaluateOrderRisk } from "@/lib/ecommerce/risk-rules";

const CreateOrderSchema = z.object({
  customerName: z.string().trim().min(1).max(120),
  customerPhone: z.string().trim().min(6).max(32),
  deliveryAddress: z.string().trim().min(3).max(400),
  deliveryCity: z.string().trim().max(80).optional(),
  channelType: z.string().trim().max(40).optional(),
  couponCode: z.string().trim().max(60).optional(),
  deliveryFee: z.coerce.number().min(0).max(5000).optional(),
  customerNotes: z.string().trim().max(500).optional(),
  items: z
    .array(
      z.object({
        productId: z.string().uuid().optional(),
        productName: z.string().trim().min(1).max(200),
        productImage: z.string().max(1000).optional(),
        quantity: z.coerce.number().int().min(1).max(999),
        unitPrice: z.coerce.number().min(0).max(10000000),
        size: z.string().max(60).optional(),
        color: z.string().max(60).optional(),
      })
    )
    .min(1)
    .max(50),
});

export async function GET(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);
  const { searchParams } = new URL(req.url);
  const status = searchParams.get("status");

  const queryCondition = status && status !== "all"
    ? and(eq(orders.workspaceId, wsId), eq(orders.status, status))
    : eq(orders.workspaceId, wsId);

  const orderRows = await db
    .select()
    .from(orders)
    .where(queryCondition)
    .orderBy(desc(orders.createdAt))
    .limit(100);

  const orderIds = orderRows.map((o) => o.id);
  const scopedItems =
    orderIds.length > 0
      ? await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds))
      : [];

  const enriched = orderRows.map((ord) => ({
    ...ord,
    items: scopedItems.filter((item) => item.orderId === ord.id),
  }));

  return NextResponse.json({ orders: enriched });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 400 });

  const wsId = context.activeWorkspace.id;
  await requireWorkspaceRole(session.userId, wsId, ["owner", "admin", "agent"]);

  const body = await req.json().catch(() => ({}));
  const parsed = CreateOrderSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "সঠিক অর্ডার তথ্য (নাম, ফোন, ঠিকানা ও পণ্য) দিন।" }, { status: 400 });
  }

  let initialStatus: "pending" | "on_hold" | "flagged" = "pending";
  let internalNotes: string | undefined;
  try {
    const risk = await evaluateOrderRisk(wsId, parsed.data.customerPhone);
    if (risk.riskLevel === "high" && risk.decision === "partial_cod") {
      initialStatus = "on_hold";
      internalNotes = `হাই-রিস্ক কাস্টমার (Risk Score: ${risk.riskScore}) — অ্যাডভান্স ৳${risk.advanceRequiredBdt} যাচাই করুন।`;
    }
  } catch {
    // non-fatal
  }

  try {
    const res = await createDirectOrder({
      workspaceId: wsId,
      customerName: parsed.data.customerName,
      customerPhone: parsed.data.customerPhone,
      deliveryAddress: parsed.data.deliveryAddress,
      deliveryCity: parsed.data.deliveryCity || "Dhaka",
      channelType: parsed.data.channelType || "manual",
      items: parsed.data.items,
      couponCode: parsed.data.couponCode,
      deliveryFee: parsed.data.deliveryFee ?? (parsed.data.deliveryCity === "Outside Dhaka" ? 130 : 70),
      customerNotes: parsed.data.customerNotes,
      internalNotes,
      initialStatus,
      strictDbPrices: true,
    });

    return NextResponse.json({ success: true, ...res });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    const isClientError = /not found|স্টকে পর্যাপ্ত|Invalid unit price|Invalid/i.test(msg);
    const status = /স্টকে পর্যাপ্ত/i.test(msg) ? 409 : isClientError ? 400 : 500;
    return NextResponse.json({ error: msg }, { status });
  }
}
