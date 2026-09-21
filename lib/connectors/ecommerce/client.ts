import { db } from "@/db";
import { connectedApps } from "@/db/schema.connected-apps";
import { eq } from "drizzle-orm";
import { decryptSecret } from "@/lib/security/encryption";
import { executeTool, type ToolContext } from "@/lib/ai/tools/registry";

async function getCredentials(connectedAppId: string) {
  const [app] = await db
    .select({
      baseUrl: connectedApps.baseUrl,
      encryptedCredentials: connectedApps.encryptedCredentials,
      credentialsIv: connectedApps.credentialsIv,
      credentialsTag: connectedApps.credentialsTag,
    })
    .from(connectedApps)
    .where(eq(connectedApps.id, connectedAppId))
    .limit(1);

  if (!app?.encryptedCredentials || !app.credentialsIv || !app.credentialsTag) {
    throw new Error(
      "E-commerce connection has no stored credentials. Complete setup under " +
        "Connected Apps → E-commerce before enabling this tool."
    );
  }
  if (!app.baseUrl) throw new Error("E-commerce connection is missing a base URL.");

  const apiKey = decryptSecret({
    ciphertext: app.encryptedCredentials,
    iv: app.credentialsIv,
    tag: app.credentialsTag,
  });

  return { baseUrl: app.baseUrl, apiKey };
}

async function callEcommerceApi<T>(connectedAppId: string, path: string, init?: RequestInit): Promise<T> {
  const { baseUrl, apiKey } = await getCredentials(connectedAppId);
  const response = await fetch(`${baseUrl.replace(/\/$/, "")}${path}`, {
    ...init,
    headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}`, ...(init?.headers ?? {}) },
  });
  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`E-commerce API request failed (${response.status}): ${body || response.statusText}`);
  }
  return response.json() as Promise<T>;
}

export interface ProductLookupResult {
  id: string; name: string; price: number; currency: string; inStock: boolean; stockQuantity?: number;
}

/** products.read + inventory.read */
export async function lookupProduct(
  ctx: ToolContext, connectedAppId: string, query: { productId?: string; productName?: string }
) {
  return executeTool<ProductLookupResult>(ctx, {
    connectedAppId,
    toolName: "ecommerce.lookup_product",
    requiredScope: "products.read",
    actionSummary: `Looked up product ${query.productId ?? query.productName}`,
    payload: query,
    run: () =>
      callEcommerceApi<ProductLookupResult>(
        connectedAppId,
        query.productId
          ? `/api/products/${encodeURIComponent(query.productId)}`
          : `/api/products/search?q=${encodeURIComponent(query.productName ?? "")}`
      ),
  });
}

export interface OrderLookupResult {
  id: string; status: string; total: number; currency: string;
  items: Array<{ productId: string; name: string; quantity: number }>;
  estimatedDelivery?: string;
}

/** orders.read */
export async function lookupOrder(ctx: ToolContext, connectedAppId: string, orderId: string) {
  return executeTool<OrderLookupResult>(ctx, {
    connectedAppId,
    toolName: "ecommerce.lookup_order",
    requiredScope: "orders.read",
    actionSummary: `Looked up order ${orderId}`,
    payload: { orderId },
    run: () => callEcommerceApi<OrderLookupResult>(connectedAppId, `/api/orders/${encodeURIComponent(orderId)}`),
  });
}

export interface SalesSummaryResult {
  period: "today" | "this_month"; totalSales: number; currency: string; orderCount: number;
}

/** sales.read */
export async function getSalesSummary(ctx: ToolContext, connectedAppId: string, period: "today" | "this_month") {
  return executeTool<SalesSummaryResult>(ctx, {
    connectedAppId,
    toolName: "ecommerce.sales_summary",
    requiredScope: "sales.read",
    actionSummary: `Retrieved ${period === "today" ? "today's" : "this month's"} sales summary`,
    payload: { period },
    run: () => callEcommerceApi<SalesSummaryResult>(connectedAppId, `/api/sales/summary?period=${period}`),
  });
}

/** orders.create — a write action; flip connected_app_permissions.requiresApproval to gate it. */
export async function createOrder(
  ctx: ToolContext, connectedAppId: string,
  order: { customerId: string; items: Array<{ productId: string; quantity: number }> }
) {
  return executeTool(ctx, {
    connectedAppId,
    toolName: "ecommerce.create_order",
    requiredScope: "orders.create",
    actionSummary: `Created order for customer ${order.customerId}`,
    payload: order,
    run: () => callEcommerceApi(connectedAppId, "/api/orders", { method: "POST", body: JSON.stringify(order) }),
  });
}
