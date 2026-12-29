"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

export interface OrderItem {
  id: string;
  productName: string;
  quantity: number;
  unitPrice: string;
  totalAmount: string;
  size?: string | null;
  color?: string | null;
}

export interface OrderRecord {
  id: string;
  orderNumber: string;
  channelType: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress: string;
  deliveryCity: string;
  status: string;
  subtotal: string;
  discount: string;
  deliveryFee: string;
  totalAmount: string;
  paymentStatus: string;
  paymentMethod: string;
  courierName: string | null;
  courierTrackingCode: string | null;
  courierStatus: string | null;
  estimatedDeliveryDate: string | null;
  customerNotes: string | null;
  internalNotes: string | null;
  createdAt: string;
  items: OrderItem[];
}

interface Props {
  initialOrders: OrderRecord[];
  workspaceId: string;
}

export default function OrdersClient({ initialOrders, workspaceId }: Props) {
  const router = useRouter();
  const [ordersList, setOrdersList] = useState<OrderRecord[]>(initialOrders);
  const [selectedStatus, setSelectedStatus] = useState<string>("all");
  const [searchQuery, setSearchQuery] = useState<string>("");
  const [bookingId, setBookingId] = useState<string | null>(null);
  const [viewOrder, setViewOrder] = useState<OrderRecord | null>(null);
  const [showCreateModal, setShowCreateModal] = useState(false);

  // New Order Form state
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newDeliveryAddress, setNewDeliveryAddress] = useState("");
  const [newDeliveryCity, setNewDeliveryCity] = useState("Dhaka");
  const [newProductName, setNewProductName] = useState("");
  const [newProductQty, setNewProductQty] = useState(1);
  const [newProductPrice, setNewProductPrice] = useState(1200);
  const [isSubmitting, setIsSubmitting] = useState(false);

  // Status Filter options (full pipeline including flagged, ready_to_ship, returned)
  const statusOptions = [
    { id: "all", label: "সকল অর্ডার", icon: "📑" },
    { id: "pending", label: "অপেক্ষমান (Pending)", icon: "⏳" },
    { id: "on_hold", label: "অন হোল্ড (On Hold)", icon: "⏸️" },
    { id: "flagged", label: "ফ্ল্যাগড (Flagged)", icon: "🚩" },
    { id: "approved", label: "অনুমোদিত (Approved)", icon: "✅" },
    { id: "processing", label: "প্যাকিং হচ্ছে (Processing)", icon: "📦" },
    { id: "ready_to_ship", label: "শিপিংয়ের জন্য তৈরি", icon: "🏷️" },
    { id: "in_transit", label: "কুরিয়ারে ট্রানজিটে (In-Transit)", icon: "🚚" },
    { id: "delivered", label: "ডেলিভার্ড (Delivered)", icon: "🎉" },
    { id: "returned", label: "রিটার্ন (Returned)", icon: "↩️" },
    { id: "cancelled", label: "বাতিল (Cancelled)", icon: "❌" },
  ];

  // Filtered orders
  const filteredOrders = ordersList.filter((ord) => {
    const matchesStatus = selectedStatus === "all" || ord.status === selectedStatus;
    const query = searchQuery.toLowerCase().trim();
    const matchesSearch =
      !query ||
      ord.orderNumber.toLowerCase().includes(query) ||
      ord.customerName.toLowerCase().includes(query) ||
      ord.customerPhone.toLowerCase().includes(query) ||
      (ord.courierTrackingCode && ord.courierTrackingCode.toLowerCase().includes(query));
    return matchesStatus && matchesSearch;
  });

  // Calculate Metrics
  const totalCount = ordersList.length;
  const pendingCount = ordersList.filter((o) => o.status === "pending").length;
  const inTransitCount = ordersList.filter((o) => o.status === "in_transit").length;
  const deliveredCount = ordersList.filter((o) => o.status === "delivered").length;
  const totalRevenue = ordersList
    .filter((o) => o.status !== "cancelled" && o.status !== "returned")
    .reduce((acc, curr) => acc + Number(curr.totalAmount || 0), 0);

  // 1-Click Courier Booking (Steadfast or Pathao)
  const handleBookCourier = async (orderId: string, courier?: "steadfast" | "pathao") => {
    setBookingId(orderId);
    try {
      const res = await fetch(`/api/orders/${orderId}/book-courier`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(courier ? { courier } : {}),
      });
      const data = await res.json();
      if (data.success) {
        if (data.demoMode) {
          alert("⚠️ সতর্কতা: Steadfast লাইভ API কী সেট করা নেই — এটি ডেমো ট্র্যাকিং কোড!");
        }
        setOrdersList((prev) =>
          prev.map((o) =>
            o.id === orderId
              ? {
                  ...o,
                  status: "in_transit",
                  courierTrackingCode: data.trackingCode,
                  courierName: data.courierName || "steadfast",
                  courierStatus: "in_transit",
                }
              : o
          )
        );
        if (viewOrder && viewOrder.id === orderId) {
          setViewOrder((curr) =>
            curr
              ? {
                  ...curr,
                  status: "in_transit",
                  courierTrackingCode: data.trackingCode,
                  courierName: data.courierName || "steadfast",
                  courierStatus: "in_transit",
                }
              : null
          );
        }
        router.refresh();
      } else if (data.error) {
        alert(data.message || data.error);
      }
    } catch (e) {
      console.error("Courier booking error:", e);
    } finally {
      setBookingId(null);
    }
  };

  // Change Order Status
  const handleUpdateStatus = async (orderId: string, nextStatus: string) => {
    try {
      const res = await fetch(`/api/orders/${orderId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      if (res.ok) {
        setOrdersList((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, status: nextStatus } : o))
        );
        if (viewOrder && viewOrder.id === orderId) {
          setViewOrder((curr) => (curr ? { ...curr, status: nextStatus } : null));
        }
        router.refresh();
      }
    } catch (e) {
      console.error("Status update error:", e);
    }
  };

  // Change Order Payment Status
  const handleUpdatePaymentStatus = async (orderId: string, nextPaymentStatus: string) => {
    try {
      const res = await fetch(`/api/orders/${orderId}/status`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paymentStatus: nextPaymentStatus }),
      });
      if (res.ok) {
        setOrdersList((prev) =>
          prev.map((o) => (o.id === orderId ? { ...o, paymentStatus: nextPaymentStatus } : o))
        );
        if (viewOrder && viewOrder.id === orderId) {
          setViewOrder((curr) => (curr ? { ...curr, paymentStatus: nextPaymentStatus } : null));
        }
        router.refresh();
      }
    } catch (e) {
      console.error("Payment status update error:", e);
    }
  };

  // Manual Order Creation
  const handleCreateOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newCustomerName || !newCustomerPhone || !newDeliveryAddress || !newProductName) {
      return;
    }

    setIsSubmitting(true);
    try {
      const deliveryFee = newDeliveryCity === "Outside Dhaka" ? 130 : 70;
      const res = await fetch("/api/orders", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          customerName: newCustomerName,
          customerPhone: newCustomerPhone,
          deliveryAddress: newDeliveryAddress,
          deliveryCity: newDeliveryCity,
          deliveryFee,
          channelType: "manual",
          items: [
            {
              productName: newProductName,
              quantity: Number(newProductQty),
              unitPrice: Number(newProductPrice),
            },
          ],
        }),
      });
      const data = await res.json();
      if (data.success && data.order) {
        const normalizedOrder = { ...data.order, items: Array.isArray(data.order.items) ? data.order.items : [] };
        setOrdersList((prev) => [normalizedOrder, ...prev]);
        setShowCreateModal(false);
        // Reset form
        setNewCustomerName("");
        setNewCustomerPhone("");
        setNewDeliveryAddress("");
        setNewProductName("");
        router.refresh();
      } else if (data.success) {
        setShowCreateModal(false);
        setNewCustomerName("");
        setNewCustomerPhone("");
        setNewDeliveryAddress("");
        setNewProductName("");
        router.refresh();
      } else {
        alert(data.error || "অর্ডার তৈরি করা যায়নি। তথ্য যাচাই করে আবার চেষ্টা করুন।");
      }
    } catch (e) {
      console.error("Order creation error:", e);
    } finally {
      setIsSubmitting(false);
    }
  };

  const getStatusBadge = (status: string) => {
    switch (status) {
      case "pending":
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-100 text-amber-700 dark:bg-amber-950/60 dark:text-amber-300">অপেক্ষমান</span>;
      case "approved":
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-blue-100 text-blue-700 dark:bg-blue-950/60 dark:text-blue-300">অনুমোদিত</span>;
      case "processing":
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-100 text-indigo-700 dark:bg-indigo-950/60 dark:text-indigo-300">প্যাকিং হচ্ছে</span>;
      case "in_transit":
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-purple-100 text-purple-700 dark:bg-purple-950/60 dark:text-purple-300">কুরিয়ারে ট্রানজিটে</span>;
      case "delivered":
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-100 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-300">ডেলিভার্ড</span>;
      case "cancelled":
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-300">বাতিল</span>;
      default:
        return <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-neutral-100 text-neutral-700 dark:bg-neutral-800 dark:text-neutral-300">{status}</span>;
    }
  };

  return (
    <div className="space-y-6">
      {/* ─── Metric KPI Cards ─── */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
        <div className="rounded-2xl border border-neutral-200 dark:border-neutral-800 bg-white dark:bg-neutral-900 p-4 shadow-xs">
          <div className="flex items-center justify-between text-neutral-500 text-xs">
            <span>মোট অর্ডার</span>
            <span>📑</span>
          </div>
          <p className="text-2xl font-bold text-neutral-900 dark:text-neutral-100 mt-2">{totalCount}</p>
        </div>

        <div className="rounded-2xl border border-amber-200 dark:border-amber-900/40 bg-amber-50/40 dark:bg-amber-950/20 p-4 shadow-xs">
          <div className="flex items-center justify-between text-amber-700 dark:text-amber-400 text-xs font-medium">
            <span>অপেক্ষমান</span>
            <span>⏳</span>
          </div>
          <p className="text-2xl font-bold text-amber-700 dark:text-amber-300 mt-2">{pendingCount}</p>
        </div>

        <div className="rounded-2xl border border-purple-200 dark:border-purple-900/40 bg-purple-50/40 dark:bg-purple-950/20 p-4 shadow-xs">
          <div className="flex items-center justify-between text-purple-700 dark:text-purple-400 text-xs font-medium">
            <span>কুরিয়ারে ট্রানজিটে</span>
            <span>🚚</span>
          </div>
          <p className="text-2xl font-bold text-purple-700 dark:text-purple-300 mt-2">{inTransitCount}</p>
        </div>

        <div className="rounded-2xl border border-emerald-200 dark:border-emerald-900/40 bg-emerald-50/40 dark:bg-emerald-950/20 p-4 shadow-xs">
          <div className="flex items-center justify-between text-emerald-700 dark:text-emerald-400 text-xs font-medium">
            <span>সফল ডেলিভারি</span>
            <span>🎉</span>
          </div>
          <p className="text-2xl font-bold text-emerald-700 dark:text-emerald-300 mt-2">{deliveredCount}</p>
        </div>

        <div className="rounded-2xl border border-blue-200 dark:border-blue-900/40 bg-blue-50/40 dark:bg-blue-950/20 p-4 shadow-xs">
          <div className="flex items-center justify-between text-blue-700 dark:text-blue-400 text-xs font-medium">
            <span>মোট বিক্রয়</span>
            <span>💰</span>
          </div>
          <p className="text-2xl font-bold text-blue-700 dark:text-blue-300 mt-2">৳{totalRevenue.toLocaleString()}</p>
        </div>
      </div>

      {/* ─── Control Bar: Status Filter + Search + Action ─── */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl p-4 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row items-center justify-between gap-3">
          <div className="relative w-full sm:w-80">
            <span className="absolute left-3 top-2.5 text-xs text-neutral-400">🔍</span>
            <input
              type="text"
              placeholder="অর্ডার নম্বর, গ্রাহকের নাম বা ফোন..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 pl-8 pr-3 py-2 text-xs text-neutral-900 dark:text-neutral-100 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <button
            onClick={() => setShowCreateModal(true)}
            className="w-full sm:w-auto px-4 py-2 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold shadow-xs transition flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <span>➕</span>
            <span>নতুন অর্ডার যুক্ত করুন</span>
          </button>
        </div>

        {/* Status Pills */}
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          {statusOptions.map((opt) => (
            <button
              key={opt.id}
              onClick={() => setSelectedStatus(opt.id)}
              className={`px-3 py-1.5 rounded-xl font-medium shrink-0 transition cursor-pointer flex items-center gap-1.5 ${
                selectedStatus === opt.id
                  ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 shadow-xs"
                  : "bg-neutral-100 dark:bg-neutral-800 text-neutral-600 dark:text-neutral-400 hover:bg-neutral-200 dark:hover:bg-neutral-700"
              }`}
            >
              <span>{opt.icon}</span>
              <span>{opt.label}</span>
            </button>
          ))}
        </div>
      </div>

      {/* ─── Orders Table ─── */}
      <div className="bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 rounded-2xl overflow-hidden shadow-xs">
        {filteredOrders.length === 0 ? (
          <div className="text-center py-16 px-4 text-xs text-neutral-400">
            <span className="text-3xl block mb-2">📦</span>
            কোনো অর্ডার খুঁজে পাওয়া যায়নি।
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-xs text-left">
              <thead>
                <tr className="border-b border-neutral-100 dark:border-neutral-800 text-neutral-400 dark:text-neutral-500 font-semibold bg-neutral-50/50 dark:bg-neutral-900/50">
                  <th className="py-3 px-4">অর্ডার কোড</th>
                  <th className="py-3 px-4">গ্রাহক ও ফোন</th>
                  <th className="py-3 px-4">পণ্য তালিকা</th>
                  <th className="py-3 px-4">মোট টাকা</th>
                  <th className="py-3 px-4">কুরিয়ার ট্র্যাকিং</th>
                  <th className="py-3 px-4">স্ট্যাটাস</th>
                  <th className="py-3 px-4 text-right">অ্যাকশন</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-neutral-100 dark:divide-neutral-800">
                {filteredOrders.map((ord) => (
                  <tr key={ord.id} className="hover:bg-neutral-50/60 dark:hover:bg-neutral-800/30 transition">
                    <td className="py-3.5 px-4 font-bold text-neutral-900 dark:text-neutral-100">
                      <div className="flex items-center gap-1.5">
                        <span className="text-[11px] font-mono">{ord.orderNumber}</span>
                        <span className="text-[10px] text-neutral-400">
                          {ord.channelType === "facebook" ? "📘" : ord.channelType === "whatsapp" ? "🟢" : "💻"}
                        </span>
                      </div>
                      <span className="text-[10px] font-normal text-neutral-400 block mt-0.5">
                        {new Date(ord.createdAt).toLocaleDateString("bn-BD", { month: "short", day: "numeric" })}
                      </span>
                    </td>

                    <td className="py-3.5 px-4">
                      <p className="font-semibold text-neutral-900 dark:text-neutral-100">{ord.customerName}</p>
                      <p className="text-neutral-500 text-[11px] font-mono">{ord.customerPhone}</p>
                      <p className="text-neutral-400 text-[10px] truncate max-w-xs">{ord.deliveryAddress}</p>
                    </td>

                    <td className="py-3.5 px-4">
                      {ord.items.length === 0 ? (
                        <span className="text-neutral-400">সাধারণ অর্ডার</span>
                      ) : (
                        ord.items.map((it, idx) => (
                          <div key={idx} className="text-neutral-700 dark:text-neutral-300 font-medium">
                            {it.productName} × {it.quantity}
                          </div>
                        ))
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      <p className="font-bold text-neutral-900 dark:text-neutral-100 text-sm">৳{Number(ord.totalAmount).toLocaleString()}</p>
                      <span className="text-[10px] text-neutral-400 block capitalize">
                        {ord.paymentStatus === "collected" || ord.paymentStatus === "paid"
                          ? "✅ পরিশোধিত"
                          : ord.paymentStatus === "partial"
                          ? "আংশিক অগ্রিম"
                          : ord.paymentStatus === "refunded"
                          ? "রিফান্ডেড"
                          : "ক্যাশ অন ডেলিভারি"}
                      </span>
                    </td>

                    <td className="py-3.5 px-4">
                      {ord.courierTrackingCode ? (
                        <div>
                          <span className="font-mono font-semibold text-purple-600 dark:text-purple-400">
                            {ord.courierTrackingCode}
                          </span>
                          <span className="text-[10px] text-neutral-400 block capitalize">
                            {ord.courierName === "pathao"
                              ? "Pathao কুরিয়ার"
                              : ord.courierName === "redx"
                              ? "RedX কুরিয়ার"
                              : "Steadfast কুরিয়ার"}
                          </span>
                        </div>
                      ) : (
                        <span className="text-neutral-400 text-[11px]">এখনো বুকিং হয়নি</span>
                      )}
                    </td>

                    <td className="py-3.5 px-4">
                      {getStatusBadge(ord.status)}
                    </td>

                    <td className="py-3.5 px-4 text-right space-x-1.5 whitespace-nowrap">
                      {!ord.courierTrackingCode && ord.status !== "cancelled" && ord.status !== "delivered" && ord.status !== "returned" && (
                        <>
                          <button
                            onClick={() => handleBookCourier(ord.id, "steadfast")}
                            disabled={bookingId === ord.id}
                            className="px-2 py-1.5 rounded-lg bg-purple-600 hover:bg-purple-700 text-white font-medium text-[11px] shadow-2xs transition cursor-pointer disabled:opacity-50"
                          >
                            {bookingId === ord.id ? "…" : "🚚 Steadfast"}
                          </button>
                          <button
                            onClick={() => handleBookCourier(ord.id, "pathao")}
                            disabled={bookingId === ord.id}
                            className="px-2 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white font-medium text-[11px] shadow-2xs transition cursor-pointer disabled:opacity-50"
                          >
                            Pathao
                          </button>
                        </>
                      )}

                      <button
                        onClick={() => setViewOrder(ord)}
                        className="px-2.5 py-1.5 rounded-lg border border-neutral-200 dark:border-neutral-700 hover:bg-neutral-100 dark:hover:bg-neutral-800 text-neutral-700 dark:text-neutral-300 text-[11px] font-medium transition cursor-pointer"
                      >
                        বিস্তারিত 👁️
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* ─── Order Details & Invoice Modal ─── */}
      {viewOrder && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <div className="w-full max-w-xl rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-6 shadow-2xl space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <div>
                <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                  অর্ডার বিস্তারিত — #{viewOrder.orderNumber}
                </h3>
                <span className="text-xs text-neutral-400">
                  {new Date(viewOrder.createdAt).toLocaleString("bn-BD")}
                </span>
              </div>
              <button
                onClick={() => setViewOrder(null)}
                className="text-neutral-400 hover:text-neutral-600 dark:hover:text-neutral-200 text-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            {/* Customer & Address Details */}
            <div className="grid grid-cols-2 gap-4 bg-neutral-50 dark:bg-neutral-800/50 p-4 rounded-xl text-xs">
              <div>
                <p className="text-neutral-400 font-semibold mb-1">গ্রাহকের তথ্য</p>
                <p className="font-bold text-neutral-900 dark:text-neutral-100">{viewOrder.customerName}</p>
                <p className="text-neutral-600 dark:text-neutral-400 font-mono mt-0.5">{viewOrder.customerPhone}</p>
              </div>
              <div>
                <p className="text-neutral-400 font-semibold mb-1">ডেলিভারি ঠিকানা</p>
                <p className="text-neutral-800 dark:text-neutral-200">{viewOrder.deliveryAddress}</p>
                <p className="text-neutral-500 mt-0.5">শহর: {viewOrder.deliveryCity}</p>
              </div>
            </div>

            {/* Line Items */}
            <div>
              <p className="text-xs font-bold text-neutral-900 dark:text-neutral-100 mb-2">অর্ডারকৃত পণ্যসমূহ</p>
              <div className="border border-neutral-200 dark:border-neutral-800 rounded-xl overflow-hidden divide-y divide-neutral-100 dark:divide-neutral-800 text-xs">
                {viewOrder.items.map((it, idx) => (
                  <div key={idx} className="flex items-center justify-between p-3">
                    <div>
                      <p className="font-semibold text-neutral-900 dark:text-neutral-100">{it.productName}</p>
                      <p className="text-neutral-400 text-[11px]">পরিমাণ: {it.quantity} × ৳{it.unitPrice}</p>
                    </div>
                    <span className="font-bold text-neutral-900 dark:text-neutral-100">৳{it.totalAmount}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Bill Summary */}
            <div className="space-y-1.5 text-xs text-neutral-600 dark:text-neutral-400 border-t border-neutral-100 dark:border-neutral-800 pt-3">
              <div className="flex justify-between">
                <span>সাবটোটাল</span>
                <span>৳{viewOrder.subtotal}</span>
              </div>
              <div className="flex justify-between">
                <span>ডেলিভারি চার্জ</span>
                <span>৳{viewOrder.deliveryFee}</span>
              </div>
              {Number(viewOrder.discount) > 0 && (
                <div className="flex justify-between text-emerald-600 dark:text-emerald-400 font-medium">
                  <span>ডিসকাউন্ট</span>
                  <span>-৳{viewOrder.discount}</span>
                </div>
              )}
              <div className="flex justify-between font-bold text-sm text-neutral-900 dark:text-neutral-100 pt-1 border-t border-neutral-200 dark:border-neutral-800">
                <span>সর্বমোট বিল (COD)</span>
                <span>৳{viewOrder.totalAmount}</span>
              </div>
            </div>

            {/* Status & Payment Changer Buttons */}
            <div className="border-t border-neutral-100 dark:border-neutral-800 pt-3 space-y-3">
              <div>
                <p className="text-xs font-semibold text-neutral-400 mb-2">স্ট্যাটাস আপডেট করুন:</p>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {["pending", "on_hold", "flagged", "approved", "processing", "ready_to_ship", "in_transit", "delivered", "returned", "cancelled"].map((st) => (
                    <button
                      key={st}
                      onClick={() => handleUpdateStatus(viewOrder.id, st)}
                      className={`px-3 py-1.5 rounded-lg font-medium transition cursor-pointer capitalize ${
                        viewOrder.status === st
                          ? "bg-neutral-900 text-white dark:bg-neutral-100 dark:text-neutral-900 font-bold"
                          : "bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 text-neutral-700 dark:text-neutral-300"
                      }`}
                    >
                      {st.replaceAll("_", " ")}
                    </button>
                  ))}
                </div>
              </div>
              <div>
                <p className="text-xs font-semibold text-neutral-400 mb-2">পেমেন্ট স্ট্যাটাস:</p>
                <div className="flex flex-wrap gap-1.5 text-xs">
                  {[
                    { id: "unpaid", label: "Unpaid (COD)" },
                    { id: "due", label: "Payment Due" },
                    { id: "partial", label: "Partial Advance" },
                    { id: "collected", label: "Payment Collected" },
                    { id: "paid", label: "Paid" },
                    { id: "refunded", label: "Refunded" },
                  ].map((ps) => (
                    <button
                      key={ps.id}
                      onClick={() => handleUpdatePaymentStatus(viewOrder.id, ps.id)}
                      className={`px-2.5 py-1 rounded-lg font-medium transition cursor-pointer ${
                        viewOrder.paymentStatus === ps.id
                          ? "bg-emerald-600 text-white font-bold"
                          : "bg-neutral-100 dark:bg-neutral-800 hover:bg-neutral-200 text-neutral-700 dark:text-neutral-300"
                      }`}
                    >
                      {ps.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-between border-t border-neutral-100 dark:border-neutral-800 pt-3">
              <a
                href={`/orders/track/${viewOrder.orderNumber}?ws=${workspaceId}`}
                target="_blank"
                rel="noreferrer"
                className="text-xs text-blue-600 hover:underline flex items-center gap-1 font-semibold"
              >
                <span>🔗 গ্রাহকের ট্র্যাকিং পেজ দেখুন</span>
              </a>

              <button
                onClick={() => setViewOrder(null)}
                className="px-4 py-2 rounded-xl bg-neutral-100 dark:bg-neutral-800 text-neutral-700 dark:text-neutral-300 text-xs font-semibold hover:bg-neutral-200 cursor-pointer"
              >
                বন্ধ করুন
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ─── Manual Order Creation Modal ─── */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-xs animate-in fade-in">
          <form
            onSubmit={handleCreateOrder}
            className="w-full max-w-lg rounded-2xl bg-white dark:bg-neutral-900 border border-neutral-200 dark:border-neutral-800 p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between border-b border-neutral-100 dark:border-neutral-800 pb-3">
              <h3 className="text-base font-bold text-neutral-900 dark:text-neutral-100">
                নতুন অর্ডার এন্ট্রি করুন (Manual Order)
              </h3>
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="text-neutral-400 hover:text-neutral-600 text-lg cursor-pointer"
              >
                ✕
              </button>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">গ্রাহকের নাম *</label>
                <input
                  type="text"
                  required
                  placeholder="যেমন: মোঃ সাকিব হোসেন"
                  value={newCustomerName}
                  onChange={(e) => setNewCustomerName(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
                />
              </div>

              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">ফোন নম্বর *</label>
                <input
                  type="tel"
                  required
                  placeholder="017XXXXXXXX"
                  value={newCustomerPhone}
                  onChange={(e) => setNewCustomerPhone(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono"
                />
              </div>
            </div>

            <div className="text-xs">
              <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">সম্পূর্ণ ডেলিভারি ঠিকানা *</label>
              <textarea
                required
                rows={2}
                placeholder="বাসা নং, রোড নং, এলাকা, থানা, জেলা"
                value={newDeliveryAddress}
                onChange={(e) => setNewDeliveryAddress(e.target.value)}
                className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
              />
            </div>

            <div className="grid grid-cols-3 gap-3 text-xs">
              <div className="col-span-2">
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">পণ্যের নাম *</label>
                <input
                  type="text"
                  required
                  placeholder="যেমন: প্রিমিয়াম পাঞ্জাবি (কালো)"
                  value={newProductName}
                  onChange={(e) => setNewProductName(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
                />
              </div>

              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">পরিমাণ</label>
                <input
                  type="number"
                  min={1}
                  value={newProductQty}
                  onChange={(e) => setNewProductQty(Number(e.target.value))}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3 text-xs">
              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">মূল্য (৳)</label>
                <input
                  type="number"
                  min={0}
                  value={newProductPrice}
                  onChange={(e) => setNewProductPrice(Number(e.target.value))}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5 font-mono"
                />
              </div>

              <div>
                <label className="font-semibold text-neutral-700 dark:text-neutral-300 block mb-1">ডেলিভারি এরিয়া</label>
                <select
                  value={newDeliveryCity}
                  onChange={(e) => setNewDeliveryCity(e.target.value)}
                  className="w-full rounded-xl border border-neutral-200 dark:border-neutral-700 bg-neutral-50 dark:bg-neutral-800 p-2.5"
                >
                  <option value="Dhaka">ঢাকার ভেতরে (৳৭০)</option>
                  <option value="Outside Dhaka">ঢাকার বাইরে (৳১৩০)</option>
                </select>
              </div>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-neutral-100 dark:border-neutral-800">
              <button
                type="button"
                onClick={() => setShowCreateModal(false)}
                className="px-4 py-2 rounded-xl text-xs font-semibold text-neutral-600 dark:text-neutral-400 hover:bg-neutral-100 dark:hover:bg-neutral-800"
              >
                বাতিল
              </button>
              <button
                type="submit"
                disabled={isSubmitting}
                className="px-5 py-2 rounded-xl text-xs font-semibold text-white bg-blue-600 hover:bg-blue-700 disabled:opacity-50 shadow-xs cursor-pointer"
              >
                {isSubmitting ? "সংরক্ষণ হচ্ছে…" : "অর্ডার সেভ করুন"}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
