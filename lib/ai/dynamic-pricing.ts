import { and, desc, eq, gte } from "drizzle-orm";
import { db } from "@/db";
import { orders, orderItems, products } from "@/db/schema.ecommerce";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { aiActivityLog } from "@/db/schema.channels";
import { invalidateWorkspaceCatalogCache } from "@/lib/ai/memory-cache";

export interface PricingSuggestion {
  productId: string;
  productName: string;
  currentPrice: number;
  suggestedPrice: number;
  deltaPercent: number;
  stockQuantity: number;
  recentDemandQty: number;
  reasonBn: string;
  seasonTag: string;
}

function getCurrentSeasonTag(date = new Date()): string {
  const m = date.getMonth() + 1;
  if (m === 11 || m === 12 || m === 1 || m === 2) return "শীতকালীন / ফেস্টিভ সিজন";
  if (m === 3 || m === 4 || m === 5) return "বসন্ত / গ্রীষ্ম ও ঈদ সিজন";
  if (m === 6 || m === 7 || m === 8) return "বর্ষা / মিড-ইয়ার সিজন";
  return "শরৎ / পূজা ও বিয়ের সিজন";
}

/**
 * Analyzes real workspace inventory, last-30-day order demand velocity, and season
 * to propose approval-gated dynamic pricing / offer adjustments.
 * NEVER modifies `products.price` automatically — owner MUST approve first.
 */
export async function generateDynamicPricingProposals(
  workspaceId: string,
  createPendingApprovals = false
): Promise<{
  seasonTag: string;
  suggestions: PricingSuggestion[];
  approvalsCreated: number;
}> {
  const seasonTag = getCurrentSeasonTag();
  const since = new Date(Date.now() - 30 * 86_400_000);

  const [catalog, recentOrders] = await Promise.all([
    db
      .select()
      .from(products)
      .where(and(eq(products.workspaceId, workspaceId), eq(products.isActive, true)))
      .orderBy(desc(products.updatedAt))
      .limit(40),
    db
      .select({ id: orders.id })
      .from(orders)
      .where(and(eq(orders.workspaceId, workspaceId), gte(orders.createdAt, since)))
      .limit(200),
  ]);

  const demandMap = new Map<string, number>();
  if (recentOrders.length > 0) {
    const orderIdSet = new Set(recentOrders.map((o) => o.id));
    const items = await db
      .select({
        orderId: orderItems.orderId,
        productId: orderItems.productId,
        quantity: orderItems.quantity,
      })
      .from(orderItems)
      .limit(1000);
    for (const it of items) {
      if (!it.productId || !orderIdSet.has(it.orderId)) continue;
      demandMap.set(it.productId, (demandMap.get(it.productId) || 0) + it.quantity);
    }
  }

  const suggestions: PricingSuggestion[] = [];
  let approvalsCreated = 0;

  for (const p of catalog) {
    const currentPrice = Number(p.price);
    if (!Number.isFinite(currentPrice) || currentPrice <= 0) continue;
    const demand = demandMap.get(p.id) || 0;

    let suggestedPrice = currentPrice;
    let deltaPercent = 0;
    let reasonBn = "";

    // High demand + scarce stock -> modest +5% margin optimization
    if (demand >= 10 && p.stockQuantity > 0 && p.stockQuantity <= 10) {
      deltaPercent = 5;
      suggestedPrice = Math.round(currentPrice * 1.05);
      reasonBn = `ভাই, "${p.name}"-এর চাহিদা বেশি (৩০ দিনে ${demand} পিস) কিন্তু স্টক কম (${p.stockQuantity} পিস)। ${seasonTag}-এ দাম ৳${currentPrice} থেকে ৳${suggestedPrice} (+5%) করলে ভালো লাভ হবে — করবো কিনা?`;
    }
    // Overstock + very low demand -> gentle -10% clearance offer
    else if (p.stockQuantity >= 50 && demand <= 2) {
      deltaPercent = -10;
      suggestedPrice = Math.max(1, Math.round(currentPrice * 0.9));
      reasonBn = `ভাই, "${p.name}"-এর স্টক বেশি (${p.stockQuantity} পিস) কিন্তু গত ৩০ দিনে বিক্রি কম (${demand} পিস)। ${seasonTag}-এ ৳${currentPrice} থেকে ৳${suggestedPrice} (-10% অফার) দিলে দ্রুত বিক্রি বাড়বে — করবো কিনা?`;
    }
    // Healthy moderate stock & zero sales -> -5% promo nudge
    else if (p.stockQuantity >= 20 && demand === 0) {
      deltaPercent = -5;
      suggestedPrice = Math.max(1, Math.round(currentPrice * 0.95));
      reasonBn = `ভাই, "${p.name}" গত ৩০ দিনে বিক্রি হয়নি (স্টক: ${p.stockQuantity} পিস)। ছোট ৫% ছাড় (৳${currentPrice} → ৳${suggestedPrice}) দিয়ে অফার চালু করলে ভালো রেসপন্স আসবে — করবো কিনা?`;
    }

    if (deltaPercent === 0 || suggestedPrice === currentPrice) continue;

    const s: PricingSuggestion = {
      productId: p.id,
      productName: p.name,
      currentPrice,
      suggestedPrice,
      deltaPercent,
      stockQuantity: p.stockQuantity,
      recentDemandQty: demand,
      reasonBn,
      seasonTag,
    };
    suggestions.push(s);

    if (createPendingApprovals) {
      await db.insert(pendingAiActions).values({
        workspaceId,
        toolName: "dynamic_price_change",
        requestedScope: "products.price.update",
        actionSummary: reasonBn,
        payload: s as unknown as Record<string, unknown>,
        status: "pending",
        expiresAt: new Date(Date.now() + 7 * 86_400_000),
      });
      approvalsCreated++;
    }
  }

  return { seasonTag, suggestions, approvalsCreated };
}

/**
 * Executes an owner-APPROVED `dynamic_price_change` action safely.
 */
export async function applyApprovedPriceChange(
  workspaceId: string,
  actionId: string,
  decidedByUserId: string
): Promise<{ ok: boolean; error?: string; productName?: string; newPrice?: number }> {
  const [action] = await db
    .select()
    .from(pendingAiActions)
    .where(
      and(
        eq(pendingAiActions.id, actionId),
        eq(pendingAiActions.workspaceId, workspaceId),
        eq(pendingAiActions.toolName, "dynamic_price_change"),
        eq(pendingAiActions.status, "pending")
      )
    )
    .limit(1);

  if (!action) return { ok: false, error: "Pending pricing proposal not found or already decided." };
  const payload = action.payload as unknown as PricingSuggestion;
  if (!payload?.productId || !Number.isFinite(Number(payload.suggestedPrice)) || Number(payload.suggestedPrice) <= 0) {
    return { ok: false, error: "Invalid price proposal payload." };
  }

  // Claim atomically
  const claimed = await db
    .update(pendingAiActions)
    .set({ status: "approved", decidedBy: decidedByUserId, decidedAt: new Date() })
    .where(and(eq(pendingAiActions.id, actionId), eq(pendingAiActions.status, "pending")))
    .returning({ id: pendingAiActions.id });
  if (claimed.length === 0) return { ok: false, error: "Proposal already processed." };

  const newPrice = Number(payload.suggestedPrice);
  const [updated] = await db
    .update(products)
    .set({ price: newPrice.toFixed(2), updatedAt: new Date() })
    .where(and(eq(products.id, payload.productId), eq(products.workspaceId, workspaceId)))
    .returning({ name: products.name });

  if (!updated) {
    return { ok: false, error: "Product not found in this workspace." };
  }

  invalidateWorkspaceCatalogCache(workspaceId);
  await db.insert(aiActivityLog).values({
    workspaceId,
    actionLabel: `অনুমোদিত ডায়নামিক দাম আপডেট: ${updated.name} (৳${payload.currentPrice} → ৳${newPrice})`,
    toolName: "dynamic_price_change",
    status: "success",
    detail: payload as unknown as Record<string, unknown>,
  }).catch(() => {});

  return { ok: true, productName: updated.name, newPrice };
}
