import { and, eq } from "drizzle-orm";
import { db } from "@/db";
import { orders, orderItems } from "@/db/schema.ecommerce";
import { pendingAiActions } from "@/db/schema.connected-apps";
import { aiActivityLog } from "@/db/schema.channels";
import { recommendBestCourierForArea } from "@/lib/courier/area-router";

export interface FulfillmentDispatchPayload {
  orderId: string;
  orderNumber: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryCity: string;
  recommendedCourier: "steadfast" | "pathao" | "redx";
  reasonBn: string;
  pickingManifest: Array<{ productName: string; quantity: number; size?: string | null; color?: string | null }>;
  packingInstruction: string;
}

/**
 * Prepares an approval-gated Picking, Packing & 3PL Logistics Dispatch request.
 * NEVER sends to warehouse/3PL automatically without explicit owner approval.
 */
export async function queueFulfillmentApproval(
  workspaceId: string,
  orderId: string
): Promise<{ ok: boolean; actionId?: string; payload?: FulfillmentDispatchPayload; error?: string }> {
  const [order] = await db
    .select()
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.workspaceId, workspaceId)))
    .limit(1);

  if (!order) return { ok: false, error: "Order not found." };
  if (order.status === "cancelled" || order.status === "delivered" || order.status === "returned") {
    return { ok: false, error: `Cannot fulfill order in status '${order.status}'.` };
  }

  const [items, rec] = await Promise.all([
    db
      .select({
        productName: orderItems.productName,
        quantity: orderItems.quantity,
        size: orderItems.size,
        color: orderItems.color,
      })
      .from(orderItems)
      .where(eq(orderItems.orderId, order.id)),
    recommendBestCourierForArea(workspaceId, order.deliveryCity),
  ]);

  const packingInstruction =
    `প্যাকিং নির্দেশনা #${order.orderNumber}: ` +
    `${items.map((i) => `${i.productName} × ${i.quantity}${i.size ? ` (${i.size})` : ""}`).join(", ") || "সাধারণ অর্ডার"} | ` +
    `COD: ৳${order.totalAmount} | কুরিয়ার: ${rec.recommendedCourier.toUpperCase()}`;

  const payload: FulfillmentDispatchPayload = {
    orderId: order.id,
    orderNumber: order.orderNumber,
    customerName: order.customerName,
    customerPhone: order.customerPhone,
    deliveryAddress: order.deliveryAddress,
    deliveryCity: order.deliveryCity,
    recommendedCourier: rec.recommendedCourier,
    reasonBn: rec.reasonBn,
    pickingManifest: items,
    packingInstruction,
  };

  const summary =
    `ভাই, অর্ডার #${order.orderNumber} (${order.customerName}, ৳${order.totalAmount}) পিকিং/প্যাকেজিং শেষে ${rec.recommendedCourier.toUpperCase()} 3PL-এ পাঠানোর জন্য প্রস্তুত। অনুমতি দেবেন?`;

  const [created] = await db
    .insert(pendingAiActions)
    .values({
      workspaceId,
      conversationId: order.conversationId,
      toolName: "auto_fulfillment_dispatch",
      requestedScope: "fulfillment.3pl.dispatch",
      actionSummary: summary,
      payload: payload as unknown as Record<string, unknown>,
      status: "pending",
      expiresAt: new Date(Date.now() + 7 * 86_400_000),
    })
    .returning({ id: pendingAiActions.id });

  return { ok: true, actionId: created?.id, payload };
}

/**
 * Executes an owner-APPROVED 3PL Picking/Packing dispatch request.
 * Moves order to `ready_to_ship` and records the approved picking manifest cleanly
 * (ready to hand off directly to Steadfast/Pathao/RedX booking or custom 3PL webhook).
 */
export async function executeApprovedFulfillment(
  workspaceId: string,
  actionId: string,
  decidedByUserId: string
): Promise<{ ok: boolean; error?: string; orderNumber?: string; courier?: string }> {
  const [action] = await db
    .select()
    .from(pendingAiActions)
    .where(
      and(
        eq(pendingAiActions.id, actionId),
        eq(pendingAiActions.workspaceId, workspaceId),
        eq(pendingAiActions.toolName, "auto_fulfillment_dispatch"),
        eq(pendingAiActions.status, "pending")
      )
    )
    .limit(1);

  if (!action) return { ok: false, error: "Pending fulfillment request not found or already decided." };
  const payload = action.payload as unknown as FulfillmentDispatchPayload;

  const claimed = await db
    .update(pendingAiActions)
    .set({ status: "approved", decidedBy: decidedByUserId, decidedAt: new Date() })
    .where(and(eq(pendingAiActions.id, actionId), eq(pendingAiActions.status, "pending")))
    .returning({ id: pendingAiActions.id });
  if (claimed.length === 0) return { ok: false, error: "Already processed." };

  await db
    .update(orders)
    .set({
      status: "ready_to_ship",
      courierName: payload.recommendedCourier,
      internalNotes: `[3PL APPROVED] ${payload.packingInstruction}`,
      updatedAt: new Date(),
    })
    .where(and(eq(orders.id, payload.orderId), eq(orders.workspaceId, workspaceId)));

  await db.insert(aiActivityLog).values({
    workspaceId,
    conversationId: action.conversationId,
    actionLabel: `3PL ফুলফিলমেন্ট অনুমোদিত ও পিকিং নির্দেশনা পাঠানো: #${payload.orderNumber} (${payload.recommendedCourier.toUpperCase()})`,
    toolName: "auto_fulfillment_dispatch",
    status: "success",
    detail: payload as unknown as Record<string, unknown>,
  }).catch(() => {});

  return {
    ok: true,
    orderNumber: payload.orderNumber,
    courier: payload.recommendedCourier,
  };
}
