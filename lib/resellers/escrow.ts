import { and, eq, sql } from "drizzle-orm";
import { db } from "@/db";
import { orders } from "@/db/schema.ecommerce";
import { resellers } from "@/db/schema.v4";
import { resellerEscrowLedger } from "@/db/schema.v5";

/**
 * Reseller Automated Escrow & Commission Settlement Engine.
 * Strict double-entry-style atomic state transitions inside DB transactions:
 *   held     -> released (on delivery confirmation; credits resellers.totalEarnedBdt)
 *   held     -> reversed (on return / cancel; 0 credited)
 *   released -> settled  (on payout with reference; credits resellers.totalPaidBdt)
 */

export async function holdResellerCommissionEscrow(params: {
  workspaceId: string;
  resellerId: string;
  orderId: string;
  note?: string;
}): Promise<{ ok: boolean; entry?: typeof resellerEscrowLedger.$inferSelect; error?: string }> {
  const [reseller] = await db
    .select()
    .from(resellers)
    .where(and(eq(resellers.id, params.resellerId), eq(resellers.workspaceId, params.workspaceId)))
    .limit(1);
  if (!reseller) return { ok: false, error: "রিসেলার পাওয়া যায়নি।" };

  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, params.orderId), eq(orders.workspaceId, params.workspaceId)))
    .limit(1);
  if (!order) return { ok: false, error: "অর্ডার পাওয়া যায়নি।" };

  const orderAmt = Number(order.totalAmount || 0);
  const pct = Number(reseller.commissionPercent || 0);
  const commissionAmt = Math.round(((orderAmt * pct) / 100) * 100) / 100;

  try {
    const [entry] = await db
      .insert(resellerEscrowLedger)
      .values({
        workspaceId: params.workspaceId,
        resellerId: reseller.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        orderAmountBdt: orderAmt.toFixed(2),
        commissionPercent: pct.toFixed(2),
        commissionAmountBdt: commissionAmt.toFixed(2),
        escrowStatus: "held",
        note: params.note || `অর্ডার #${order.orderNumber} কমিশন এসক্রোতে হোল্ড করা হয়েছে।`,
      })
      .returning();
    return { ok: true, entry };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    if (msg.toLowerCase().includes("unique") || msg.toLowerCase().includes("duplicate")) {
      return { ok: false, error: "এই অর্ডারের জন্য ইতিমধ্যে কমিশন এসক্রো এন্ট্রি আছে।" };
    }
    return { ok: false, error: msg };
  }
}

export async function transitionResellerEscrow(params: {
  workspaceId: string;
  escrowId: string;
  action: "release" | "reverse" | "settle";
  payoutReference?: string;
  note?: string;
}): Promise<{ ok: boolean; entry?: typeof resellerEscrowLedger.$inferSelect; error?: string }> {
  return db.transaction(async (tx) => {
    const expectedFrom = params.action === "settle" ? "released" : "held";
    const nextStatus =
      params.action === "release"
        ? "released"
        : params.action === "reverse"
        ? "reversed"
        : "settled";

    const [updated] = await tx
      .update(resellerEscrowLedger)
      .set({
        escrowStatus: nextStatus,
        ...(params.action === "release" ? { releasedAt: new Date() } : {}),
        ...(params.action === "settle"
          ? { settledAt: new Date(), payoutReference: params.payoutReference?.trim() || "MANUAL-PAYOUT" }
          : {}),
        ...(params.note ? { note: params.note } : {}),
        updatedAt: new Date(),
      })
      .where(
        and(
          eq(resellerEscrowLedger.id, params.escrowId),
          eq(resellerEscrowLedger.workspaceId, params.workspaceId),
          eq(resellerEscrowLedger.escrowStatus, expectedFrom)
        )
      )
      .returning();

    if (!updated) {
      return {
        ok: false,
        error: `এসক্রো এন্ট্রি পাওয়া যায়নি অথবা এটি '${expectedFrom}' অবস্থায় নেই।`,
      };
    }

    const amtStr = String(updated.commissionAmountBdt);
    if (params.action === "release") {
      await tx
        .update(resellers)
        .set({ totalEarnedBdt: sql`${resellers.totalEarnedBdt} + ${amtStr}::numeric` })
        .where(and(eq(resellers.id, updated.resellerId), eq(resellers.workspaceId, params.workspaceId)));
    } else if (params.action === "settle") {
      await tx
        .update(resellers)
        .set({ totalPaidBdt: sql`${resellers.totalPaidBdt} + ${amtStr}::numeric` })
        .where(and(eq(resellers.id, updated.resellerId), eq(resellers.workspaceId, params.workspaceId)));
    }

    return { ok: true, entry: updated };
  });
}
