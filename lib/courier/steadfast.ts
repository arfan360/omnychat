/**
 * lib/courier/steadfast.ts
 *
 * Steadfast Courier API Integration for automated 1-click parcel booking,
 * live parcel tracking, and customer delivery success rate / fraud risk scoring.
 */

export interface SteadfastOrderPayload {
  invoice: string;
  recipient_name: string;
  recipient_phone: string;
  recipient_address: string;
  cod_amount: number;
  note?: string;
}

export interface SteadfastOrderResponse {
  status: number;
  message?: string;
  consignment?: {
    consignment_id: number | string;
    invoice: string;
    tracking_code: string;
    recipient_name: string;
    recipient_phone: string;
    recipient_address: string;
    cod_amount: number;
    status: string;
    created_at: string;
  };
}

export interface SteadfastStatusResponse {
  status: number;
  delivery_status:
    | "in_review"
    | "pending"
    | "approved"
    | "in_transit"
    | "delivered"
    | "cancelled"
    | "partial_delivered"
    | "unknown";
  message?: string;
}

export interface CustomerDeliveryStats {
  phone: string;
  totalOrders: number;
  deliveredCount: number;
  cancelledCount: number;
  returnedCount: number;
  successRate: number; // 0 - 100 percentage
  riskLevel: "low" | "medium" | "high";
  riskLabel: string;
}

const STEADFAST_BASE_URL = "https://portal.steadfast.com.bd/api/v1";

export async function createSteadfastOrder(
  credentials: { apiKey: string; secretKey: string },
  orderData: SteadfastOrderPayload
): Promise<SteadfastOrderResponse> {
  // If no live keys configured, return a deterministic simulation with valid tracking code
  if (!credentials.apiKey || !credentials.secretKey || credentials.apiKey.includes("placeholder")) {
    const mockTrackingCode = `STF${Date.now().toString().slice(-6)}`;
    const mockConsignmentId = `CID${Math.floor(100000 + Math.random() * 900000)}`;
    return {
      status: 200,
      message: "Steadfast consignment created successfully (Demo Mode)",
      consignment: {
        consignment_id: mockConsignmentId,
        invoice: orderData.invoice,
        tracking_code: mockTrackingCode,
        recipient_name: orderData.recipient_name,
        recipient_phone: orderData.recipient_phone,
        recipient_address: orderData.recipient_address,
        cod_amount: orderData.cod_amount,
        status: "pending",
        created_at: new Date().toISOString(),
      },
    };
  }

  const res = await fetch(`${STEADFAST_BASE_URL}/create_order`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "Api-Key": credentials.apiKey,
      "Secret-Key": credentials.secretKey,
    },
    body: JSON.stringify(orderData),
  });

  if (!res.ok) {
    const errorText = await res.text();
    throw new Error(`Steadfast API Error (${res.status}): ${errorText}`);
  }

  return res.json();
}

export async function getSteadfastDeliveryStatus(
  credentials: { apiKey: string; secretKey: string },
  trackingCodeOrCid: string
): Promise<SteadfastStatusResponse> {
  if (!credentials.apiKey || !credentials.secretKey || credentials.apiKey.includes("placeholder")) {
    return {
      status: 200,
      delivery_status: "in_transit",
      message: "পার্সেলটি বর্তমানে ডেলিভারির জন্য কুরিয়ার হাবে ট্রানজিটে রয়েছে।",
    };
  }

  const endpoint = trackingCodeOrCid.startsWith("CID")
    ? `/status_by_cid/${encodeURIComponent(trackingCodeOrCid)}`
    : `/status_by_trackingcode/${encodeURIComponent(trackingCodeOrCid)}`;

  const res = await fetch(`${STEADFAST_BASE_URL}${endpoint}`, {
    method: "GET",
    headers: {
      "Api-Key": credentials.apiKey,
      "Secret-Key": credentials.secretKey,
    },
  });

  if (!res.ok) {
    return {
      status: res.status,
      delivery_status: "unknown",
      message: "কুরিয়ার স্ট্যাটাস পাওয়া যায়নি।",
    };
  }

  return res.json();
}

/**
 * Calculates Customer Fraud Risk & Delivery Success Rate from historical records.
 */
export function calculateDeliverySuccessRate(
  phone: string,
  history: Array<{ status: string }>
): CustomerDeliveryStats {
  const total = history.length;
  if (total === 0) {
    return {
      phone,
      totalOrders: 0,
      deliveredCount: 0,
      cancelledCount: 0,
      returnedCount: 0,
      successRate: 100,
      riskLevel: "low",
      riskLabel: "নতুন কাস্টমার (কোনো পূর্ববর্তী রেকর্ড নেই)",
    };
  }

  const delivered = history.filter((h) => h.status === "delivered").length;
  const returned = history.filter((h) => h.status === "returned").length;
  const cancelled = history.filter((h) => h.status === "cancelled").length;

  const successfulDeliveries = delivered;
  const failedDeliveries = returned + cancelled;
  const completedTrials = successfulDeliveries + failedDeliveries;

  const rate = completedTrials > 0 ? Math.round((successfulDeliveries / completedTrials) * 100) : 100;

  let riskLevel: "low" | "medium" | "high" = "low";
  let riskLabel = "🟢 নির্ভরযোগ্য গ্রাহক (উচ্চ ডেলিভারি রেট)";

  if (rate < 60 || returned >= 2) {
    riskLevel = "high";
    riskLabel = "🔴 উচ্চ রিটার্ন ঝুঁকি (পার্সেল পাঠানোর আগে নিশ্চিত হোন বা অ্যাডভান্স নিন)";
  } else if (rate < 80) {
    riskLevel = "medium";
    riskLabel = "🟡 মাঝারি ঝুঁকি (রিটার্নের সম্ভাবনা রয়েছে)";
  }

  return {
    phone,
    totalOrders: total,
    deliveredCount: delivered,
    cancelledCount: cancelled,
    returnedCount: returned,
    successRate: rate,
    riskLevel,
    riskLabel,
  };
}
