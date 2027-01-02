import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { and, desc, eq } from "drizzle-orm";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { subscriptionPayments } from "@/db/schema.growth";
import { logSuperAdminAudit } from "@/lib/auth/platform-permissions";
import {
  adjustWorkspaceTokens,
  adjustWorkspaceWallet,
  getPlatformBillingConfig,
} from "@/lib/billing/metering";
import { fireAndForget, notifyWorkspace } from "@/lib/notifications/notify";

const DecidePaymentSchema = z.object({
  paymentId: z.string().uuid(),
  decision: z.enum(["approved", "rejected"]),
  adminNote: z.string().trim().max(400).optional(),
  grantTokens: z.number().int().min(0).max(10_000_000).optional(),
});

/**
 * Super Admin Subscription Payment Verification API.
 * Approving a payment automatically upgrades the workspace's plan and logs an audit entry.
 */
export async function GET(req: NextRequest) {
  try {
    await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }

  const rows = await db
    .select({
      id: subscriptionPayments.id,
      workspaceId: subscriptionPayments.workspaceId,
      workspaceName: workspaces.name,
      requestedByEmail: subscriptionPayments.requestedByEmail,
      planSlug: subscriptionPayments.planSlug,
      amountBdt: subscriptionPayments.amountBdt,
      requestedTokens: subscriptionPayments.requestedTokens,
      paymentMethod: subscriptionPayments.paymentMethod,
      senderNumber: subscriptionPayments.senderNumber,
      trxId: subscriptionPayments.trxId,
      receiptDataUrl: subscriptionPayments.receiptDataUrl,
      status: subscriptionPayments.status,
      adminNote: subscriptionPayments.adminNote,
      decidedByEmail: subscriptionPayments.decidedByEmail,
      decidedAt: subscriptionPayments.decidedAt,
      createdAt: subscriptionPayments.createdAt,
    })
    .from(subscriptionPayments)
    .innerJoin(workspaces, eq(subscriptionPayments.workspaceId, workspaces.id))
    .orderBy(desc(subscriptionPayments.createdAt))
    .limit(100);

  return NextResponse.json({ payments: rows });
}

export async function PATCH(req: NextRequest) {
  let admin: { userId: string; email: string };
  try {
    admin = await requireSuperAdmin(req.headers.get("host"));
  } catch (err) {
    return NextResponse.json({ error: err instanceof Error ? err.message : "Forbidden" }, { status: 403 });
  }

  const body = await req.json().catch(() => ({}));
  const parsed = DecidePaymentSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json({ error: "Invalid decision payload" }, { status: 400 });
  }

  const { paymentId, decision, adminNote, grantTokens } = parsed.data;

  // Enforce mandatory rejection reason so merchant always knows WHY their payment was rejected
  if (decision === "rejected" && (!adminNote || adminNote.trim().length < 3)) {
    return NextResponse.json(
      { error: "বাতিল করার কারণ লিখুন (কমপক্ষে ৩ অক্ষর) — এটি মার্চেন্টের কাছে মেসেজ হিসেবে যাবে।" },
      { status: 400 }
    );
  }

  const [payment] = await db
    .select({
      id: subscriptionPayments.id,
      workspaceId: subscriptionPayments.workspaceId,
      workspaceName: workspaces.name,
      planSlug: subscriptionPayments.planSlug,
      amountBdt: subscriptionPayments.amountBdt,
      requestedTokens: subscriptionPayments.requestedTokens,
      trxId: subscriptionPayments.trxId,
      status: subscriptionPayments.status,
    })
    .from(subscriptionPayments)
    .innerJoin(workspaces, eq(subscriptionPayments.workspaceId, workspaces.id))
    .where(eq(subscriptionPayments.id, paymentId))
    .limit(1);

  if (!payment) {
    return NextResponse.json({ error: "Payment not found" }, { status: 404 });
  }

  if (payment.status !== "pending") {
    return NextResponse.json({ error: `Payment already ${payment.status}` }, { status: 409 });
  }

  const transitioned = await db
    .update(subscriptionPayments)
    .set({
      status: decision,
      adminNote: adminNote ?? null,
      decidedByEmail: admin.email,
      decidedAt: new Date(),
    })
    .where(and(eq(subscriptionPayments.id, paymentId), eq(subscriptionPayments.status, "pending")))
    .returning({ id: subscriptionPayments.id });

  if (transitioned.length === 0) {
    return NextResponse.json({ error: "Payment was already decided concurrently" }, { status: 409 });
  }

  if (decision === "approved") {
    const { config } = await getPlatformBillingConfig();
    const tokensToGrant =
      typeof grantTokens === "number" && grantTokens >= 0
        ? grantTokens
        : payment.requestedTokens && payment.requestedTokens > 0
        ? payment.requestedTokens
        : config.tokenSystemEnabled
        ? Math.round(Number(payment.amountBdt) * config.tokensPerBdt)
        : 0;

    if (payment.planSlug === "wallet_topup" || payment.planSlug === "token_topup") {
      if (payment.planSlug === "wallet_topup") {
        await adjustWorkspaceWallet({
          workspaceId: payment.workspaceId,
          amountBdt: Number(payment.amountBdt),
          entryType: "topup",
          note: `ওয়ালেট রিচার্জ অনুমোদিত (TrxID: ${payment.trxId})`,
          idempotencyKey: `payment:${payment.id}`,
        });
      }
      if (tokensToGrant > 0) {
        await adjustWorkspaceTokens({
          workspaceId: payment.workspaceId,
          tokensDelta: tokensToGrant,
          note: `রিচার্জ অনুমোদিত (+${tokensToGrant} টোকেন, TrxID: ${payment.trxId}) — AI অটো-চালু!`,
          idempotencyKey: `payment_tokens:${payment.id}`,
        });
      }
    } else {
      await db
        .update(workspaces)
        .set({ plan: payment.planSlug, status: "active", updatedAt: new Date() })
        .where(eq(workspaces.id, payment.workspaceId));
      if (tokensToGrant > 0) {
        await adjustWorkspaceTokens({
          workspaceId: payment.workspaceId,
          tokensDelta: tokensToGrant,
          note: `${payment.planSlug.toUpperCase()} প্ল্যান অনুমোদিত (+${tokensToGrant} টোকেন)`,
          idempotencyKey: `payment_tokens:${payment.id}`,
        });
      }
    }

    fireAndForget(
      notifyWorkspace({
        workspaceId: payment.workspaceId,
        type: "payment_approved",
        title: "✅ পেমেন্ট অনুমোদিত হয়েছে!",
        body: `আপনার ৳${payment.amountBdt} পেমেন্ট (TrxID: ${payment.trxId}) অনুমোদিত হয়েছে${tokensToGrant > 0 ? ` এবং +${tokensToGrant} টোকেন যোগ হয়ে AI স্বয়ংক্রিয়ভাবে চালু হয়েছে` : ""}।${adminNote ? ` অ্যাডমিন বার্তা: ${adminNote}` : ""}`,
        linkUrl: "/messages",
        urgent: true,
      })
    );
  } else {
    fireAndForget(
      notifyWorkspace({
        workspaceId: payment.workspaceId,
        type: "payment_rejected",
        title: "❌ পেমেন্ট অনুরোধ প্রত্যাখ্যাত হয়েছে",
        body: `আপনার ৳${payment.amountBdt} পেমেন্ট (TrxID: ${payment.trxId}) বাতিল করা হয়েছে। কারণ: ${adminNote}`,
        linkUrl: "/messages",
        urgent: true,
      })
    );
  }

  await logSuperAdminAudit({
    actorEmail: admin.email,
    action: decision === "approved" ? "billing.payment_approved" : "billing.payment_rejected",
    targetWorkspaceId: payment.workspaceId,
    targetWorkspaceName: payment.workspaceName,
    summary: `${payment.workspaceName} — ${payment.planSlug === "wallet_topup" ? "ওয়ালেট রিচার্জ" : payment.planSlug.toUpperCase()} পেমেন্ট (৳${payment.amountBdt}, TrxID: ${payment.trxId}) ${decision === "approved" ? "অনুমোদিত" : "প্রত্যাখ্যাত"}`,
    meta: { paymentId, planSlug: payment.planSlug, trxId: payment.trxId },
  });

  return NextResponse.json({ success: true, status: decision });
}
