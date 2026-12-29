import { and, count, desc, eq, sql } from "drizzle-orm";
import { orders, products } from "@/db/schema.ecommerce";
import { conversations } from "@/db/schema.channels";
import { agentTasks } from "@/db/schema.agent";
import { withTenantContext } from "@/lib/db/rls-context";

/**
 * Builds a compact, strictly tenant-scoped live snapshot of the workspace's
 * business state (orders, revenue, products, open chats, pending approvals).
 * Injected into `/api/assistant/command` and `/api/assistant/voice-turn` so the
 * personal AI assistant ("AI ভাই") can answer order/product/business questions
 * accurately in real time with ZERO hallucination.
 */
export async function buildWorkspaceBusinessSnapshot(
  workspaceId: string,
  workspaceName: string,
  locale: "bn" | "en"
): Promise<string> {
  try {
    const data = await withTenantContext(workspaceId, async (tx) => {
      // Run sequentially inside a single PgBouncer transaction to avoid `tx` deadlocks/queue stalls
      const orderStats = await tx
        .select({
          total: count(),
          revenue: sql<string>`coalesce(sum(${orders.totalAmount}), 0)::text`,
        })
        .from(orders)
        .where(eq(orders.workspaceId, workspaceId));
      const pendingOrderStats = await tx
        .select({ total: count() })
        .from(orders)
        .where(and(eq(orders.workspaceId, workspaceId), eq(orders.status, "pending")));
      const recentOrders = await tx
        .select({
          orderNumber: orders.orderNumber,
          customerName: orders.customerName,
          status: orders.status,
          totalAmount: orders.totalAmount,
        })
        .from(orders)
        .where(eq(orders.workspaceId, workspaceId))
        .orderBy(desc(orders.createdAt))
        .limit(5);
      const topProducts = await tx
        .select({
          name: products.name,
          price: products.price,
          stockQuantity: products.stockQuantity,
        })
        .from(products)
        .where(and(eq(products.workspaceId, workspaceId), eq(products.isActive, true)))
        .orderBy(desc(products.updatedAt))
        .limit(12);
      const prodCount = await tx
        .select({ total: count() })
        .from(products)
        .where(and(eq(products.workspaceId, workspaceId), eq(products.isActive, true)));
      const convCount = await tx
        .select({ total: count() })
        .from(conversations)
        .where(and(eq(conversations.workspaceId, workspaceId), eq(conversations.status, "open")));
      const pendingTaskCount = await tx
        .select({ total: count() })
        .from(agentTasks)
        .where(
          and(eq(agentTasks.workspaceId, workspaceId), eq(agentTasks.status, "pending_approval"))
        );

      return {
        totalOrders: Number(orderStats[0]?.total ?? 0),
        totalRevenue: orderStats[0]?.revenue ?? "0",
        pendingOrders: Number(pendingOrderStats[0]?.total ?? 0),
        recentOrders,
        topProducts,
        totalProducts: Number(prodCount[0]?.total ?? 0),
        openConversations: Number(convCount[0]?.total ?? 0),
        pendingApprovals: Number(pendingTaskCount[0]?.total ?? 0),
      };
    });

    const recentOrdersText =
      data.recentOrders.length > 0
        ? data.recentOrders
            .map((o) => `  • #${o.orderNumber} — ${o.customerName} | ৳${o.totalAmount} | ${o.status}`)
            .join("\n")
        : locale === "bn"
          ? "  • এখনো কোনো অর্ডার নেই"
          : "  • No orders yet";

    const productsText =
      data.topProducts.length > 0
        ? data.topProducts
            .map((p) => `  • ${p.name}: ৳${p.price} (স্টক: ${p.stockQuantity})`)
            .join("\n")
        : locale === "bn"
          ? "  • এখনো কোনো পণ্য যোগ করা হয়নি"
          : "  • No active products yet";

    if (locale === "bn") {
      return [
        `[লাইভ বিজনেস স্ন্যাপশট — ${workspaceName}]`,
        `- মোট অর্ডার: ${data.totalOrders}টি (পেন্ডিং: ${data.pendingOrders}টি) | মোট বিক্রি: ৳${data.totalRevenue}`,
        `- সক্রিয় পণ্য: ${data.totalProducts}টি | ওপেন চ্যাট: ${data.openConversations}টি | অনুমোদনের অপেক্ষায় টাস্ক: ${data.pendingApprovals}টি`,
        `সাম্প্রতিক অর্ডারসমূহ:\n${recentOrdersText}`,
        `প্রধান পণ্য তালিকা:\n${productsText}`,
        `(অর্ডার তৈরি/আপডেট করতে চাইলে ইউজারকে Command Agent পাতায় গিয়ে নিশ্চিত করতে বা বিস্তারিত দিতে বলুন — ভুয়া অর্ডার তৈরি হয়েছে দাবি করবেন না।)`,
      ].join("\n");
    }

    return [
      `[Live Business Snapshot — ${workspaceName}]`,
      `- Total orders: ${data.totalOrders} (pending: ${data.pendingOrders}) | Revenue: ৳${data.totalRevenue}`,
      `- Active products: ${data.totalProducts} | Open chats: ${data.openConversations} | Pending approval tasks: ${data.pendingApprovals}`,
      `Recent orders:\n${recentOrdersText}`,
      `Top products:\n${productsText}`,
      `(To mutate/create orders directly, guide the user to Command Agent — never claim an order mutation ran here.)`,
    ].join("\n");
  } catch {
    return "";
  }
}
