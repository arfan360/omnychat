import { and, eq, gt } from "drizzle-orm";
import { db } from "@/db";
import { fraudCheckCache } from "@/db/schema.v4";
import { evaluateOrderRisk } from "@/lib/ecommerce/risk-rules";

export interface CachedFraudScore {
  phone: string;
  totalOrders: number;
  deliveredCount: number;
  returnedCount: number;
  cancelledCount: number;
  riskScore: number;
  riskLevel: "low" | "medium" | "high" | "new";
  cached: boolean;
  source: string;
}

/**
 * Checks `fraud_check_cache` (24h TTL) before recomputing from internal order history.
 * Ready to attach external Pathao/Steadfast/RedX fraud-history endpoints cleanly.
 */
export async function getAggregatedFraudScore(
  workspaceId: string,
  phone: string,
  forceRefresh = false
): Promise<CachedFraudScore> {
  const cleanPhone = phone.trim();
  const now = new Date();

  if (!forceRefresh) {
    const [hit] = await db
      .select()
      .from(fraudCheckCache)
      .where(
        and(
          eq(fraudCheckCache.workspaceId, workspaceId),
          eq(fraudCheckCache.phone, cleanPhone),
          gt(fraudCheckCache.expiresAt, now)
        )
      )
      .limit(1);

    if (hit) {
      const level: CachedFraudScore["riskLevel"] =
        hit.totalOrders === 0
          ? "new"
          : hit.riskScore >= 60
          ? "high"
          : hit.riskScore >= 30
          ? "medium"
          : "low";
      return {
        phone: cleanPhone,
        totalOrders: hit.totalOrders,
        deliveredCount: hit.deliveredCount,
        returnedCount: hit.returnedCount,
        cancelledCount: hit.cancelledCount,
        riskScore: hit.riskScore,
        riskLevel: level,
        cached: true,
        source: "cache_24h",
      };
    }
  }

  const decision = await evaluateOrderRisk(workspaceId, cleanPhone);
  const expiresAt = new Date(Date.now() + 24 * 60 * 60 * 1000);

  await db
    .insert(fraudCheckCache)
    .values({
      workspaceId,
      phone: cleanPhone,
      providerData: { source: "internal_order_history" },
      totalOrders: decision.totalOrders,
      deliveredCount: decision.delivered,
      returnedCount: decision.returned,
      cancelledCount: decision.cancelled,
      riskScore: decision.riskScore,
      expiresAt,
      updatedAt: now,
    })
    .onConflictDoUpdate({
      target: [fraudCheckCache.workspaceId, fraudCheckCache.phone],
      set: {
        providerData: { source: "internal_order_history" },
        totalOrders: decision.totalOrders,
        deliveredCount: decision.delivered,
        returnedCount: decision.returned,
        cancelledCount: decision.cancelled,
        riskScore: decision.riskScore,
        expiresAt,
        updatedAt: now,
      },
    });

  return {
    phone: cleanPhone,
    totalOrders: decision.totalOrders,
    deliveredCount: decision.delivered,
    returnedCount: decision.returned,
    cancelledCount: decision.cancelled,
    riskScore: decision.riskScore,
    riskLevel: decision.riskLevel,
    cached: false,
    source: "internal_order_history",
  };
}
