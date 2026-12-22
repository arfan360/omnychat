import crypto from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { eq } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { subscriptionPayments, subscriptionPlans } from "@/db/schema.growth";
import { getSslCommerzConfig, initSslCommerzSession } from "@/lib/billing/sslcommerz";

export const runtime = "nodejs";

const InitSchema = z.object({
  planSlug: z.enum(["pro", "enterprise", "wallet_topup"]),
  amountBdt: z.number().min(50).max(50000).optional(),
});

export async function POST(req: NextRequest) {
  const cfg = getSslCommerzConfig();
  if (!cfg.configured) {
    return NextResponse.json(
      {
        error: "sslcommerz_not_configured",
        message: "SSLCommerz API কী এখনো যুক্ত করা হয়নি। এখন ম্যানুয়াল bKash/Nagad দিয়ে সহজেই রিচার্জ করুন।",
      },
      { status: 503 }
    );
  }

  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json({ error: "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = InitSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "অবৈধ পেমেন্ট তথ্য।" }, { status: 400 });
  }

  let amountBdt = parsed.data.amountBdt ?? 0;
  let productName = "Omnichat Wallet Top-Up";
  if (parsed.data.planSlug !== "wallet_topup") {
    const [plan] = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.slug, parsed.data.planSlug))
      .limit(1);
    if (!plan) return NextResponse.json({ error: "Plan not found" }, { status: 404 });
    amountBdt = Number(plan.priceBdt);
    productName = `Omnichat ${plan.name}`;
  } else if (amountBdt < 50) {
    return NextResponse.json({ error: "ন্যূনতম ৳৫০ রিচার্জ করুন।" }, { status: 400 });
  }

  const tranId = `OC_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;
  await db.insert(subscriptionPayments).values({
    workspaceId: context.activeWorkspace.id,
    requestedByEmail: session.email,
    planSlug: parsed.data.planSlug,
    amountBdt: amountBdt.toFixed(2),
    paymentMethod: "sslcommerz",
    senderNumber: null,
    trxId: tranId,
    idempotencyKey: `ssl:${tranId}`,
    status: "pending",
  });

  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/$/, "");
  const initRes = await initSslCommerzSession({
    tranId,
    amountBdt,
    productName,
    customerName: context.activeWorkspace.name,
    customerEmail: session.email,
    callbackBaseUrl: appUrl,
  });

  if (!initRes.ok) {
    return NextResponse.json({ error: initRes.error }, { status: 502 });
  }

  return NextResponse.json({ ok: true, gatewayUrl: initRes.gatewayUrl, tranId });
}
