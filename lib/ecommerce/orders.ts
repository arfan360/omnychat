import crypto from "node:crypto";
import { db } from "@/db";
import { orders, orderItems, products, coupons } from "@/db/schema.ecommerce";
import { and, eq, or, desc, sql, isNull, gt, lt } from "drizzle-orm";
import { getSteadfastDeliveryStatus } from "@/lib/courier/steadfast";
import { getLogisticsCredentials } from "@/lib/courier/workspace-integrations";
import { invalidateWorkspaceCatalogCache } from "@/lib/ai/memory-cache";
import { fireAndForget, notifyWorkspace } from "@/lib/notifications/notify";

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
  internalNotes?: string;
  initialStatus?: "pending" | "on_hold" | "approved" | "flagged";
  /** If true, reject missing/out-of-workspace productId prices instead of trusting caller unitPrice. */
  strictDbPrices?: boolean;
}

function generateOrderNumber(): string {
  // 4 random bytes = 4.29B space, virtually collision-free even across stores
  return `ORD-${crypto.randomBytes(4).toString("hex").toUpperCase()}`;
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
    internalNotes,
    initialStatus = "pending",
    strictDbPrices = true,
  } = params;

  const safeDeliveryFee = Number.isFinite(Number(deliveryFee)) && Number(deliveryFee) >= 0 ? Number(deliveryFee) : 70;

  // 1. Resolve authoritative prices strictly from DB for any referenced productId (prevents LLM/client price tampering)
  const resolvedItems: OrderItemInput[] = [];
  for (const item of items) {
    const qty = Math.max(1, Math.min(999, Math.floor(Number(item.quantity) || 1)));
    if (item.productId) {
      const [prod] = await db
        .select({
          id: products.id,
          name: products.name,
          price: products.price,
          images: products.images,
          stockQuantity: products.stockQuantity,
        })
        .from(products)
        .where(and(eq(products.id, item.productId), eq(products.workspaceId, workspaceId)))
        .limit(1);

      if (!prod) {
        throw new Error(`Product not found in this workspace: ${item.productName}`);
      }
      if (prod.stockQuantity < qty) {
        throw new Error(`স্টকে পর্যাপ্ত "${prod.name}" নেই (বাকি: ${prod.stockQuantity} পিস)।`);
      }

      resolvedItems.push({
        productId: prod.id,
        productName: prod.name,
        productImage: item.productImage || prod.images?.[0] || undefined,
        quantity: qty,
        unitPrice: Number(prod.price),
        size: item.size,
        color: item.color,
      });
    } else {
      if (strictDbPrices && (!Number.isFinite(Number(item.unitPrice)) || Number(item.unitPrice) < 0)) {
        throw new Error(`Invalid unit price for ${item.productName}`);
      }
      resolvedItems.push({
        ...item,
        quantity: qty,
        unitPrice: Math.max(0, Number(item.unitPrice) || 0),
      });
    }
  }

  let subtotal = 0;
  for (const item of resolvedItems) {
    subtotal += item.unitPrice * item.quantity;
  }
  subtotal = Math.round(subtotal * 100) / 100;

  // 2. Validate & apply coupon atomically (fixes free_delivery double-discount + missing limits)
  let discount = 0;
  let finalDeliveryFee = safeDeliveryFee;
  let appliedCoupon: string | null = null;
  let couponError: string | null = null;

  if (couponCode && couponCode.trim()) {
    const cleanCode = couponCode.toUpperCase().trim();
    const now = new Date();
    const [coupon] = await db
      .select()
      .from(coupons)
      .where(
        and(
          eq(coupons.workspaceId, workspaceId),
          eq(coupons.code, cleanCode),
          eq(coupons.isActive, true)
        )
      )
      .limit(1);

    if (!coupon) {
      couponError = "কুপন কোডটি সঠিক নয় বা নিষ্ক্রিয়।";
    } else if (coupon.expiryDate && new Date(coupon.expiryDate) <= now) {
      couponError = "কুপনটির মেয়াদ শেষ হয়ে গেছে।";
    } else if (coupon.usageLimit !== null && coupon.usageCount >= coupon.usageLimit) {
      couponError = "কুপনটির ব্যবহারের সীমা শেষ হয়ে গেছে।";
    } else if (coupon.minOrderAmount && subtotal < Number(coupon.minOrderAmount)) {
      couponError = `এই কুপনের জন্য ন্যূনতম ৳${coupon.minOrderAmount} টাকার অর্ডার প্রয়োজন।`;
    } else {
      // Atomically increment usageCount with limit guard to prevent race conditions
      const [claimed] = await db
        .update(coupons)
        .set({ usageCount: sql`${coupons.usageCount} + 1` })
        .where(
          and(
            eq(coupons.id, coupon.id),
            eq(coupons.workspaceId, workspaceId),
            or(isNull(coupons.usageLimit), lt(coupons.usageCount, coupon.usageLimit ?? 0)),
            or(isNull(coupons.expiryDate), gt(coupons.expiryDate, now))
          )
        )
        .returning({ id: coupons.id });

      if (claimed) {
        if (coupon.discountType === "percentage") {
          discount = (subtotal * Number(coupon.discountValue)) / 100;
          if (coupon.maxDiscountAmount) {
            discount = Math.min(discount, Number(coupon.maxDiscountAmount));
          }
          discount = Math.min(subtotal, Math.round(discount * 100) / 100);
        } else if (coupon.discountType === "fixed") {
          discount = Math.min(subtotal, Math.round(Number(coupon.discountValue) * 100) / 100);
        } else if (coupon.discountType === "free_delivery") {
          // Only waive delivery fee; do NOT also subtract from subtotal (prevents 2x discount!)
          finalDeliveryFee = 0;
          discount = 0;
        }
        appliedCoupon = coupon.code;
      } else {
        couponError = "কুপনটির ব্যবহারের সীমা শেষ হয়ে গেছে।";
      }
    }
  }

  const totalAmount = Math.max(0, Math.round((subtotal - discount + finalDeliveryFee) * 100) / 100);

  // 3. Insert order with collision retry on orderNumber
  let newOrder: typeof orders.$inferSelect | null = null;
  for (let attempt = 0; attempt < 5; attempt++) {
    const orderNumber = generateOrderNumber();
    try {
      const [inserted] = await db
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
          status: initialStatus,
          subtotal: subtotal.toFixed(2),
          discount: discount.toFixed(2),
          couponCode: appliedCoupon,
          deliveryFee: finalDeliveryFee.toFixed(2),
          totalAmount: totalAmount.toFixed(2),
          dueAmount: totalAmount.toFixed(2),
          paymentStatus: "unpaid",
          paymentMethod: "cod",
          customerNotes: customerNotes || null,
          internalNotes: internalNotes || null,
          estimatedDeliveryDate: deliveryCity === "Dhaka" ? "১-২ কার্যদিবস" : "২-৪ কার্যদিবস",
        })
        .returning();
      newOrder = inserted;
      break;
    } catch (err) {
      if (attempt === 4) throw err;
    }
  }

  if (!newOrder) {
    throw new Error("Could not allocate unique order number.");
  }

  // 4. Insert line items & atomically decrement stock (strictly workspace-scoped!)
  let stockChanged = false;
  const insertedItems: Array<typeof orderItems.$inferSelect> = [];
  for (const item of resolvedItems) {
    const itemTotal = Math.round(item.unitPrice * item.quantity * 100) / 100;
    const [oi] = await db
      .insert(orderItems)
      .values({
        orderId: newOrder.id,
        productId: item.productId || null,
        productName: item.productName,
        productImage: item.productImage || null,
        quantity: item.quantity,
        unitPrice: item.unitPrice.toFixed(2),
        totalAmount: itemTotal.toFixed(2),
        size: item.size || null,
        color: item.color || null,
      })
      .returning();
    insertedItems.push(oi);

    if (item.productId) {
      const updated = await db
        .update(products)
        .set({
          stockQuantity: sql`GREATEST(0, ${products.stockQuantity} - ${item.quantity})`,
          updatedAt: new Date(),
        })
        .where(and(eq(products.id, item.productId), eq(products.workspaceId, workspaceId)))
        .returning({ id: products.id });
      if (updated.length > 0) stockChanged = true;
    }
  }

  if (stockChanged) {
    invalidateWorkspaceCatalogCache(workspaceId);
  }

  fireAndForget(
    notifyWorkspace({
      workspaceId,
      type: initialStatus === "on_hold" ? "high_risk_order" : "new_order",
      title:
        initialStatus === "on_hold"
          ? `⚠️ হাই-রিস্ক অর্ডার #${newOrder.orderNumber} (৳${totalAmount})`
          : `🛒 নতুন অর্ডার #${newOrder.orderNumber} (৳${totalAmount})`,
      body: `${customerName} (${customerPhone}) — ${deliveryCity} · ${insertedItems.length}টি পণ্য`,
      linkUrl: "/orders",
      urgent: true,
    })
  );

  return {
    order: { ...newOrder, items: insertedItems },
    orderNumber: newOrder.orderNumber,
    totalAmount,
    subtotal,
    discount,
    deliveryFee: finalDeliveryFee,
    couponApplied: appliedCoupon,
    couponError,
    trackingUrl: `/orders/track/${newOrder.orderNumber}?ws=${workspaceId}`,
  };
}

/**
 * Restores product stock atomically when an order transitions to cancelled/returned.
 */
export async function restockOrderItems(workspaceId: string, orderId: string): Promise<number> {
  const [ord] = await db
    .select({ id: orders.id })
    .from(orders)
    .where(and(eq(orders.id, orderId), eq(orders.workspaceId, workspaceId)))
    .limit(1);
  if (!ord) return 0;

  const items = await db
    .select({ productId: orderItems.productId, quantity: orderItems.quantity })
    .from(orderItems)
    .where(eq(orderItems.orderId, orderId));

  let restored = 0;
  for (const item of items) {
    if (!item.productId || item.quantity <= 0) continue;
    const res = await db
      .update(products)
      .set({
        stockQuantity: sql`${products.stockQuantity} + ${item.quantity}`,
        updatedAt: new Date(),
      })
      .where(and(eq(products.id, item.productId), eq(products.workspaceId, workspaceId)))
      .returning({ id: products.id });
    if (res.length > 0) restored += item.quantity;
  }

  if (restored > 0) {
    invalidateWorkspaceCatalogCache(workspaceId);
  }
  return restored;
}

export async function lookupOrderStatus(workspaceId: string, query: string) {
  const clean = query.trim();
  const digits = clean.replace(/\D/g, "");
  const phoneVariants = new Set<string>([clean]);
  if (digits.length >= 10) {
    const tail10 = digits.slice(-10);
    phoneVariants.add(`0${tail10}`);
    phoneVariants.add(`880${tail10}`);
    phoneVariants.add(`+880${tail10}`);
    phoneVariants.add(digits);
  }
  const phoneConds = Array.from(phoneVariants).map((p) => eq(orders.customerPhone, p));

  const [order] = await db
    .select()
    .from(orders)
    .where(
      and(
        eq(orders.workspaceId, workspaceId),
        or(
          eq(orders.orderNumber, clean.toUpperCase()),
          eq(orders.courierTrackingCode, clean),
          ...phoneConds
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
      if (apiKey && secretKey && !apiKey.includes("placeholder")) {
        const stf = await getSteadfastDeliveryStatus({ apiKey, secretKey }, order.courierTrackingCode);
        if (stf.delivery_status && stf.delivery_status !== "unknown") {
          liveCourierStatus = stf.delivery_status;
          await db
            .update(orders)
            .set({ courierStatus: liveCourierStatus, updatedAt: new Date() })
            .where(and(eq(orders.id, order.id), eq(orders.workspaceId, workspaceId)));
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
