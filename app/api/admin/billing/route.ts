import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { desc, eq } from "drizzle-orm";
import { requireSuperAdmin } from "@/lib/auth/super-admin";
import { db } from "@/db";
import { workspaces } from "@/db/schema.core";
import { subscriptionPayments } from "@/db/schema.growth";
import { logSuperAdminAudit } from "@/lib/auth/platform-permissions";
import { adjustWorkspaceWallet } from "@/lib/billing/metering";

const DecidePaymentSchema = z.object({
  paymentId: z.string().uuid(),
  decision: z.enum(["approved", "rejected"]),
  adminNote: z.string().max(400).optional(),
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
      paymentMethod: subscriptionPayments.paymentMethod,
      senderNumber: subscriptionPayments.senderNumber,
      trxId: subscriptionPayments.trxId,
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

  const { paymentId, decision, adminNote } = parsed.data;

  const [payment] = await db
    .select({
      id: subscriptionPayments.id,
      workspaceId: subscriptionPayments.workspaceId,
      workspaceName: workspaces.name,
      planSlug: subscriptionPayments.planSlug,
      amountBdt: subscriptionPayments.amountBdt,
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

  await db
    .update(subscriptionPayments)
    .set({
      status: decision,
      adminNote: adminNote ?? null,
      decidedByEmail: admin.email,
      decidedAt: new Date(),
    })
    .where(eq(subscriptionPayments.id, paymentId));

  if (decision === "approved") {
    if (payment.planSlug === "wallet_topup") {
      await adjustWorkspaceWallet({
        workspaceId: payment.workspaceId,
        amountBdt: Number(payment.amountBdt),
        entryType: "topup",
        note: `ওয়ালেট রিচার্জ অনুমোদিত (TrxID: ${payment.trxId})`,
        idempotencyKey: `payment:${payment.id}`,
      });
    } else {
      await db
        .update(workspaces)
        .set({ plan: payment.planSlug, status: "active", updatedAt: new Date() })
        .where(eq(workspaces.id, payment.workspaceId));
    }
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
