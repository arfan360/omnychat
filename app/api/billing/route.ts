import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { asc, count, desc, eq, and } from "drizzle-orm";
import { getSession } from "@/lib/auth/session";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { db } from "@/db";
import { subscriptionPlans, subscriptionPayments } from "@/db/schema.growth";
import { workspaceMembers } from "@/db/schema.core";
import { channels, messages } from "@/db/schema.channels";
import { aiCalls } from "@/db/schema.voice";
import { getWorkspaceMeteringSummary } from "@/lib/billing/metering";
import { getManualPaymentAccounts, getSslCommerzConfig } from "@/lib/billing/sslcommerz";
import { fireAndForget, notifySuperAdmins } from "@/lib/notifications/notify";

const PaymentRequestSchema = z.object({
  planSlug: z.enum(["pro", "enterprise", "wallet_topup", "token_topup"]),
  amountBdt: z.number().min(10).max(50000).optional(),
  requestedTokens: z.number().int().min(1).max(10_000_000).optional(),
  paymentMethod: z.enum(["bkash", "nagad", "rocket", "bank", "sslcommerz", "stripe"]),
  senderNumber: z.string().trim().min(6).max(32),
  trxId: z.string().trim().min(4).max(64),
  receiptDataUrl: z
    .string()
    .max(1_500_000)
    .refine((v) => /^data:image\/(jpeg|jpg|png|webp);base64,/.test(v), "Invalid receipt image format")
    .optional(),
  idempotencyKey: z.string().trim().min(8).max(120),
});

/**
 * Merchant Billing, Usage Metering & Upgrade Payment Request API.
 * Strictly tenant-scoped; duplicate submissions prevented via idempotencyKey.
 */
export async function GET() {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  const ws = context.activeWorkspace;

  const [plans, payments, msgRow, callRow, chRow, memRow, metering] = await Promise.all([
    db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.isActive, true))
      .orderBy(asc(subscriptionPlans.sortOrder)),
    db
      .select()
      .from(subscriptionPayments)
      .where(eq(subscriptionPayments.workspaceId, ws.id))
      .orderBy(desc(subscriptionPayments.createdAt))
      .limit(30),
    db.select({ v: count() }).from(messages).where(eq(messages.workspaceId, ws.id)),
    db.select({ v: count() }).from(aiCalls).where(eq(aiCalls.workspaceId, ws.id)),
    db.select({ v: count() }).from(channels).where(eq(channels.workspaceId, ws.id)),
    db.select({ v: count() }).from(workspaceMembers).where(eq(workspaceMembers.workspaceId, ws.id)),
    getWorkspaceMeteringSummary(ws.id),
  ]);

  const sslCfg = getSslCommerzConfig();
  const envAccounts = getManualPaymentAccounts();
  const manualAccounts = {
    bkash: metering.config.manualBkashNumber || envAccounts.bkash,
    nagad: metering.config.manualNagadNumber || envAccounts.nagad,
    rocket: metering.config.manualRocketNumber || envAccounts.rocket,
    bank: metering.config.manualBankInfo || envAccounts.bank,
    note: metering.config.manualPaymentNote || "",
  };

  return NextResponse.json({
    workspace: ws,
    plans,
    payments,
    usage: {
      messages: Number(msgRow[0]?.v ?? 0),
      calls: Number(callRow[0]?.v ?? 0),
      channels: Number(chRow[0]?.v ?? 0),
      members: Number(memRow[0]?.v ?? 0),
    },
    metering,
    gateways: {
      sslcommerzConfigured: sslCfg.configured,
      sslcommerzLive: sslCfg.isLive,
      manualAccounts,
    },
  });
}

export async function POST(req: NextRequest) {
  const session = await getSession();
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) return NextResponse.json({ error: "No workspace found" }, { status: 404 });
  if (!["owner", "admin"].includes(context.activeWorkspace.role)) {
    return NextResponse.json({ error: "শুধুমাত্র দোকানের মালিক বা অ্যাডমিন পেমেন্ট পাঠাতে পারবেন।" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = PaymentRequestSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "সঠিক পেমেন্ট তথ্য, নম্বর এবং TrxID দিন।" }, { status: 400 });
  }

  const { planSlug, amountBdt, requestedTokens, paymentMethod, senderNumber, trxId, receiptDataUrl, idempotencyKey } = parsed.data;
  const workspaceId = context.activeWorkspace.id;

  // Idempotency guard — return existing record if retried
  const [dup] = await db
    .select()
    .from(subscriptionPayments)
    .where(and(eq(subscriptionPayments.idempotencyKey, idempotencyKey), eq(subscriptionPayments.workspaceId, workspaceId)))
    .limit(1);
  if (dup) {
    return NextResponse.json({ success: true, payment: dup, deduplicated: true });
  }

  let finalAmountBdt = "";
  if (planSlug === "wallet_topup" || planSlug === "token_topup") {
    if (!amountBdt || amountBdt < 10) {
      return NextResponse.json({ error: "ন্যূনতম ৳১০ রিচার্জ করুন।" }, { status: 400 });
    }
    finalAmountBdt = amountBdt.toFixed(2);
  } else {
    const [plan] = await db
      .select()
      .from(subscriptionPlans)
      .where(eq(subscriptionPlans.slug, planSlug))
      .limit(1);
    if (!plan) {
      return NextResponse.json({ error: "Plan not found" }, { status: 404 });
    }
    finalAmountBdt = plan.priceBdt;
  }

  const [created] = await db
    .insert(subscriptionPayments)
    .values({
      workspaceId,
      requestedByEmail: session.email,
      planSlug,
      amountBdt: finalAmountBdt,
      requestedTokens: requestedTokens ?? null,
      paymentMethod,
      senderNumber,
      trxId,
      receiptDataUrl: receiptDataUrl ?? null,
      idempotencyKey,
      status: "pending",
    })
    .returning();

  fireAndForget(
    notifySuperAdmins({
      type: "payment_submitted",
      title: `💰 নতুন পেমেন্ট অনুরোধ: ৳${finalAmountBdt} (${context.activeWorkspace.name})`,
      body: `মাধ্যম: ${paymentMethod.toUpperCase()} · TrxID: ${trxId} · প্রেরক: ${senderNumber}`,
      linkUrl: `/admin?tab=payments&replyWorkspace=${workspaceId}`,
      urgent: true,
    })
  );

  return NextResponse.json({ success: true, payment: created }, { status: 201 });
}
