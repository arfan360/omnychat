import crypto from "node:crypto";
import { db } from "@/db";
import { orders, orderItems, products, coupons } from "@/db/schema.ecommerce";
import { and, eq, or, desc } from "drizzle-orm";
import { getSteadfastDeliveryStatus } from "@/lib/courier/steadfast";
import { getLogisticsCredentials } from "@/lib/courier/workspace-integrations";
import { invalidateWorkspaceCatalogCache } from "@/lib/ai/memory-cache";

export interface OrderItemInput {
  productId?: string;
  productName: string;
  productImage?: string;
  quantity: number;
  unitPrice: number;
  size?: string;
  color?: string;
}

export interface CreateOrderParams {
  workspaceId: string;
  conversationId?: string;
  contactId?: string;
  channelType?: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryCity?: string;
  items: OrderItemInput[];
  couponCode?: string;
  deliveryFee?: number;
  customerNotes?: string;
}

export async function createDirectOrder(params: CreateOrderParams) {
  const {
    workspaceId,
    conversationId,
    contactId,
    channelType = "facebook",
    customerName,
    customerPhone,
    deliveryAddress,
    deliveryCity = "Dhaka",
    items,
    couponCode,
    deliveryFee = 70,
    customerNotes,
  } = params;

  let subtotal = 0;
  for (const item of items) {
    subtotal += Number(item.unitPrice) * Number(item.quantity);
  }

  let discount = 0;
  let appliedCoupon: string | null = null;

  if (couponCode) {
    const [coupon] = await db
      .select()
      .from(coupons)
      .where(
        and(
          eq(coupons.workspaceId, workspaceId),
          eq(coupons.code, couponCode.toUpperCase().trim()),
          eq(coupons.isActive, true)
        )
      )
      .limit(1);

    if (coupon) {
      if (coupon.discountType === "percentage") {
        discount = (subtotal * Number(coupon.discountValue)) / 100;
        if (coupon.maxDiscountAmount) {
          discount = Math.min(discount, Number(coupon.maxDiscountAmount));
        }
      } else if (coupon.discountType === "fixed") {
        discount = Number(coupon.discountValue);
      } else if (coupon.discountType === "free_delivery") {
        discount = deliveryFee;
      }
      appliedCoupon = coupon.code;

      await db
        .update(coupons)
        .set({ usageCount: coupon.usageCount + 1 })
        .where(eq(coupons.id, coupon.id));
    }
  }

  const finalDeliveryFee = appliedCoupon && discount === deliveryFee ? 0 : deliveryFee;
  const totalAmount = Math.max(0, subtotal - discount + finalDeliveryFee);

  // Generate unique order number (e.g. ORD-83742) using crypto randomness
  const randomSuffix = crypto.randomInt(10000, 99999);
  const orderNumber = `ORD-${randomSuffix}`;

  const [newOrder] = await db
    .insert(orders)
    .values({
      workspaceId,
      orderNumber,
      conversationId: conversationId || null,
      contactId: contactId || null,
      channelType,
      customerName,
      customerPhone,
      deliveryAddress,
      deliveryCity,
      status: "pending",
      subtotal: subtotal.toString(),
      discount: discount.toString(),
      couponCode: appliedCoupon,
      deliveryFee: finalDeliveryFee.toString(),
      totalAmount: totalAmount.toString(),
      dueAmount: totalAmount.toString(),
      paymentStatus: "unpaid",
      paymentMethod: "cod",
      customerNotes: customerNotes || null,
      estimatedDeliveryDate: "২-৩ কার্যদিবস",
    })
    .returning();

  // Insert items & decrease product stock
  let stockChanged = false;
  for (const item of items) {
    const itemTotal = Number(item.unitPrice) * Number(item.quantity);
    await db.insert(orderItems).values({
      orderId: newOrder.id,
      productId: item.productId || null,
      productName: item.productName,
      productImage: item.productImage || null,
      quantity: item.quantity,
      unitPrice: item.unitPrice.toString(),
      totalAmount: itemTotal.toString(),
      size: item.size || null,
      color: item.color || null,
    });

    if (item.productId) {
      const [prod] = await db
        .select({ stock: products.stockQuantity })
        .from(products)
        .where(eq(products.id, item.productId))
        .limit(1);

      if (prod) {
        await db
          .update(products)
          .set({ stockQuantity: Math.max(0, prod.stock - item.quantity) })
          .where(eq(products.id, item.productId));
        stockChanged = true;
      }
    }
  }

  if (stockChanged) {
    invalidateWorkspaceCatalogCache(workspaceId);
  }

  return {
    order: newOrder,
    orderNumber: newOrder.orderNumber,
    totalAmount,
    subtotal,
    discount,
    deliveryFee: finalDeliveryFee,
    trackingUrl: `/orders/track/${newOrder.orderNumber}`,
  };
}

export async function lookupOrderStatus(workspaceId: string, query: string) {
  const clean = query.trim();

  const [order] = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.workspaceId, workspaceId),
        or(
          eq(orders.orderNumber, clean),
          eq(orders.customerPhone, clean),
          eq(orders.courierTrackingCode, clean)
        )
      )
    )
    .orderBy(desc(orders.createdAt))
    .limit(1);

  if (!order) return null;

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));

  let liveCourierStatus = order.courierStatus;
  if (order.courierTrackingCode && order.courierName === "steadfast") {
    try {
      const saved = await getLogisticsCredentials<{ apiKey?: string; secretKey?: string }>(
        workspaceId,
        "courier_steadfast"
      );
      const apiKey = saved?.apiKey?.trim() || process.env.STEADFAST_API_KEY?.trim() || "";
      const secretKey = saved?.secretKey?.trim() || process.env.STEADFAST_SECRET_KEY?.trim() || "";
      if (apiKey && secretKey) {
        const stf = await getSteadfastDeliveryStatus({ apiKey, secretKey }, order.courierTrackingCode);
        if (stf.delivery_status) {
          liveCourierStatus = stf.delivery_status;
        }
      }
    } catch {
      // keep existing status
    }
  }

  return {
    order,
    items,
    liveCourierStatus,
  };
}
