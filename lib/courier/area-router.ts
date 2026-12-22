import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { courierAreaStats } from "@/db/schema.v4";
import { orders } from "@/db/schema.ecommerce";

export interface CourierRecommendation {
  area: string;
  recommendedCourier: "steadfast" | "pathao" | "redx";
  reasonBn: string;
  stats: Array<{
    courier: string;
    total: number;
    delivered: number;
    returned: number;
    successRate: number;
  }>;
}

/**
 * Recommends the best courier (Steadfast / Pathao / RedX) for a delivery area
 * based on real historical delivery success rate in `courier_area_stats`
 * (falling back to workspace `orders` history if stats table has no rows yet).
 */
export async function recommendBestCourierForArea(
  workspaceId: string,
  areaName: string
): Promise<CourierRecommendation> {
  const cleanArea = areaName.trim() || "Dhaka";

  const statRows = await db
    .select()
    .from(courierAreaStats)
    .where(and(eq(courierAreaStats.workspaceId, workspaceId), eq(courierAreaStats.areaName, cleanArea)));

  let stats: CourierRecommendation["stats"] = statRows.map((r) => ({
    courier: r.courierName,
    total: r.totalShipped,
    delivered: r.deliveredCount,
    returned: r.returnedCount,
    successRate: r.totalShipped > 0 ? Math.round((r.deliveredCount / r.totalShipped) * 100) : 0,
  }));

  if (stats.length === 0) {
    // Derive dynamically from workspace orders matching deliveryCity
    const ordRows = await db
      .select({ courierName: orders.courierName, status: orders.status })
      .from(orders)
      .where(and(eq(orders.workspaceId, workspaceId), eq(orders.deliveryCity, cleanArea)));

    const grouped = new Map<string, { total: number; delivered: number; returned: number }>();
    for (const o of ordRows) {
      if (!o.courierName) continue;
      if (o.status !== "delivered" && o.status !== "returned" && o.status !== "cancelled") continue;
      const g = grouped.get(o.courierName) || { total: 0, delivered: 0, returned: 0 };
      g.total++;
      if (o.status === "delivered") g.delivered++;
      else g.returned++;
      grouped.set(o.courierName, g);
    }

    stats = [...grouped.entries()].map(([courier, g]) => ({
      courier,
      total: g.total,
      delivered: g.delivered,
      returned: g.returned,
      successRate: g.total > 0 ? Math.round((g.delivered / g.total) * 100) : 0,
    }));
  }

  stats.sort((a, b) => b.successRate - a.successRate || b.total - a.total);
  const top = stats[0];
  const recommended: "steadfast" | "pathao" | "redx" =
    top?.courier === "pathao" ? "pathao" : top?.courier === "redx" ? "redx" : "steadfast";

  return {
    area: cleanArea,
    recommendedCourier: recommended,
    reasonBn: top
      ? `${cleanArea} এলাকায় ${recommended.toUpperCase()}-এর ডেলিভারি সাকসেস রেট ${top.successRate}% (${top.delivered}/${top.total})`
      : `${cleanArea} এলাকায় পর্যাপ্ত ইতিহাস নেই — ডিফল্ট হিসেবে Steadfast সাজেস্ট করা হলো।`,
    stats,
  };
}
