import { db } from "@/db";
import { orders, orderItems } from "@/db/schema.ecommerce";
import { workspaces } from "@/db/schema.core";
import { and, eq } from "drizzle-orm";
import { notFound } from "next/navigation";
import { z } from "zod";

export default async function OrderTrackPage({
  params,
  searchParams,
}: {
  params: Promise<{ orderNumber: string }>;
  searchParams: Promise<{ ws?: string }>;
}) {
  const { orderNumber } = await params;
  const { ws: wsParam } = await searchParams;
  const validWsId = wsParam && z.string().uuid().safeParse(wsParam).success ? wsParam : null;

  const [order] = await db
    .select()
    .from(orders)
    .where(
      validWsId
        ? and(eq(orders.orderNumber, orderNumber.toUpperCase().trim()), eq(orders.workspaceId, validWsId))
        : eq(orders.orderNumber, orderNumber.toUpperCase().trim())
    )
    .limit(1);

  if (!order) notFound();

  const [ws] = await db
    .select({ name: workspaces.name })
    .from(workspaces)
    .where(eq(workspaces.id, order.workspaceId))
    .limit(1);

  const items = await db
    .select()
    .from(orderItems)
    .where(eq(orderItems.orderId, order.id));

  // Determine timeline progress
  const stages = [
    { id: "pending", label: "অর্ডার গ্রহণ", desc: "অর্ডারটি গ্রহণ করা হয়েছে" },
    { id: "approved", label: "অনুমোদিত", desc: "অর্ডারটি নিশ্চিত করা হয়েছে" },
    { id: "processing", label: "প্যাকিং চলছে", desc: "পার্সেল প্রস্তুত করা হচ্ছে" },
    { id: "in_transit", label: "কুরিয়ারে ট্রানজিটে", desc: "কুরিয়ারের মাধ্যমে গন্তব্যে যাচ্ছে" },
    { id: "delivered", label: "ডেলিভার্ড", desc: "সফলভাবে হস্তান্তর সম্পন্ন" },
  ];

  const isTerminalNegative =
    order.status === "cancelled" || order.status === "returned" || order.status === "flagged";
  const statusBannerMap: Record<string, { label: string; desc: string; tone: string }> = {
    on_hold: {
      label: "অন-হোল্ড (অ্যাডভান্স/ভেরিফিকেশন বাকি)",
      desc: "অর্ডারটি যাচাই বা অ্যাডভান্স পেমেন্টের অপেক্ষায় আছে।",
      tone: "bg-amber-50 dark:bg-amber-950/30 border-amber-200 dark:border-amber-800 text-amber-800 dark:text-amber-300",
    },
    flagged: {
      label: "যাচাইয়ের অপেক্ষায় (Flagged)",
      desc: "আমাদের টিম নিরাপত্তা যাচাইয়ের পর অর্ডারটি নিশ্চিত করবে।",
      tone: "bg-orange-50 dark:bg-orange-950/30 border-orange-200 dark:border-orange-800 text-orange-800 dark:text-orange-300",
    },
    cancelled: {
      label: "অর্ডারটি বাতিল করা হয়েছে",
      desc: order.cancelReason || "বিস্তারিত জানতে আমাদের সাথে যোগাযোগ করুন।",
      tone: "bg-rose-50 dark:bg-rose-950/30 border-rose-200 dark:border-rose-800 text-rose-800 dark:text-rose-300",
    },
    returned: {
      label: "পার্সেলটি রিটার্ন হয়েছে",
      desc: "কোনো প্রশ্ন থাকলে আমাদের পেজে মেসেজ দিন।",
      tone: "bg-neutral-100 dark:bg-neutral-800 border-neutral-300 dark:border-neutral-700 text-neutral-800 dark:text-neutral-200",
    },
  };
  const statusBanner = statusBannerMap[order.status] || null;

  const currentStageIndex =
    order.status === "delivered"
      ? 4
      : order.status === "in_transit"
      ? 3
      : order.status === "processing" || order.status === "ready_to_ship"
      ? 2
      : order.status === "approved"
      ? 1
      : 0;

  const paymentLabelMap: Record<string, string> = {
    paid: "পরিশোধিত",
    collected: "পেমেন্ট সংগ্রহ সম্পন্ন",
    partial: "আংশিক অ্যাডভান্স পরিশোধিত",
    due: "পেমেন্ট বাকি",
    refunded: "রিফান্ড সম্পন্ন",
    unpaid: "ক্যাশ অন ডেলিভারি / বাকি",
    pending: "যাচাইয়ের অপেক্ষায়",
  };
  const paymentLabel = paymentLabelMap[order.paymentStatus] || "ক্যাশ অন ডেলিভারি";

  return (
    <div className="min-h-screen bg-neutral-50 dark:bg-neutral-950 py-8 px-4 sm:px-6">
      <div className="max-w-2xl mx-auto space-y-6">
        {/* Brand Header */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-6 shadow-xs text-center space-y-2">
          <span className="text-4xl">🛍️</span>
          <h1 className="text-xl font-bold text-neutral-900 dark:text-neutral-100">
            {ws?.name || "Omnichat Store"}
          </h1>
          <p className="text-xs text-neutral-500 dark:text-neutral-400">
            অর্ডার ট্র্যাকিং ও অনলাইন ডিজিটাল ইনভয়েস
          </p>
          <div className="inline-flex items-center gap-2 px-3 py-1 bg-neutral-100 dark:bg-neutral-800 rounded-full text-xs font-mono font-bold text-neutral-700 dark:text-neutral-300 mt-2">
            <span>অর্ডার নম্বর:</span>
            <span>{order.orderNumber}</span>
          </div>
        </div>

        {/* Live Timeline Tracker */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-6 shadow-xs space-y-6">
          <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
            <div>
              <h2 className="text-sm font-bold text-neutral-900 dark:text-neutral-100">
                ডেলিভারি ট্র্যাকিং স্ট্যাটাস
              </h2>
              <p className="text-[11px] text-neutral-400 mt-0.5">
                সম্ভাব্য ডেলিভারি: {order.estimatedDeliveryDate || "২-৩ কার্যদিবস"}
              </p>
            </div>
            {order.courierTrackingCode && (
              <div className="text-right">
                <span className="text-[10px] text-neutral-400 block">কুরিয়ার ট্র্যাকিং কোড</span>
                <span className="text-xs font-bold font-mono text-purple-600 dark:text-purple-400">
                  {order.courierTrackingCode}
                </span>
              </div>
            )}
          </div>

          {/* Special status banner */}
          {statusBanner && (
            <div className={`rounded-2xl border p-3.5 text-xs ${statusBanner.tone}`}>
              <p className="font-bold">{statusBanner.label}</p>
              <p className="mt-0.5 opacity-90">{statusBanner.desc}</p>
            </div>
          )}

          {/* Stepper */}
          {!isTerminalNegative && (
          <div className="relative pl-6 sm:pl-8 space-y-6 before:absolute before:left-2.5 sm:before:left-3.5 before:top-2 before:bottom-2 before:w-0.5 before:bg-neutral-200 dark:before:bg-neutral-800">
            {stages.map((st, idx) => {
              const isPassed = idx <= currentStageIndex;
              const isCurrent = idx === currentStageIndex;

              return (
                <div key={st.id} className="relative flex items-start gap-4">
                  <div
                    className={`absolute -left-6 sm:-left-8 top-0.5 w-6 h-6 rounded-full flex items-center justify-center text-xs font-bold transition ${
                      isCurrent
                        ? "bg-blue-600 text-white ring-4 ring-blue-100 dark:ring-blue-950/60"
                        : isPassed
                        ? "bg-emerald-600 text-white"
                        : "bg-neutral-200 dark:bg-neutral-800 text-neutral-400"
                    }`}
                  >
                    {isPassed ? "✓" : idx + 1}
                  </div>
                  <div>
                    <p
                      className={`text-xs font-bold ${
                        isCurrent
                          ? "text-blue-600 dark:text-blue-400 text-sm"
                          : isPassed
                          ? "text-neutral-900 dark:text-neutral-100"
                          : "text-neutral-400"
                      }`}
                    >
                      {st.label}
                    </p>
                    <p className="text-[11px] text-neutral-400 mt-0.5">{st.desc}</p>
                  </div>
                </div>
              );
            })}
          </div>
          )}
        </div>

        {/* Order Items & Bill Breakdown */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-6 shadow-xs space-y-4">
          <h3 className="text-xs font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-wider">
            পণ্য বিবরণী
          </h3>

          <div className="divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
            {items.map((it, idx) => (
              <div key={idx} className="py-3 flex items-center justify-between">
                <div>
                  <p className="font-semibold text-neutral-900 dark:text-neutral-100">{it.productName}</p>
                  <p className="text-neutral-400 text-[11px]">পরিমাণ: {it.quantity} × ৳{it.unitPrice}</p>
                </div>
                <span className="font-bold text-neutral-900 dark:text-neutral-100">৳{it.totalAmount}</span>
              </div>
            ))}
          </div>

          <div className="space-y-1.5 text-xs text-neutral-600 dark:text-neutral-400 border-t border-neutral-100 dark:border-neutral-800 pt-3">
            <div className="flex justify-between">
              <span>সাবটোটাল</span>
              <span>৳{order.subtotal}</span>
            </div>
            <div className="flex justify-between">
              <span>ডেলিভারি চার্জ</span>
              <span>৳{order.deliveryFee}</span>
            </div>
            {Number(order.discount) > 0 && (
              <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-medium">
                <span>ডিসকাউন্ট ({order.couponCode || "কুপন"})</span>
                <span>-৳{order.discount}</span>
              </div>
            )}
            <div className="flex justify-between font-bold text-sm text-neutral-900 dark:text-neutral-100 pt-2 border-t border-neutral-200 dark:border-neutral-800">
              <span>সর্বমোট ({paymentLabel})</span>
              <span>৳{order.totalAmount}</span>
            </div>
          </div>
        </div>

        {/* Delivery Details */}
        <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-3xl p-6 shadow-xs text-xs space-y-3">
          <h3 className="font-bold text-neutral-900 dark:text-neutral-100 uppercase tracking-wider">
            ডেলিভারি তথ্য
          </h3>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <p className="text-neutral-400">প্রাপক</p>
              <p className="font-bold text-neutral-900 dark:text-neutral-100 mt-0.5">{order.customerName}</p>
              <p className="font-mono text-neutral-500">{order.customerPhone}</p>
            </div>
            <div>
              <p className="text-neutral-400">ঠিকানা</p>
              <p className="text-neutral-800 dark:text-neutral-200 mt-0.5">{order.deliveryAddress}</p>
              <p className="text-neutral-500">{order.deliveryCity}</p>
            </div>
          </div>
        </div>

        <p className="text-center text-[11px] text-neutral-400">
          কোনো সমস্যা বা পরিবর্তনের জন্য আমাদের ফেসবুক পেজে বা হটলাইনে যোগাযোগ করুন। ধন্যবাদ!
        </p>
      </div>
    </div>
  );
}
