import { getSession } from "@/lib/auth/session";
import { redirect } from "next/navigation";
import { db } from "@/db";
import { orders, orderItems } from "@/db/schema.ecommerce";
import { getActiveWorkspaceContext } from "@/lib/auth/tenant";
import { eq, desc, inArray } from "drizzle-orm";
import OrdersClient from "./OrdersClient";
import CourierIntegrationsCard from "./CourierIntegrationsCard";
import GrowthControlsCard from "./GrowthControlsCard";
import FraudCheckerCard from "./FraudCheckerCard";
import CouponsManagerCard from "./CouponsManagerCard";

export default async function OrdersPage() {
  const session = await getSession();
  if (!session) redirect("/login");

  const context = await getActiveWorkspaceContext(session.userId);
  if (!context) redirect("/login");

  const wsId = context.activeWorkspace.id;

  const orderRows = await db
    .select()
    .from(orders)
    .where(eq(orders.workspaceId, wsId))
    .orderBy(desc(orders.createdAt))
    .limit(100);

  const orderIds = orderRows.map((o) => o.id);
  const allItems =
    orderIds.length > 0
      ? await db.select().from(orderItems).where(inArray(orderItems.orderId, orderIds))
      : [];

  const formattedOrders = orderRows.map((ord) => ({
    id: ord.id,
    orderNumber: ord.orderNumber,
    channelType: ord.channelType,
    customerName: ord.customerName,
    customerPhone: ord.customerPhone,
    deliveryAddress: ord.deliveryAddress,
    deliveryCity: ord.deliveryCity,
    status: ord.status,
    subtotal: ord.subtotal,
    discount: ord.discount,
    deliveryFee: ord.deliveryFee,
    totalAmount: ord.totalAmount,
    paymentStatus: ord.paymentStatus,
    paymentMethod: ord.paymentMethod,
    courierName: ord.courierName,
    courierTrackingCode: ord.courierTrackingCode,
    courierStatus: ord.courierStatus,
    estimatedDeliveryDate: ord.estimatedDeliveryDate,
    customerNotes: ord.customerNotes,
    internalNotes: ord.internalNotes,
    createdAt: ord.createdAt.toISOString(),
    items: allItems
      .filter((item) => item.orderId === ord.id)
      .map((it) => ({
        id: it.id,
        productName: it.productName,
        quantity: it.quantity,
        unitPrice: it.unitPrice,
        totalAmount: it.totalAmount,
        size: it.size,
        color: it.color,
      })),
  }));

  return (
    <div className="p-4 md:p-8 max-w-7xl mx-auto space-y-6">
      <div>
        <h1 className="text-xl md:text-2xl font-bold text-neutral-900 dark:text-neutral-100 flex items-center gap-2">
          <span>📦</span>
          <span>Order Management System (অর্ডার ম্যানেজমেন্ট ও কুরিয়ার)</span>
        </h1>
        <p className="text-xs md:text-sm text-neutral-500 dark:text-neutral-400 mt-1">
          চ্যাট, প্রোডাক্ট পেজ বা টিমের ম্যানুয়াল এন্ট্রি থেকে আসা সকল অর্ডার, পাইপলাইন স্ট্যাটাস এবং ১-ক্লিক কুরিয়ার বুকিং হাব।
        </p>
      </div>

      <div className="space-y-2.5">
        <FraudCheckerCard />
        <CouponsManagerCard />
        <GrowthControlsCard />
        <CourierIntegrationsCard />
      </div>

      <OrdersClient initialOrders={formattedOrders} workspaceId={wsId} />
    </div>
  );
}
