import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { db } from "@/db";
import { products } from "@/db/schema.ecommerce";
import { and, eq } from "drizzle-orm";
import { createDirectOrder } from "@/lib/ecommerce/orders";
import { evaluateOrderRisk } from "@/lib/ecommerce/risk-rules";
import { throttle } from "@/lib/rate-limit";

const PublicCheckoutSchema = z.object({
  productId: z.string().uuid(),
  productSlug: z.string().trim().min(1).max(200),
  customerName: z.string().trim().min(2).max(120),
  customerPhone: z.string().trim().min(8).max(24),
  deliveryAddress: z.string().trim().min(5).max(400),
  deliveryCity: z.enum(["Dhaka", "Outside Dhaka"]).default("Dhaka"),
  quantity: z.coerce.number().int().min(1).max(50).default(1),
  size: z.string().trim().max(60).optional(),
  color: z.string().trim().max(60).optional(),
  couponCode: z.string().trim().max(60).optional(),
  customerNotes: z.string().trim().max(400).optional(),
});

/**
 * Public storefront checkout endpoint for /p/[slug].
 * No auth session required — strictly derives workspaceId & unitPrice from the
 * active DB product row so callers can never tamper with tenant or pricing.
 */
export async function POST(req: NextRequest) {
  const throttled = throttle(req, "public:checkout", 15, 60_000);
  if (throttled) return throttled;

  const body = await req.json().catch(() => ({}));
  const parsed = PublicCheckoutSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "অনুগ্রহ করে সঠিক নাম, মোবাইল নম্বর, ঠিকানা ও পরিমাণ দিন।" },
      { status: 400 }
    );
  }

  const data = parsed.data;
  const [product] = await db
    .select({
      id: products.id,
      workspaceId: products.workspaceId,
      name: products.name,
      slug: products.slug,
      price: products.price,
      images: products.images,
      stockQuantity: products.stockQuantity,
      isActive: products.isActive,
    })
    .from(products)
    .where(
      and(
        eq(products.id, data.productId),
        eq(products.slug, data.productSlug),
        eq(products.isActive, true)
      )
    )
    .limit(1);

  if (!product) {
    return NextResponse.json({ error: "পণ্যটি পাওয়া যায়নি বা এখন নিষ্ক্রিয়।" }, { status: 404 });
  }

  if (product.stockQuantity < data.quantity) {
    return NextResponse.json(
      { error: `দুঃখিত, স্টকে মাত্র ${product.stockQuantity} পিস আছে।` },
      { status: 409 }
    );
  }

  const deliveryFee = data.deliveryCity === "Dhaka" ? 70 : 130;

  // Evaluate customer fraud risk before deciding initial status
  let initialStatus: "pending" | "on_hold" | "flagged" = "pending";
  let internalNotes: string | undefined;
  try {
    const risk = await evaluateOrderRisk(product.workspaceId, data.customerPhone);
    if (risk.riskLevel === "high" && risk.decision === "partial_cod") {
      initialStatus = "on_hold";
      internalNotes = `হাই-রিস্ক কাস্টমার (Risk Score: ${risk.riskScore}) — অ্যাডভান্স ৳${risk.advanceRequiredBdt} যাচাই করুন।`;
    }
  } catch {
    // Non-fatal; proceed as pending
  }

  try {
    const res = await createDirectOrder({
      workspaceId: product.workspaceId,
      channelType: "website",
      customerName: data.customerName,
      customerPhone: data.customerPhone,
      deliveryAddress: data.deliveryAddress,
      deliveryCity: data.deliveryCity,
      couponCode: data.couponCode || undefined,
      deliveryFee,
      customerNotes: data.customerNotes,
      internalNotes,
      initialStatus,
      strictDbPrices: true,
      items: [
        {
          productId: product.id,
          productName: product.name,
          productImage: product.images[0] || undefined,
          quantity: data.quantity,
          unitPrice: Number(product.price),
          size: data.size || undefined,
          color: data.color || undefined,
        },
      ],
    });

    return NextResponse.json({
      success: true,
      orderNumber: res.orderNumber,
      totalAmount: res.totalAmount,
      subtotal: res.subtotal,
      discount: res.discount,
      deliveryFee: res.deliveryFee,
      couponApplied: res.couponApplied,
      couponError: res.couponError,
      status: res.order.status,
      trackingUrl: res.trackingUrl,
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "অর্ডার সম্পন্ন করতে সমস্যা হয়েছে।" },
      { status: 400 }
    );
  }
}
