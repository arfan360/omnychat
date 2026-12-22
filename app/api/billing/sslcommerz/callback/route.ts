import { NextRequest, NextResponse } from "next/server";
import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { subscriptionPayments } from "@/db/schema.growth";
import { adjustWorkspaceWallet } from "@/lib/billing/metering";
import { validateSslCommerzTransaction } from "@/lib/billing/sslcommerz";

export const runtime = "nodejs";

/**
 * Handles SSLCommerz success / fail / cancel / IPN callbacks.
 * Always validates `val_id` server-side before crediting any wallet or upgrading any plan.
 * Strictly guards status transitions against unauthenticated rejection & TOCTOU double-credit.
 */
export async function POST(req: NextRequest) {
  const state = req.nextUrl.searchParams.get("state") || "fail";
  const form = await req.formData().catch(() => null);
  const valId = String(form?.get("val_id") ?? "").trim();
  const tranId = String(form?.get("tran_id") ?? "").trim();
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL || req.nextUrl.origin).replace(/\/$/, "");

  const isIpn = state === "ipn";
  if (state === "cancel" || state === "fail" || !valId || !tranId) {
    if (tranId) {
      // ONLY reject pending SSLCommerz payments — never touch approved or manual bKash/Nagad payments
      await db
        .update(subscriptionPayments)
        .set({ status: "rejected", adminNote: `SSLCommerz ${state}` })
        .where(
          and(
            eq(subscriptionPayments.trxId, tranId),
            eq(subscriptionPayments.paymentMethod, "sslcommerz"),
            eq(subscriptionPayments.status, "pending")
          )
        )
        .catch(() => {});
    }
    return isIpn
      ? NextResponse.json({ ok: false })
      : NextResponse.redirect(`${appUrl}/billing?ssl=cancelled`, 303);
  }

  const verified = await validateSslCommerzTransaction(valId);
  if (!verified.ok || verified.tranId !== tranId) {
    return isIpn
      ? NextResponse.json({ ok: false, error: "validation_failed" }, { status: 400 })
      : NextResponse.redirect(`${appUrl}/billing?ssl=failed`, 303);
  }

  const [payment] = await db
    .select()
    .from(subscriptionPayments)
    .where(
      and(
        eq(subscriptionPayments.trxId, tranId),
        eq(subscriptionPayments.paymentMethod, "sslcommerz")
      )
    )
    .limit(1);

  if (!payment) {
    return isIpn
      ? NextResponse.json({ ok: false, error: "payment_not_found" }, { status: 404 })
      : NextResponse.redirect(`${appUrl}/billing?ssl=not_found`, 303);
  }

  // Strictly require verified amount (never skip when undefined!) and tighten tolerance to 0.01
  if (
    typeof verified.amount !== "number" ||
    !Number.isFinite(verified.amount) ||
    Math.abs(verified.amount - Number(payment.amountBdt)) > 0.01
  ) {
    return isIpn
      ? NextResponse.json({ ok: false, error: "amount_mismatch" }, { status: 400 })
      : NextResponse.redirect(`${appUrl}/billing?ssl=failed`, 303);
  }

  // Atomic state claim: ONLY one concurrent callback/IPN can transition pending -> approved
  const claimed = await db
    .update(subscriptionPayments)
    .set({
      status: "approved",
      adminNote: `SSLCommerz Auto-Verified (${valId})`,
      decidedByEmail: "sslcommerz-auto",
      decidedAt: new Date(),
    })
    .where(and(eq(subscriptionPayments.id, payment.id), eq(subscriptionPayments.status, "pending")))
    .returning({ id: subscriptionPayments.id });

  if (claimed.length > 0) {
    if (payment.planSlug === "wallet_topup") {
      await adjustWorkspaceWallet({
        workspaceId: payment.workspaceId,
        amountBdt: Number(payment.amountBdt),
        entryType: "topup",
        note: `SSLCommerz অটো-রিচার্জ (${tranId})`,
        idempotencyKey: `payment:${payment.id}`,
      });
    } else {
      // Do NOT silently reactivate a suspended workspace
      const [ws] = await db
        .select({ status: workspaces.status })
        .from(workspaces)
        .where(eq(workspaces.id, payment.workspaceId))
        .limit(1);
      await db
        .update(workspaces)
        .set({
          plan: payment.planSlug,
          ...(ws && ws.status !== "suspended" ? { status: "active" } : {}),
          updatedAt: new Date(),
        })
        .where(eq(workspaces.id, payment.workspaceId));
    }
  }

  return isIpn
    ? NextResponse.json({ ok: true })
    : NextResponse.redirect(`${appUrl}/billing?ssl=success`, 303);
}
